'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto');
const {createNarrationService}=require('../desktop/core/narration-service.cjs');
const {removeTimedFixture}=require('./helpers/timing-cleanup.cjs');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fixture(t){
 const root=path.join(__dirname,'.cache','a2-fast-narration',randomUUID());await fs.mkdir(root,{recursive:true});let calls=0,wait=null,started=null,revision=1;
 const runner=async(spec,{input:body,signal})=>{
  calls++;if(wait){started?.();await Promise.race([wait,new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(Error('cancelled'),{name:'AbortError',code:'ABORT_ERR'})),{once:true}))]);}
  const folder=spec.args[1];await fs.mkdir(folder,{recursive:true});const count=4800,b=Buffer.alloc(44+count*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(count*2,40);
  const request=body.request,text=request.text,cues=[{text,startSample:0,endSample:count}];
  const events=request.provider==='siliconflow'?{version:1,sampleRate:48000,sampleCount:count,text,timingSource:'sentence-synthesis',rawEvents:[],words:[],sentences:[{text,charStart:0,charEnd:text.length,startSample:0,endSample:count}],cues,splitPoints:[]}:{version:1,sampleRate:48000,sampleCount:count,text,rawEvents:[{type:'WordBoundary',text,offset:0,duration:1000000}],words:[{text,charStart:0,charEnd:text.length,startSample:0,endSample:count}],cues,splitPoints:[]};
  const payloads={raw:Buffer.from('controlled'),pcm:b,events:Buffer.from(JSON.stringify(events))};for(const [role,name]of Object.entries({raw:'raw.mp3',pcm:'voice.wav',events:'events.json'}))await fs.writeFile(path.join(folder,name),payloads[role]);
  await fs.writeFile(path.join(folder,'manifest.json'),JSON.stringify({version:1,key:body.key,request,sampleRate:48000,channels:1,sampleFormat:'s16le',sampleCount:count,files:Object.fromEntries(Object.entries(payloads).map(([role,bytes])=>[role,{size:bytes.length,sha256:sha(bytes)}]))}));
 };
 const service=createNarrationService({userDataDir:root,runtime:{backend:(_kind,args)=>({args})},runner,resolveConnection:async()=>({provider:'siliconflow',apiKey:'fixture-only',baseUrl:'https://fixture.invalid',revision})});
 t.after(async()=>{await service.close();await removeTimedFixture(root,{recursive:true,force:true});});
 return {root,service,calls:()=>calls,setWait:(promise,callback)=>{wait=promise;started=callback;},setRevision:v=>revision=v};
}
const edge=text=>({text,voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'}});
test('strict hot hit completes while an unrelated cold provider is still blocked',async t=>{
 const f=await fixture(t),input=edge('已缓存。'),artifact=await f.service.prepare(input);let finish,began;const gate=new Promise(r=>finish=r),started=new Promise(r=>began=r);f.setWait(gate,began);t.after(()=>finish());
 const cold=f.service.prepare(edge('新的冷段。'));await started;
 const hit=await Promise.race([f.service.prepare(input),new Promise((_,reject)=>setTimeout(()=>reject(Error('hot hit was queued behind cold provider')),1000).unref())]);assert.equal(hit.key,artifact.key);assert.equal(hit.cacheHit,true);assert.equal(f.calls(),2);finish();await cold;
});
test('fast lookup retains integrity validation and cached connection revision rejection',async t=>{
 const f=await fixture(t),input=edge('校验。'),artifact=await f.service.prepare(input);await fs.writeFile(artifact.pcmPath,'corrupted');assert.equal(await f.service.resolve(artifact.key),null);await f.service.prepare(input);assert.equal(f.calls(),2);
 const connection={text:'连接句。',voice:'alex',rate:1,tts:{provider:'connection',connectionId:randomUUID(),connectionRevision:1}};
 await f.service.prepare(connection);assert.equal(f.calls(),3);f.setRevision(2);await assert.rejects(f.service.prepare(connection),{code:'REVISION_CONFLICT'});assert.equal(f.calls(),3);
});
