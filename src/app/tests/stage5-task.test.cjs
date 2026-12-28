const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {createTaskService}=require('../desktop/core/task-service.cjs');
const {createNarrationService}=require('../desktop/core/narration-service.cjs');
const {createTaskRepository}=require('../desktop/core/task-repository.cjs');
const {createWorkspaceSettings}=require('../desktop/core/workspace-settings.cjs');
const {originalSourceRelative,normalizeCoverSource}=require('../desktop/core/cover-source.cjs');
const {createExportService}=require('../desktop/core/export-service.cjs');
const {makeMediaFixture}=require('./helpers/media-fixture.cjs');
const digest=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t,{denseCues=false}={}){
  const root=path.join(__dirname,'.cache','stage5-task',randomUUID());await fs.mkdir(root,{recursive:true});let narration;
  t.after(async()=>{await narration?.close();await removeTimedFixture(root,{recursive:true,force:true});});
  const calls=[],runtime={backend:(kind,args)=>({kind,args})};
  const runner=async(spec,options={})=>{
    calls.push(spec.kind);
    if(spec.args[0]==='--probe')return JSON.stringify({version:1,duration:10,width:320,height:180});
    if(spec.kind==='narration'){
      const folder=spec.args[1],body=options.input,count=48001,wav=Buffer.alloc(44+count*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(96000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(count*2,40);
      const events={version:1,sampleRate:48000,sampleCount:count,text:body.request.text,rawEvents:[{type:'WordBoundary',text:body.request.text,offset:0,duration:10000000}],words:[{text:body.request.text,charStart:0,charEnd:body.request.text.length,startSample:0,endSample:count}],cues:[{text:body.request.text,startSample:0,endSample:count}],splitPoints:[]};
      if(denseCues)events.cues=Array.from({length:body.request.text.length/2},(_,i)=>({text:body.request.text.slice(i*2,i*2+2),startSample:i*3,endSample:(i+1)*3}));
      const bytes={raw:Buffer.from('raw'),pcm:wav,events:Buffer.from(JSON.stringify(events))};for(const[role,name]of Object.entries({raw:'raw.mp3',pcm:'voice.wav',events:'events.json'}))await fs.writeFile(path.join(folder,name),bytes[role]);
      const manifest={version:1,key:body.key,request:body.request,sampleRate:48000,channels:1,sampleFormat:'s16le',sampleCount:count,files:Object.fromEntries(Object.entries(bytes).map(([k,b])=>[k,{size:b.length,sha256:digest(b)}]))};await fs.writeFile(path.join(folder,'manifest.json'),JSON.stringify(manifest));return JSON.stringify(manifest);
    }
    if(spec.kind==='stage-media'){
      const plan=JSON.parse(await fs.readFile(spec.args[1],'utf8')),out=spec.args[3];await fs.mkdir(out);await fs.writeFile(path.join(out,'final.mp4'),'controlled-video');await fs.writeFile(path.join(out,'render-plan.json'),JSON.stringify(plan));
      assert.ok(plan.stages.every(s=>s.source.path.includes('原片')&&s.narration.pcmPath.includes('任务素材')));
      const first=await fs.readFile(plan.stages[0].narration.pcmPath),mixed=Buffer.alloc(44+plan.totalSamples*2);first.copy(mixed,0,0,44);mixed.writeUInt32LE(mixed.length-8,4);mixed.writeUInt32LE(plan.totalSamples*2,40);await fs.writeFile(path.join(out,'mix.wav'),mixed);
      const report={version:2,sample_rate:48000,width:plan.width,height:plan.height,fps:plan.fps,r_frame_rate:`${plan.fps}/1`,avg_frame_rate:`${plan.fps}/1`,time_base:'1/15360',mix_version:1,mix_sample_count:plan.totalSamples,mix_sha256:digest(mixed),voice_volume:plan.settings.voiceVolume,bgm_volume:0,bgm_speed:null,bgm_fade_out_seconds:null,output_seconds:plan.totalFrames/plan.fps,voice_seconds:plan.totalSamples/48000,total_samples:plan.totalSamples,total_frames:plan.totalFrames,video_frame_count:plan.totalFrames,audio_presented_end_seconds:plan.totalSamples/48000,audio_decoded_sample_count:plan.totalSamples,video_end_seconds:plan.totalFrames/plan.fps,pcm_end_seconds:plan.totalSamples/48000,subtitle_end_sample:plan.totalSamples,tail_error_seconds:plan.totalFrames/plan.fps-plan.totalSamples/48000,transitions:plan.transitions,stages:plan.stages.map(s=>({id:s.id,key:s.narration.key,sample_count:s.narration.sampleCount,start_sample:s.startSample,end_sample:s.endSample,source_in_seconds:s.source.inSeconds,source_out_seconds:s.source.outSeconds,speed:s.speed,start_frame:s.startFrame,end_frame:s.endFrame}))};await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report));return JSON.stringify(report);
    }
    throw Error('unexpected '+spec.kind);
  };
  const settings=createWorkspaceSettings({userDataDir:root,defaultArchiveRoot:path.join(root,'tasks')}),repository=createTaskRepository({settings,userDataDir:root});
  narration=createNarrationService({userDataDir:root,runtime,runner});
  const service=createTaskService({userDataDir:root,settings,repository,runtime,runner,narration});
  const sources={},stages=[];for(let i=0;i<3;i++){const token=randomUUID(),file=path.join(root,'source'+i+'.mp4');await fs.writeFile(file,'source-'+i);sources[token]={token,file,name:'原片'+i,duration:999,width:999,height:999};stages.push({id:randomUUID(),label:'阶段'+i,text:'句子'+i+'。',source:{token,inSeconds:i,outSeconds:i+1}});}
  const request={project:{version:1,showTags:true,tagPosition:'left',stages},sources,settings:{voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'},subtitle:true,subtitleMask:false,music:false,volume:.1,musicSpeed:1.5,subtitleFont:'Microsoft YaHei',subtitleSize:14,subtitleColor:'white',subtitlePosition:'bottom',videoAspect:'9:16',coverTitle:'',platforms:[],coverSource:{version:2,kind:'original',stage_id:stages[1].id,source_id:stages[1].source.token,original_seconds:1.2,final_seconds:0,image_ref:null,snapshot:{}}},assets:{}};
  return{root,calls,service,narration,repository,settings,request};
}
test('三段任务重新探测源，归档12个真实语音文件和全部原片且正式渲染不重TTS',async t=>{
  const f=await fixture(t);f.request.name='  独立项目名称  ';const result=await f.service.runTask(f.request),entry=await f.repository.locate(result.id);
  assert.equal(entry.data.name,'独立项目名称');for(const key of ['coverTitle','coverStyle','platforms','coverSource'])assert.equal(key in entry.data.settings,false,key);assert.ok(!entry.data.settings.exportScript);
  assert.equal(entry.kind,'current');assert.equal(entry.schemaVersion,3);assert.equal(entry.data.sources.length,3);assert.equal(entry.data.narration.length,3);assert.equal(entry.data.settings.musicSpeed,1.5);
  assert.equal(f.calls.filter(x=>x==='narration').length,3);assert.equal(f.calls.filter(x=>x==='stage-media').length,4);
  assert.equal(result.report.stages.length,3);assert.equal(result.report.total_samples,144003);
  for(const audio of entry.data.narration)for(const role of ['raw','pcm','events','manifest'])assert.ok(await f.repository.safeFile(entry,audio[role+'Relative']));
  const legacyCoverRecord={...entry.data,settings:{...entry.data.settings,coverSource:f.request.settings.coverSource}};
  assert.equal(originalSourceRelative(legacyCoverRecord,legacyCoverRecord.settings.coverSource),entry.data.sources[1].relative);
  const wrong={...f.request.settings.coverSource,stage_id:entry.data.project.stages[0].id};assert.throws(()=>originalSourceRelative(legacyCoverRecord,wrong),/不匹配/);
  await f.service.runTask(f.request);assert.equal(f.calls.filter(x=>x==='narration').length,3);
  f.request.narration={};for(const audio of entry.data.narration){const artifact={key:audio.key};for(const role of ['raw','pcm','events','manifest'])artifact[role+'Path']=await f.repository.safeFile(entry,audio[role+'Relative']);f.request.narration[audio.stageId]=artifact;}
  await fs.rm(path.join(f.root,'narration-cache'),{recursive:true,force:true});
  await f.service.runTask(f.request);assert.equal(f.calls.filter(x=>x==='narration').length,3,'已归档实际PCM在缓存移除后继续复用');
  const file=path.join(result.folder,'meta.json'),meta=JSON.parse(await fs.readFile(file,'utf8'));meta.project.version=99;await fs.writeFile(file,JSON.stringify(meta));const before=await fs.readFile(file);assert.equal((await f.repository.locate(result.id)).kind,'future');await assert.rejects(f.repository.updateCurrent(result.id,{status:'failed'}));assert.deepEqual(await fs.readFile(file),before);
});
test('提交时取消保留可见schema3任务与独立语音，未启动渲染',async t=>{
  const f=await fixture(t),controller=new AbortController();let id;
  await assert.rejects(f.service.runTask(f.request,{signal:controller.signal,onArchiveProgress:event=>{id=event.taskId;if(event.phase==='committing')controller.abort();}}),{name:'AbortError'});
  const entry=await f.repository.locate(id);assert.equal(entry.data.status,'cancelled');assert.equal(entry.schemaVersion,3);
  assert.equal(f.calls.filter(x=>x==='stage-media').length,3);assert.equal(entry.data.narration.length,3);
});
test('可信探测拒绝伪造时长和封面错源，源/外部文件保持原样',async t=>{
  const f=await fixture(t);f.request.project.stages[0].source.outSeconds=99;
  await assert.rejects(f.service.runTask(f.request),error=>error.stageId===f.request.project.stages[0].id);assert.equal(f.calls.filter(x=>x==='narration').length,0);
  assert.equal(normalizeCoverSource(f.request.settings.coverSource).version,2);
});
test('多段口播总长30000不计归档分隔符，超限和旧单段上限仍拒绝',async t=>{
  const f=await fixture(t);
  f.request.project.stages=f.request.project.stages.slice(0,2);
  f.request.project.stages[0].text='甲'.repeat(15000);
  f.request.project.stages[1].text='乙'.repeat(15000);
  const result=await f.service.runTask(f.request);
  const script=await fs.readFile(path.join(result.folder,'口播稿.txt'),'utf8');
  assert.equal(script,f.request.project.stages.map(stage=>stage.text).join('\n'));
  assert.equal(script.length,30001);
  assert.equal(result.report.stages.length,2);
  f.request.project.stages[1].text+='乙';
  await assert.rejects(f.service.runTask(f.request),/30000/);
  const source=Object.values(f.request.sources)[0];
  await assert.rejects(f.service.runTask({sourceVideo:source.file,script:'甲'.repeat(30001),settings:f.request.settings,assets:{}}),/30000/);
  assert.equal(f.calls.filter(kind=>kind==='narration').length,2);
});
test('旧task.json version2仍为未来只读，真实已有MP4可导出且原记录字节不变',async t=>{
  const f=await fixture(t),id='2026-12-02T00-00-00-000Z-'+randomUUID().slice(0,8);
  const folder=path.join(f.root,'tasks',id),media=await makeMediaFixture(path.join(f.root,'future-media'));
  await fs.mkdir(path.join(folder,'成片'),{recursive:true});
  await fs.copyFile(media.source,path.join(folder,'成片','final.mp4'));
  const original=Buffer.from(JSON.stringify({id,version:2,name:'旧格式未来任务',status:'completed'},null,2)+'\n');
  const file=path.join(folder,'task.json');await fs.writeFile(file,original);
  const entry=await f.repository.locate(id);
  assert.equal(entry.kind,'future');assert.equal(entry.schemaVersion,2);
  assert.deepEqual(entry.capabilities,{view:true,edit:false,export:true,delete:false,openFolder:true});
  f.repository.assertCapability(entry,'openFolder');
  await assert.rejects(f.repository.updateCurrent(id,{status:'failed'}),{code:'TASK_READ_ONLY'});
  const directory=path.join(f.root,'exports');await fs.mkdir(directory);
  const exporter=createExportService({userDataDir:f.root,settings:f.settings,repository:f.repository,chooseDirectory:async()=>({directory})});
  const result=await exporter.exportArtifacts({taskId:id,kind:'bundle'});
  assert.equal(result.ok,true,result.error);
  assert.deepEqual(await fs.readFile(path.join(result.folder,'成片.mp4')),await fs.readFile(media.source));
  assert.deepEqual(await fs.readFile(file),original);
  for(const [name,data]of [['task.json',{schemaVersion:2}],['meta.json',{schemaVersion:1,version:2}]]){
    const otherId='2026-12-02T00-00-00-000Z-'+randomUUID().slice(0,8),otherFolder=path.join(f.root,'tasks',otherId);
    await fs.mkdir(otherFolder);const otherFile=path.join(otherFolder,name),bytes=Buffer.from(JSON.stringify({id:otherId,status:'completed',...data}));
    await fs.writeFile(otherFile,bytes);const future=await f.repository.locate(otherId);
    assert.equal(future.kind,'future');assert.equal(future.capabilities.edit,false);assert.equal(future.capabilities.export,true);
    await assert.rejects(f.repository.updateCurrent(otherId,{status:'failed'}),{code:'TASK_READ_ONLY'});assert.deepEqual(await fs.readFile(otherFile),bytes);
  }
});
test('30000字密集句界只归档阶段时间线事实，元数据小于2MiB且可读',async t=>{
  const f=await fixture(t,{denseCues:true}),stage=f.request.project.stages[0];
  stage.text='字。'.repeat(15000);f.request.project.stages=[stage];
  f.request.settings.coverSource={...f.request.settings.coverSource,stage_id:stage.id,source_id:stage.source.token,original_seconds:.2};
  const result=await f.service.runTask(f.request),file=path.join(result.folder,'meta.json');
  const metadataBytes=(await fs.stat(file)).size;
  assert.ok(metadataBytes<2*1024*1024);
  t.diagnostic(JSON.stringify({metadataBytes,cueCount:15000,limitBytes:2*1024*1024}));
  const entry=await f.repository.locate(result.id);
  assert.equal(entry.kind,'current');assert.equal(entry.data.status,'completed');
  assert.deepEqual(Object.keys(entry.data.timeline).sort(),['version','sampleRate','fps','totalSamples','totalFrames','stages','transitions'].sort());
  const events=JSON.parse(await fs.readFile(await f.repository.safeFile(entry,entry.data.narration[0].eventsRelative),'utf8'));
  assert.equal(events.cues.length,15000);
  assert.equal(result.timeline.cues.length,15000);
});
test('schema2旧30fps按原规则可读且字节不变，schema3严格区分future和corrupt',async t=>{
  const f=await fixture(t),result=await f.service.runTask(f.request),entry=await f.repository.locate(result.id),file=path.join(result.folder,'meta.json'),modern=JSON.parse(await fs.readFile(file,'utf8'));
  const old=structuredClone(modern);old.schemaVersion=2;old.project.version=1;old.project.stages[0].transition={historical:'unchanged'};old.timeline.version=1;delete old.timeline.transitions;old.report.version=1;
  const bytes=Buffer.from(JSON.stringify(old,null,2)+'\n');await fs.writeFile(file,bytes);assert.equal((await f.repository.locate(result.id)).kind,'current');assert.deepEqual(await fs.readFile(file),bytes);
  for(const target of ['project','timeline','report']){const future=structuredClone(modern);future[target].version=99;await fs.writeFile(file,JSON.stringify(future));const saved=await fs.readFile(file),found=await f.repository.locate(result.id);assert.equal(found.kind,'future');assert.equal(found.capabilities.delete,false);await assert.rejects(f.repository.updateCurrent(result.id,{status:'failed'}));assert.deepEqual(await fs.readFile(file),saved);}
  for(const version of [-1,'3',null]){const bad=structuredClone(modern);bad.timeline.version=version;await fs.writeFile(file,JSON.stringify(bad));assert.equal((await f.repository.locate(result.id)).kind,'corrupt');}
  const wrong=structuredClone(modern);wrong.timeline.transitions[0].startFrame++;await fs.writeFile(file,JSON.stringify(wrong));assert.equal((await f.repository.locate(result.id)).kind,'corrupt');
  const mismatch=structuredClone(old);mismatch.project.version=2;await fs.writeFile(file,JSON.stringify(mismatch));assert.equal((await f.repository.locate(result.id)).kind,'corrupt');
});
