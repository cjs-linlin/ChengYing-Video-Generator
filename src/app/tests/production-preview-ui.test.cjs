const test=require('node:test'),assert=require('node:assert/strict');
const {effectScope,ref,nextTick}=require('vue');
const {useProductionPreview}=require('../src/stages/useProductionPreview.mjs');
const job=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function fixture(overrides={}){
 const scope=effectScope(),revision=ref(1),signature=ref('a'),sampleSignature=ref('sound'),enabled=ref(true),requests=[],cancelled=[];let progress,prepares=0,syncs=0;
 const api={syncStageDraft:async r=>{syncs++;return{ok:true};},prepareAudioPreview:async request=>{requests.push(request);return {...request,audioUrl:'studio-media://local/audio',sampleRate:48000,sampleCount:48000};},prepareFrontendPreview:async request=>{requests.push(request);return {...request,version:1,playbackToken:request.requestId,status:'ready',timeline:{totalSamples:48000},window:{startSample:0,endSample:48000}};},releaseFrontendPreview:async i=>cancelled.push(i),cancelPreview:async i=>cancelled.push(i),onPreviewProgress:fn=>{progress=fn;return()=>{progress=null;};},...overrides};
 const preview=scope.run(()=>useProductionPreview({api:()=>api,revision,getRequest:()=>({draftEpoch:0,project:{version:2},voiceVolume:1,voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'}}),getSignature:()=>signature.value,getSampleSignature:()=>sampleSignature.value,prepare:async()=>{prepares++;},isBusy:()=>false,enabled:()=>enabled.value}));
 return {scope,revision,signature,sampleSignature,enabled,requests,cancelled,preview,progress:event=>progress?.(event),prepares:()=>prepares,syncs:()=>syncs};
}
test('音乐试听不发TTS；新混音请求才准备已有配音；请求identity含初始epoch0',async()=>{
 const f=fixture();await f.preview.request('audio',{mode:'music',scope:'full'});assert.equal(f.prepares(),0);assert.equal(f.preview.state.value.status,'ready');assert.equal(f.requests[0].draftEpoch,0);
 await f.preview.request('audio',{mode:'mix',scope:'full'});assert.equal(f.prepares(),1);assert.ok(f.cancelled.length);assert.notEqual(f.requests[0].requestId,f.requests[1].requestId);f.scope.stop();
});

test('固定示例不准备/同步阶段，也不传工程；稿件变化继续试听、声音变化立即停止',async()=>{
 const f=fixture();await f.preview.request('audio',{mode:'mix',scope:'full',basis:'sample'});
 assert.equal(f.prepares(),0);assert.equal(f.syncs(),0);assert.equal(f.requests[0].project,undefined);assert.equal(f.requests[0].basis,'sample');assert.equal(f.preview.state.value.status,'ready');
 f.signature.value='edited track';assert.equal(f.preview.state.value.status,'ready');assert.equal(f.cancelled.length,0);
 f.sampleSignature.value='new volume';assert.equal(f.preview.state.value.status,'idle');assert.equal(f.cancelled.length,1);f.scope.stop();
});
test('同epoch编辑、返回和停止废弃迟到结果与进度，不自动复播',async()=>{
 const pending=job(),f=fixture({prepareFrontendPreview:r=>{f.requests.push(r);return pending.promise;}});
 const work=f.preview.request('audio',{mode:'mix'});await nextTick();await new Promise(r=>setImmediate(r));assert.equal(f.requests.length,1);
 const request=f.requests[0];f.signature.value='edited';assert.equal(f.preview.state.value.status,'idle');assert.equal(f.cancelled.length,1);
 f.progress({...request,message:'stale'});assert.equal(f.preview.state.value.status,'idle');pending.resolve({...request,audioUrl:'old'});await work;assert.equal(f.preview.state.value.status,'idle');
 f.enabled.value=false;f.progress({...request,message:'late after navigation'});assert.equal(f.preview.state.value.status,'idle');f.scope.stop();
});
test('较早请求与不同revision结果不能顶替新试听',async()=>{
 const pending=[],f=fixture({prepareFrontendPreview:r=>{const x=job();pending.push({r,...x});return x.promise;}});
 const one=f.preview.request('audio',{mode:'music'});await new Promise(r=>setImmediate(r));const two=f.preview.request('audio',{mode:'music'});await new Promise(r=>setImmediate(r));
 pending[1].resolve({...pending[1].r,playbackToken:'new',status:'ready'});await two;pending[0].resolve({...pending[0].r,playbackToken:'old',status:'ready'});await one;assert.equal(f.preview.state.value.playbackToken,'new');f.scope.stop();
});

test('发布预览使用实际工程前端清单且离开释放，不调用视频合成接口',async()=>{
 const f=fixture({prepareFrontendPreview:async r=>{f.requests.push(r);return {...r,version:1,status:'ready',playbackToken:'publish',timeline:{totalSamples:96000}};},preparePublishPreview:()=>{throw Error('must not render');}});
 await f.preview.request('publish',{mode:'mix',scope:'full'});assert.equal(f.prepares(),1);assert.equal(f.syncs(),1);
 assert.equal(f.preview.state.value.playbackToken,'publish');assert.equal(f.requests[0].basis,undefined);
 f.enabled.value=false;assert.equal(f.preview.state.value.status,'idle');assert.ok(f.cancelled.length);f.scope.stop();
});

test('后台发布不等待TTS，转场默认mix且使用前端清单',async()=>{const f=fixture();await f.preview.request('publish',{background:true,prepareMusic:false});assert.equal(f.prepares(),0);assert.equal(f.requests[0].prepareMusic,false);await f.preview.request('boundary',{leftStageId:'boundary'});assert.equal(f.requests[1].mode,'mix');assert.equal(f.requests[1].scope,'boundary');assert.equal(f.preview.state.value.strategy,'frontend');f.scope.stop();});
