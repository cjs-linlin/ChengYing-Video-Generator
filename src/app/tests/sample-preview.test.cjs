'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createSamplePreview,SAMPLE_TEXT,SAMPLE_STAGE_ID}=require('../desktop/core/sample-preview.cjs');
const {narrationKey}=require('../desktop/core/project-model.cjs');
function fixture(){
 const cache=new Map(),inputs=[];let held=0,epoch=0;
 const narration={hold:()=>{held++;let done=false;return()=>{if(!done){done=true;held--;}};},resolve:async key=>cache.get(key),prepare:async input=>{
  const key=narrationKey(input);if(!cache.has(key)){inputs.push(structuredClone(input));cache.set(key,{key,sampleRate:48000,sampleCount:48001,hashes:{pcm:'a'.repeat(64)}});}return cache.get(key);
 }};
 const snapshot=createSamplePreview({narration,getEpoch:()=>epoch});
 const request={draftEpoch:0,previewRevision:1,basis:'sample',mode:'mix',scope:'full',voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'},voiceVolume:1};
 return {snapshot,request,inputs,cache,held:()=>held,setEpoch:n=>epoch=n};
}
test('固定示例忽略实际稿件/坏视频工程，后期与稿件变更复用声音，音色参数变更另建缓存',async()=>{
 const f=fixture(),draft={version:999,stages:[{text:'实际稿件不应合成',source:'坏源'}]},before=JSON.stringify(draft);
 const first=await f.snapshot({...f.request,project:draft,text:'恶意覆盖示例'},3);assert.equal(first.project.stages[0].text,SAMPLE_TEXT);assert.equal(first.project.stages[0].source,null);assert.equal(first.basis,'sample');assert.equal(JSON.stringify(draft),before);first.release();
 const second=await f.snapshot({...f.request,voiceVolume:.5,music:true,volume:.25,project:{stages:[]}},3);assert.equal(f.inputs.length,1);assert.equal(f.inputs[0].text,SAMPLE_TEXT);assert.equal(second.narrations[SAMPLE_STAGE_ID].key,first.narrations[SAMPLE_STAGE_ID].key);second.release();
 const pitched=await f.snapshot({...f.request,tts:{provider:'edge',pitch:2}},3);pitched.release();assert.equal(f.inputs.length,2);
 assert.equal(f.held(),0);assert.equal(first.isCurrent(),true);f.setEpoch(1);assert.equal(first.isCurrent(),false);
});
test('独听音乐不发TTS且无需有效音色，终检仅resolve不偷偷重合成',async()=>{
 const f=fixture(),music=await f.snapshot({...f.request,mode:'music',voice:''},1);assert.deepEqual(music.narrations,{});music.release();assert.equal(f.inputs.length,0);
 await assert.rejects(f.snapshot(f.request,1,{readOnly:true}),{code:'NARRATION_NOT_READY'});assert.equal(f.inputs.length,0);assert.equal(f.held(),0);
 const ready=await f.snapshot(f.request,1);ready.release();const read=await f.snapshot(f.request,1,{readOnly:true});assert.equal(read.snapshotKey,ready.snapshotKey);read.release();assert.equal(f.inputs.length,1);
 await assert.rejects(f.snapshot({...f.request,leftStageId:SAMPLE_STAGE_ID},1),{code:'INVALID_PREVIEW'});
});
test('取消示例合成释放hold，不把迟到声音交给混音',async()=>{
 let released=0,started;const preparing=new Promise(resolve=>started=resolve),controller=new AbortController();
 const snapshot=createSamplePreview({getEpoch:()=>0,narration:{hold:()=>()=>released++,prepare:(_input,{signal})=>new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>reject(Object.assign(new Error('已取消'),{name:'AbortError'})),{once:true});started();})}});
 const f=fixture(),work=snapshot(f.request,1,{signal:controller.signal});await preparing;controller.abort();await assert.rejects(work,{name:'AbortError'});assert.equal(released,1);
});
