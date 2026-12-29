'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {UUID}=require('./project-model.cjs');
const {ordinaryDirectory,samePath}=require('./workspace-settings.cjs');
const {openPcmAsset}=require('./pcm-reader.cjs');
const {createNeutralMusicService}=require('./neutral-music-service.cjs');
const {throwIfAborted}=require('./backend-runner.cjs');
const {withTiming}=require('./performance-timing.cjs');
const fail=(message,code='INVALID_FRONTEND_PREVIEW')=>Object.assign(new Error(message),{code});
const identity=request=>({draftEpoch:request.draftEpoch,requestId:request.requestId,previewRevision:request.previewRevision});
function createFrontendPreviewService({userDataDir,runtime,runner,getEpoch,isBusy=()=>false,resolveSnapshot,getAssets=()=>({}),mediaUrl,revokeUrl}){
 const leases=new Map(),active=new Map(),warmups=new Map(),neutral=createNeutralMusicService({userDataDir,runtime,runner});let closed=false;
 const assetIdentity=(value,item)=>item.request.mode==='voice'?'voice':JSON.stringify({musicPath:value.musicPath||null,musicHash:value.musicHash||null});
 function check(item){
  throwIfAborted(item.controller.signal);
  if(closed||getEpoch()!==item.request.draftEpoch||active.get(item.owner)!==item||isBusy()||item.snapshot&&!item.snapshot.isCurrent()||item.assetsIdentity!==undefined&&item.assetsIdentity!==assetIdentity(getAssets(),item))throw fail('当前播放内容已失效。','STALE_PREVIEW');
 }
 async function cleanup(item){
  if(item.cleaned)return;item.cleaned=true;
  const opens=[...item.assets.values()].map(asset=>asset.opening).filter(Boolean);await Promise.allSettled(opens);
  await Promise.allSettled([...item.assets.values()].map(asset=>asset.reader?.close()));
  for(const url of item.urls)revokeUrl?.(url);item.urls=[];
  item.snapshot?.release?.();item.snapshot=null;for(const release of item.holds)release();item.holds=[];item.assets.clear();
 }
 async function stop(item){
  if(!item)return;item.controller.abort();if(active.get(item.owner)===item)active.delete(item.owner);leases.delete(item.token);
  await item.promise?.catch(()=>{});await Promise.allSettled([...item.reads]);await cleanup(item);
 }
 function register(item,key,pcmPath,sampleCount){
  const existing=[...item.assets.entries()].find(([,asset])=>asset.key===key);
  if(existing)return existing[0];
  const assetKey=randomUUID();item.assets.set(assetKey,{key,pcmPath,sampleCount,reader:null,opening:null});return assetKey;
 }
 function windowFor(timeline,request){
  if(!timeline)return null;
  if(request.scope==='stage'){
   const stage=timeline.stages.find(row=>row.id===request.stageId);if(!stage)throw fail('试听阶段不存在。');
   return {startSample:stage.startSample,endSample:stage.endSample,startFrame:stage.startFrame,endFrame:stage.endFrame};
  }
  if(request.scope==='boundary'){
   const transition=timeline.transitions?.find(row=>row.leftStageId===request.leftStageId);if(!transition)throw fail('试听转场边界不存在。');
   const startFrame=Math.max(0,transition.startFrame-timeline.fps),endFrame=Math.min(timeline.totalFrames,transition.endFrame+timeline.fps);
   return {startFrame,endFrame,startSample:startFrame*48000/timeline.fps,endSample:Math.min(timeline.totalSamples,endFrame*48000/timeline.fps)};
  }
  return {startSample:0,endSample:timeline.totalSamples,startFrame:0,endFrame:timeline.totalFrames};
 }
 async function work(item){
  try{
   check(item);const request=item.request,snapshot=await resolveSnapshot(request,item.owner);item.snapshot=snapshot;check(item);
   if(snapshot.owner!==item.owner||snapshot.draftEpoch!==request.draftEpoch||typeof snapshot.isCurrent!=='function')throw fail('前端播放快照身份无效。');
   const selected=getAssets();item.assetsIdentity=assetIdentity(selected,item);
   const stages=snapshot.project.stages.map(stage=>{
    const artifact=snapshot.narrations[stage.id],source=stage.source&&snapshot.sources[stage.source.token];
    return {id:stage.id,key:artifact?.key||null,sampleCount:artifact?.sampleCount||null,pcmAssetKey:artifact?register(item,artifact.key,artifact.pcmPath,artifact.sampleCount):null,
      cues:artifact?.cues||[],splitPoints:artifact?.splitPoints||[],source:source?{token:source.token,url:source.url,inSeconds:stage.source.inSeconds,outSeconds:stage.source.outSeconds,width:source.width,height:source.height,displayWidth:source.displayWidth||source.width,displayHeight:source.displayHeight||source.height}:null};
   });
   let music=null;
   if(request.mode!=='voice'&&snapshot.settings.music){
    if(!selected.musicPath)throw fail('背景音乐已失效，请重新选择。','MUSIC_NOT_READY');
    const prepared=await neutral.prepare({source:selected.musicPath,sourceHash:selected.musicHash||null,speed:snapshot.settings.musicSpeed},{signal:item.controller.signal,allowPrepare:request.prepareMusic===true});check(item);
    if(prepared.pending)music={status:'pending',key:prepared.key,pcmAssetKey:null,sampleRate:48000,sampleCount:null,speedApplied:prepared.speedApplied};
    else{item.holds.push(neutral.hold(prepared.key));music={status:'ready',key:prepared.key,pcmAssetKey:register(item,prepared.key,prepared.pcmPath,prepared.sampleCount),sampleRate:48000,sampleCount:prepared.sampleCount,speedApplied:prepared.speedApplied};}
   }else if(request.mode==='music')throw fail('请先选择并启用背景音乐。','MUSIC_NOT_READY');
   const assets={};
   if(snapshot.settings.subtitle&&snapshot.settings.subtitleMask&&snapshot.settings.subtitleMaskStyle?.mode==='image'){
    const file=selected.subtitleMaskPath;
    if(typeof file!=='string'||!path.isAbsolute(file))throw fail('字幕蒙版图片已失效。','ASSET_UNAVAILABLE');
    await ordinaryDirectory(fs,path.dirname(file));const stat=await fs.lstat(file);
    if(!stat.isFile()||stat.isSymbolicLink()||!samePath(file,await fs.realpath(file)))throw fail('字幕蒙版图片已失效。','ASSET_UNAVAILABLE');
    if(mediaUrl){assets.subtitleMaskUrl=mediaUrl(file);item.urls.push(assets.subtitleMaskUrl);}
   }
   check(item);
   const trackOnly=request.mode==='music'&&!snapshot.timeline;
   const timeline=trackOnly?null:snapshot.timeline;
   const window=trackOnly?{startSample:0,endSample:480000,startFrame:0,endFrame:Math.ceil(10*snapshot.settings.outputFps)}:windowFor(timeline,request);
   const missingStageIds=trackOnly?[]:snapshot.missingStageIds||[];
   const status=(trackOnly||timeline)&&(!music||music.status==='ready')?'ready':'waiting';
   return {version:1,...identity(request),playbackToken:item.token,status,mode:request.mode,scope:request.scope,sampleRate:48000,missingStageIds,timeline,window,stages,music,
    ...(trackOnly?{durationBasis:'track-preview'}:snapshot.durationBasis?{durationBasis:snapshot.durationBasis}:{}),assets,
    effective:Object.fromEntries(['voiceVolume','volume','musicFadeOut','musicSpeed'].map(key=>[key,snapshot.settings[key]]))};
  }catch(error){await cleanup(item);if(active.get(item.owner)===item)active.delete(item.owner);leases.delete(item.token);throw error;}
 }
 function prepare(request,owner){
  if(closed)return Promise.reject(fail('前端播放服务已关闭。'));
  if(!request||request.draftEpoch!==getEpoch()||!Number.isSafeInteger(request.draftEpoch)||request.draftEpoch<0||!UUID.test(request.requestId)||!Number.isSafeInteger(request.previewRevision)||request.previewRevision<1||!['voice','music','mix'].includes(request.mode)||request.scope!==undefined&&!['full','stage','boundary'].includes(request.scope)||request.prepareMusic!==undefined&&typeof request.prepareMusic!=='boolean')return Promise.reject(fail('前端播放请求无效。'));
  if(isBusy())return Promise.reject(fail('正式任务运行时暂不可试听。','TASK_BUSY'));
  const previous=active.get(owner),item={owner,request:{...request,scope:request.scope||'full'},token:randomUUID(),controller:new AbortController(),assets:new Map(),reads:new Set(),urls:[],holds:[],snapshot:null,cleaned:false};
  active.set(owner,item);leases.set(item.token,item);
  item.promise=withTiming(userDataDir,'frontend-preview.prepare',{mode:request.mode,scope:request.scope||'full'},async()=>{try{await stop(previous);check(item);return await work(item);}catch(error){await cleanup(item);if(active.get(item.owner)===item)active.delete(item.owner);leases.delete(item.token);throw error;}});return item.promise;
 }
 function readPcm(request,owner){
  const item=request&&leases.get(request.playbackToken);
  if(!item||item.owner!==owner||request.draftEpoch!==item.request.draftEpoch)return Promise.reject(fail('PCM播放引用无效。','INVALID_PCM_LEASE'));
  const asset=item.assets.get(request.pcmAssetKey);if(!asset)return Promise.reject(fail('PCM资源不属于本次播放。','INVALID_PCM_LEASE'));
  if(item.reads.size>=2)return Promise.reject(fail('PCM读取并发超出限制。','PCM_READ_BUSY'));
  const reading=(async()=>{
   check(item);
   if(!asset.opening)asset.opening=openPcmAsset(asset.pcmPath,asset.sampleCount).then(reader=>(asset.reader=reader));
   const reader=await asset.opening;check(item);const result=await reader.read(request.startSample,request.sampleCount,item.controller.signal);check(item);return result;
  })();item.reads.add(reading);return reading.finally(()=>item.reads.delete(reading));
 }
 async function release(request,owner){
  if(!request||request.draftEpoch===undefined)return {ok:true};
  const item=request.playbackToken?leases.get(request.playbackToken):active.get(owner);
  if(item&&item.owner===owner&&item.request.draftEpoch===request.draftEpoch&&(!request.requestId||request.requestId===item.request.requestId))await stop(item);return {ok:true};
 }
 function warmMusic(request,owner){
  if(closed||isBusy())return Promise.reject(fail('当前暂不可准备音乐。','TASK_BUSY'));
  if(!request||request.draftEpoch!==getEpoch()||!Number.isSafeInteger(request.draftEpoch)||request.draftEpoch<0||request.requestId!==undefined&&!UUID.test(request.requestId)||!Number.isFinite(request.musicSpeed)||request.musicSpeed<.5||request.musicSpeed>16)return Promise.reject(fail('音乐预热请求无效。'));
  const previous=warmups.get(owner);previous?.controller.abort();
  const selected=getAssets(),stamp=JSON.stringify({path:selected.musicPath||null,hash:selected.musicHash||null});
  const item={controller:new AbortController(),request:{...request}};warmups.set(owner,item);
  item.promise=(async()=>{
   try{
    if(!selected.musicPath)return {status:'idle',key:null,speedApplied:request.musicSpeed};
    const result=await neutral.prepare({source:selected.musicPath,sourceHash:selected.musicHash||null,speed:request.musicSpeed},{signal:item.controller.signal,allowPrepare:true});
    throwIfAborted(item.controller.signal);
    const latest=getAssets();if(closed||getEpoch()!==request.draftEpoch||warmups.get(owner)!==item||stamp!==JSON.stringify({path:latest.musicPath||null,hash:latest.musicHash||null}))throw fail('音乐来源已改变。','STALE_PREVIEW');
    return {status:'ready',key:result.key,speedApplied:result.speedApplied};
   }finally{if(warmups.get(owner)===item)warmups.delete(owner);}
  })();return item.promise;
 }
 async function retire(owner){
  const items=owner===undefined?[...leases.values()]:[...leases.values()].filter(item=>item.owner===owner),warming=owner===undefined?[...warmups.values()]:[warmups.get(owner)].filter(Boolean);
  for(const item of warming)item.controller.abort();await Promise.all([...items.map(stop),...warming.map(item=>item.promise.catch(()=>{}))]);
 }
 async function close(){closed=true;await retire();await neutral.close();}
 return {prepare,readPcm,release,warmMusic,retire,close};
}
module.exports={createFrontendPreviewService};
