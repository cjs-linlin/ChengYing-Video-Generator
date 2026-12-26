'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {withTiming,timed,flushTimings,timingLogFile}=require('../desktop/core/performance-timing.cjs');
const {runBackend}=require('../desktop/core/backend-runner.cjs');
const root=()=>path.join(__dirname,'.cache/a1-performance/unit',randomUUID());
const read=async dir=>{await flushTimings();return(await fs.readFile(timingLogFile(dir),'utf8')).trim().split('\n').map(JSON.parse);};

test('计时保留返回值/异常，嵌套关联且仅写入允许的无文案元数据',async()=>{
  const dir=root(), failure=Object.assign(new Error('private original error'),{code:'EXPECTED_FAILURE'});
  assert.equal(await withTiming(dir,'test.outer',{text:'private script',apiKey:'secret',path:'C:/private',stageCount:4},()=>timed('test.inner',{cacheHit:true},async()=>42)),42);
  await assert.rejects(withTiming(dir,'test.failure',{},async()=>{throw failure;}),error=>error===failure);
  const rows=await read(dir),outer=rows.find(row=>row.operation==='test.outer'&&row.event==='end'),inner=rows.find(row=>row.operation==='test.inner'&&row.event==='end');
  assert.equal(inner.parentSpanId,outer.spanId);assert.equal(inner.traceId,outer.traceId);
  assert.deepEqual(outer.details,{stageCount:4});assert.equal(inner.details.cacheHit,true);assert.ok(outer.durationMs>=inner.durationMs);
  assert.equal(rows.find(row=>row.operation==='test.failure'&&row.event==='end').details.errorCode,'EXPECTED_FAILURE');
  assert.ok(!JSON.stringify(rows).includes('private'));assert.ok(!JSON.stringify(rows).includes('secret'));
});
test('并行任务保留各自trace，日志目录写入失败不影响业务结果',async()=>{
  const dir=root();
  await Promise.all([1,2].map(index=>withTiming(dir,'test.parallel',{stageCount:index},async()=>{await new Promise(done=>setTimeout(done,index*2));return timed('test.child',{stageCount:index},async()=>index);}))); 
  const rows=(await read(dir)).filter(row=>row.event==='end');
  assert.notEqual(rows.find(row=>row.operation==='test.parallel'&&row.details.stageCount===1).traceId,rows.find(row=>row.operation==='test.parallel'&&row.details.stageCount===2).traceId);
  const blocked=root();await fs.mkdir(blocked,{recursive:true});await fs.writeFile(path.join(blocked,'logs'),'not-a-directory');
  assert.equal(await withTiming(blocked,'test.blocked',{},async()=>7),7);await flushTimings();
});
test('分块Python计时协议不污染进度/JSON stdout，仍保留普通stderr',async()=>{
  const dir=root(),progress=[];
  const record={event:'end',operation:'ffmpeg.encode',status:'ok',durationMs:12.5,details:{encoder:'libx264',encodeKind:'final',frameCount:450,text:'never-log',path:'private'}};
  const code=`process.stderr.write('ordinary progress\\n');process.stderr.write('@CY_');setTimeout(()=>{process.stderr.write('TIMING '+${JSON.stringify(JSON.stringify(record))}+'\\n');process.stdout.write(JSON.stringify({ok:true}));},20);`;
  const result=await withTiming(dir,'test.backend',{},()=>runBackend({command:process.execPath,args:['-e',code]},{onProgress:value=>progress.push(value)}));
  assert.deepEqual(JSON.parse(result),{ok:true});assert.ok(progress.join('').includes('ordinary progress'));assert.ok(!progress.join('').includes('@CY_TIMING'));
  const rows=await read(dir),encoded=rows.find(row=>row.operation==='ffmpeg.encode');assert.equal(encoded.source,'python');assert.equal(encoded.durationMs,12.5);assert.equal(encoded.details.encoder,'libx264');assert.ok(!('text'in encoded.details));
  assert.equal(encoded.parentSpanId,rows.find(row=>row.operation==='backend.other'&&row.event==='end').spanId);
});
test('取消状态记录且不替换业务异常对象',async()=>{
  const dir=root(),error=Object.assign(new Error('cancelled'),{name:'AbortError',code:'ABORT_ERR'});
  await assert.rejects(withTiming(dir,'test.cancel',{},()=>Promise.reject(error)),actual=>actual===error);
  assert.equal((await read(dir)).find(row=>row.event==='end').status,'cancelled');
});
test('日志按PID隔离且达到10MiB后轮转，普通无换行进度与分块错误完整保留',async()=>{
  const dir=root(),filename=timingLogFile(dir);await fs.mkdir(path.dirname(filename),{recursive:true});
  await fs.writeFile(filename,'x'.repeat(10*1024*1024));
  await withTiming(dir,'test.rotate',{},async()=>true);const rows=await read(dir);
  assert.ok(filename.includes(`performance-${process.pid}.jsonl`));assert.equal(rows.length,2);
  assert.equal((await fs.stat(filename.replace(/\.jsonl$/,'.previous.jsonl'))).size,10*1024*1024);
  const progress=[];
  const success=await withTiming(dir,'test.progress',{},()=>runBackend({command:process.execPath,args:['-e',"process.stderr.write('123');setTimeout(()=>process.stdout.write('ok'),20)"]},{onProgress:value=>progress.push(value)}));
  assert.equal(success,'ok');assert.equal(progress.join(''),'123');
  await assert.rejects(withTiming(dir,'test.error',{},()=>runBackend({command:process.execPath,args:['-e',"process.stderr.write('part-one');setTimeout(()=>{process.stderr.write('-two');process.exit(7)},20)"]})),error=>error.code==='BACKEND_FAILED'&&error.message==='part-one-two');
});
