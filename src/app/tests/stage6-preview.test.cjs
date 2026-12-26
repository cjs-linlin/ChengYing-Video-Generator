'use strict';
const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {createPreviewService}=require('../desktop/core/preview-service.cjs');
const {createStageSession}=require('../desktop/stage-session.cjs');
const {narrationKey,requestKey}=require('../desktop/core/project-model.cjs');
const {productionSettings}=require('../desktop/core/output-spec.cjs');
const {buildTimeline}=require('../desktop/core/timeline-plan.cjs');
const gate=()=>{let resolve;const promise=new Promise(done=>resolve=done);return{resolve,promise};};
function wav(count){const b=Buffer.alloc(44+count*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(count*2,40);return b;}
async function fixture(t){
  const root=path.join(__dirname,'.cache','stage6-preview',randomUUID());await fs.mkdir(root,{recursive:true});
  const stages=Array.from({length:4},(_,i)=>({id:randomUUID(),text:'口播'+i+'。',label:'标签'+i,source:{token:randomUUID(),inSeconds:0,outSeconds:1},transition:{mode:'fade',durationSeconds:.5}})),project={version:2,showTags:true,tagPosition:'left',stages},settings=productionSettings({music:false,videoAspect:'16:9'});
  const narrations=Object.fromEntries(stages.map((s,i)=>[s.id,{sampleRate:48000,sampleCount:48001+i,key:String(i).repeat(64),hashes:{pcm:'a'.repeat(64)},pcmPath:'/pcm',rawPath:'/raw',eventsPath:'/events',manifestPath:'/manifest'}]));
  let epoch=0,current={project,settings,narrations,assets:{musicPath:null,subtitleMaskPath:null},assetHashes:{music:null,subtitleMask:null},sources:Object.fromEntries(stages.map(s=>[s.source.token,{file:'/video',sha256:'b'.repeat(64)}])),previewRevision:1},busy=false,closedCount=0,calls=0,block=null;
  const urls=[],revoked=[],events=[],runtime={backend:(kind,args)=>({kind,args}),tool:()=>'/ffprobe'};
  const signature=()=>requestKey(current);
  const resolveSnapshot=async(request,owner)=>{const key=signature(),snapshot=structuredClone(current);snapshot.timeline=Object.keys(snapshot.narrations).length?buildTimeline({project:snapshot.project,narrations:snapshot.narrations,fps:snapshot.settings.outputFps}):null;return {...snapshot,owner,draftEpoch:epoch,snapshotKey:key,isCurrent:()=>key===signature(),release:()=>closedCount++};};
  const runner=async(spec,{signal,onProgress}={})=>{
    if(spec.command==='/ffprobe')return JSON.stringify({streams:[{duration:'3.5'}],format:{duration:'3.5'}});
    calls++;const plan=JSON.parse(await fs.readFile(spec.args[1],'utf8')),output=spec.args[3];onProgress?.('controlled mixer');
    if(block){const b=block;await new Promise((resolve,reject)=>{const abort=()=>{b.resolve();const error=new Error('cancel');error.name='AbortError';reject(error);};if(signal.aborted){abort();return;}signal.addEventListener('abort',abort,{once:true});b.promise.then(resolve);});}
    if(signal.aborted){const e=new Error('cancel');e.name='AbortError';throw e;}
    await fs.mkdir(output);const count=plan.window.endSample-plan.window.startSample,music=plan.mode!=='voice'&&plan.settings.music;
    const mixed=wav(plan.totalSamples);await fs.writeFile(path.join(output,'mix.wav'),mixed);
    const report={version:2,sample_rate:48000,total_samples:plan.totalSamples,sample_count:count,global_start_sample:plan.window.startSample,mix_version:1,mix_sha256:createHash('sha256').update(mixed).digest('hex'),peak:.4,voice_volume:plan.settings.voiceVolume,bgm_volume:music?plan.settings.volume:0,bgm_speed:music?plan.settings.musicSpeed:null,bgm_fade_out_seconds:music?Math.min(plan.settings.musicFadeOut,plan.totalSamples/48000):null,duration_basis:plan.durationBasis};
    if(spec.args[0]==='--audio-plan')await fs.writeFile(path.join(output,'audio.wav'),wav(count));
    else{await fs.writeFile(path.join(output,'final.mp4'),'controlled mp4');Object.assign(report,{width:plan.width,height:plan.height,fps:plan.fps,global_start_frame:plan.window.startFrame,window_frame_count:plan.window.endFrame-plan.window.startFrame,video_frame_count:plan.window.endFrame-plan.window.startFrame,local_boundary_frame:plan.previewKind==='publish'?null:plan.transitions.find(row=>row.leftStageId===plan.leftStageId).boundaryFrame-plan.window.startFrame});}
    await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report));return JSON.stringify(report);
  };
  const service=createPreviewService({userDataDir:root,runtime,runner,getEpoch:()=>epoch,isBusy:()=>busy,resolveSnapshot,mediaUrl:file=>{urls.push(file);return 'media://'+urls.length;},revokeUrl:url=>revoked.push(url),send:(owner,event)=>events.push({owner,...event})});
  t.after(async()=>{await service.close();await removeTimedFixture(root,{recursive:true,force:true});});
  return {root,service,current,stages,urls,revoked,events,request:extra=>({draftEpoch:epoch,requestId:randomUUID(),previewRevision:current.previewRevision,mode:'mix',scope:'full',...extra}),setBusy:b=>busy=b,setEpoch:n=>epoch=n,setBlock:b=>block=b,calls:()=>calls,releases:()=>closedCount};
}
test('缓存核验复用，输出/转场不重混，篡改实际WAV会重建',async t=>{
  const f=await fixture(t),a=await f.service.prepareAudio(f.request(),11);assert.equal(a.cacheHit,false);assert.equal(a.sampleCount,192010);
  f.current.settings.outputFps=60;f.current.project.stages[0].transition.mode='zoomin';f.current.previewRevision++;
  const b=await f.service.prepareAudio(f.request(),11);assert.equal(b.cacheHit,true);assert.equal(a.cacheKey,b.cacheKey);assert.equal(f.calls(),1);assert.ok(f.revoked.includes('media://1'));
  await fs.writeFile(f.urls.at(-1),wav(10));const c=await f.service.prepareAudio(f.request(),11);assert.equal(c.cacheHit,false);assert.equal(f.calls(),2);assert.equal(c.sampleCount,192010);assert.ok(f.releases()>=6);
  assert.ok(f.events.every(e=>Number.isSafeInteger(e.previewRevision)&&e.requestId));
});

