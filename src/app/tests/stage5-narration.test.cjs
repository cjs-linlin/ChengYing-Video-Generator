const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID,createHash } = require('node:crypto');
let createNarrationService;
try { ({ createNarrationService } = require('../desktop/core/narration-service.cjs')); } catch(error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const input = text => ({ text,voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'} });
async function fixture(t, control = {}) {
  const root=path.join(__dirname,'.cache','stage5-narration',randomUUID()); await fs.mkdir(root,{recursive:true});
  let calls=0,service;
  t.after(async()=>{await service?.close();await removeTimedFixture(root,{recursive:true,force:true});});
  const runner=async(spec,{input:body,signal})=>{
    calls++; control.started?.();
    if(body.request.text===control.failText)throw new Error('受控单段网络失败');
    if(control.wait) await control.wait(signal);
    const out=spec.args[1]; await fs.mkdir(out,{recursive:true});
    const count=48000, wav=Buffer.alloc(44+count*2);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(96000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(count*2,40);
    const events={version:1,sampleRate:48000,sampleCount:count,text:body.request.text,rawEvents:[{type:'WordBoundary',text:body.request.text,offset:0,duration:10000000}],words:[{text:body.request.text,charStart:0,charEnd:body.request.text.length,startSample:0,endSample:count}],cues:[{text:body.request.text,startSample:0,endSample:count}],splitPoints:[]};
    const payloads={raw:Buffer.from('actual controlled audio'),pcm:wav,events:Buffer.from(JSON.stringify(events))}, names={raw:'raw.mp3',pcm:'voice.wav',events:'events.json'};
    for(const role of Object.keys(payloads))await fs.writeFile(path.join(out,names[role]),payloads[role]);
    const manifest={version:1,key:body.key,request:body.request,sampleRate:48000,channels:1,sampleFormat:'s16le',sampleCount:count,files:Object.fromEntries(Object.keys(payloads).map(role=>[role,{size:payloads[role].length,sha256:sha(payloads[role])}]))};
    await fs.writeFile(path.join(out,'manifest.json'),JSON.stringify(manifest));return JSON.stringify(manifest);
  };
  service=createNarrationService({userDataDir:root,runtime:{backend:(_kind,args)=>({args})},runner});
  return {service,root,calls:()=>calls};
}
test('同键单队列仅调用一次，局部文字失效、缓存重启与坏缓存重建',async t=>{
  assert.equal(typeof createNarrationService,'function');const f=await fixture(t),a=input('第一句。');
  const [x,y]=await Promise.all([f.service.prepare(a),f.service.prepare(a)]);assert.equal(f.calls(),1);assert.equal(x.cacheHit,false);assert.equal(y.cacheHit,true);
  assert.equal(x.sampleCount,48000);assert.equal((await f.service.resolve(x.key)).pcmPath,x.pcmPath);
  await f.service.prepare(input('第二句。'));assert.equal(f.calls(),2);
  await fs.writeFile(x.pcmPath,'bad');assert.equal(await f.service.resolve(x.key),null);await f.service.prepare(a);assert.equal(f.calls(),3);
  const reopened=createNarrationService({userDataDir:f.root,runtime:{},runner:()=>{throw Error('must not synthesize')}});assert.ok(await reopened.resolve(x.key));await reopened.close();
});
test('单段失败后队列继续，重试只重合成失败段',async t=>{
  const control={failText:'乙。'},f=await fixture(t,control);
  const outcomes=await Promise.allSettled(['甲。','乙。','丙。'].map(text=>f.service.prepare(input(text))));
  assert.deepEqual(outcomes.map(result=>result.status),['fulfilled','rejected','fulfilled']);assert.equal(f.calls(),3);
  control.failText=null;await Promise.all(['甲。','乙。','丙。'].map(text=>f.service.prepare(input(text))));assert.equal(f.calls(),4);
});
test('取消等待所属运行器退出，排队请求不启动且close拒绝新准备',async t=>{
  assert.equal(typeof createNarrationService,'function');let started;const began=new Promise(r=>started=r);let exited=false;
  const f=await fixture(t,{started,wait:signal=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>setTimeout(()=>{exited=true;reject(Object.assign(Error('cancelled'),{name:'AbortError'}));},30),{once:true}))});
  const controller=new AbortController(),active=f.service.prepare(input('取消。'),{signal:controller.signal});await began;
  const queuedController=new AbortController(),queued=f.service.prepare(input('排队。'),{signal:queuedController.signal});queuedController.abort();controller.abort();
  await assert.rejects(active,{name:'AbortError'});assert.equal(exited,true);await assert.rejects(queued,{name:'AbortError'});assert.equal(f.calls(),1);
  await f.service.close();await assert.rejects(f.service.prepare(input('结束。')),/关闭/);
  assert.equal((await fs.readdir(path.join(f.root,'narration-cache'))).filter(n=>n.startsWith('.prepare-')).length,0);
});