test('发布整段预览严格全窗，单段无需转场，缓存复用/改音量失效/拒绝固定示例',async t=>{
 const f=await fixture(t);f.current.project.stages=f.current.project.stages.slice(0,1);
 const first=await f.service.preparePublish(f.request(),9);assert.equal(first.scope,'full');assert.equal(first.globalStartSample,0);assert.equal(first.globalStartFrame,0);assert.equal(first.sampleCount,48001);assert.equal(first.localBoundaryFrame,null);assert.ok(first.videoUrl);assert.equal(first.timeline.stages.length,1);
 const again=await f.service.preparePublish(f.request(),9);assert.equal(again.cacheHit,true);assert.equal(again.cacheKey,first.cacheKey);
 f.current.settings.voiceVolume=2;const changed=await f.service.preparePublish(f.request(),9);assert.notEqual(changed.cacheKey,first.cacheKey);assert.equal(changed.effective.voiceVolume,2);
 await assert.rejects(f.service.preparePublish(f.request({basis:'sample'}),9));
 await f.service.cancel(null,9);assert.ok(f.revoked.length>=3);
});
test('同epoch同revision内容变更拒绝迟到结果，新请求/取消等待旧运行退出',async t=>{
  const f=await fixture(t),g=gate();f.setBlock(g);const first=f.service.prepareAudio(f.request(),7);await new Promise(r=>setTimeout(r,30));
  f.current.settings.voiceVolume=.5;f.setBlock(null);g.resolve();await assert.rejects(first,e=>e.code==='STALE_PREVIEW');assert.equal(f.urls.length,0);
  const g2=gate();f.setBlock(g2);const old=f.service.prepareAudio(f.request(),7);await new Promise(r=>setTimeout(r,30));f.current.settings.voiceVolume=.6;f.setBlock(null);const newer=f.service.prepareAudio(f.request(),7);await assert.rejects(old,{name:'AbortError'});const result=await newer;assert.equal(result.effective.voiceVolume,.6);
  const g3=gate();f.current.settings.voiceVolume=.7;f.setBlock(g3);const pending=f.service.prepareAudio(f.request(),7);const reject=assert.rejects(pending,{name:'AbortError'});await new Promise(r=>setTimeout(r,30));f.setEpoch(99);f.setBusy(true);await f.service.cancel({requestId:f.events.at(-1).requestId},7);await reject;
  await assert.rejects(f.service.prepareAudio(f.request(),7),{code:'TASK_BUSY'});assert.equal((await fs.readdir(path.join(f.root,'preview-cache'))).some(name=>name.startsWith('.prepare-')),false);
});
test('音乐独听无配音可按旧speed有界，边界真实全局窗与360规格',async t=>{
  const f=await fixture(t);f.current.narrations={};f.current.settings.music=true;f.current.settings.musicSpeed=1.5;f.current.assets.musicPath='/authorized-music';f.current.assetHashes.music='c'.repeat(64);
  const result=await f.service.prepareAudio(f.request({mode:'music'}),1);assert.equal(result.durationBasis,'track-preview');assert.equal(result.sampleCount,112000);
  const failure=await f.service.prepareAudio(f.request({mode:'voice'}),1).catch(e=>e);assert.equal(failure.code,'NARRATION_NOT_READY');assert.equal(failure.stageId,f.stages[0].id);
  const fresh=await fixture(t),boundary=await fresh.service.prepareBoundary(fresh.request({leftStageId:fresh.stages[1].id}),1);assert.equal(boundary.scope,'boundary');assert.equal(boundary.width,640);assert.equal(boundary.height,360);assert.ok(boundary.videoUrl);assert.equal(boundary.audioUrl,undefined);assert.equal(boundary.globalStartSample,boundary.globalStartFrame*1600);
});
test('StageSession只resolve缓存，完整签名拦同revision编辑，不隐发TTS',async()=>{
  let hold=0,prepare=0,resolveGate=null;
  const config={voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'}},rows=[{id:randomUUID(),label:'',text:'口播。',source:null,transition:{mode:'none',durationSeconds:.5}}],project={version:2,showTags:false,tagPosition:'left',stages:rows},base={draftEpoch:0,previewRevision:1,project,...config};
  const narration={keyFor:narrationKey,hold:()=>{hold++;return()=>hold--;},prepare:()=>{prepare++;},resolve:async key=>{if(resolveGate)await resolveGate.promise;return{key,sampleRate:48000,sampleCount:48000,hashes:{pcm:'a'.repeat(64)}};}};
  const session=createStageSession({narration,getEpoch:()=>0,mediaUrl:()=>'',runtime:{},runner:()=>{},send:()=>{}});
  session.sync(base,1);const snapshot=await session.previewSnapshot({...base,mode:'mix'},1);assert.equal(snapshot.timeline,null);assert.equal(Object.keys(snapshot.narrations).length,1);assert.equal(snapshot.isCurrent(),true);assert.equal(prepare,0);
  session.sync({...base,voiceVolume:.5},1);assert.equal(snapshot.isCurrent(),false);snapshot.release();assert.equal(hold,0);
  await assert.rejects(session.previewSnapshot({...base,mode:'mix'},1),{code:'STALE_PREVIEW'});
  session.sync(base,1);resolveGate=gate();const pending=session.previewSnapshot({...base,mode:'mix'},1);session.sync({...base,voiceVolume:.75},1);resolveGate.resolve();await assert.rejects(pending,{code:'STALE_PREVIEW'});assert.equal(hold,0);assert.equal(prepare,0);
});
