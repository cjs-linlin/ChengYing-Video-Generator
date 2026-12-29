'use strict';

const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {UUID}=require('./project-model.cjs');
const {buildAudioPlan,buildBoundaryPlan,buildPublishPlan,previewKey}=require('./preview-plan.cjs');
const {runBackend,throwIfAborted}=require('./backend-runner.cjs');
const {hashFile}=require('./asset-integrity.cjs');
const {wavSamples}=require('./narration-service.cjs');
const {ordinaryDirectory}=require('./workspace-settings.cjs');
const {withTiming,timed}=require('./performance-timing.cjs');

const HASH=/^[a-f0-9]{64}$/;
const fail=(message,code='INVALID_PREVIEW')=>Object.assign(new Error(message),{code});
const identity=r=>({draftEpoch:r.draftEpoch,requestId:r.requestId,previewRevision:r.previewRevision});
function createPreviewService({userDataDir,runtime,runner=runBackend,mediaUrl,revokeUrl,getEpoch,isBusy=()=>false,resolveSnapshot,send,labelCacheDir}) {
  const root=path.resolve(userDataDir,'preview-cache'),active=new Map();
  const labelCache=path.resolve(labelCacheDir||path.join(userDataDir,'label-cache'));
  let closed=false;
  async function ensureRoot(){await fs.mkdir(root,{recursive:true});await ordinaryDirectory(fs,root);}
  async function removeOwned(dir){
    if(path.dirname(path.resolve(dir))!==root)throw fail('预览临时目录越界。','UNSAFE_FILE');
    try{await ordinaryDirectory(fs,dir);await fs.rm(dir,{recursive:true,force:true});}catch(error){if(error.code!=='ENOENT')throw error;}
  }
  function check(item,snapshot){
    throwIfAborted(item.controller.signal);
    if(closed||active.get(item.owner)!==item||getEpoch()!==item.request.draftEpoch||isBusy()||snapshot&&!snapshot.isCurrent())throw fail('当前内容已改变，已忽略旧预览。','STALE_PREVIEW');
  }
  function progress(item,phase,message){
    if(active.get(item.owner)!==item||item.controller.signal.aborted||getEpoch()!==item.request.draftEpoch)return;
    try{send(item.owner,{...identity(item.request),phase,message});}catch{}
  }
  function revoke(item){for(const url of item?.urls||[])revokeUrl?.(url);if(item)item.urls=[];}
  async function stop(item){if(!item)return;revoke(item);item.controller.abort();await item.promise?.catch(()=>{});}
  async function readCache(key,kind,plan){
    const folder=path.join(root,key);
    try{
      await ordinaryDirectory(fs,folder);
      const manifestPath=path.join(folder,'manifest.json');
      const stat=await fs.lstat(manifestPath);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>1024*1024)throw fail('预览缓存记录无效。');
      const manifest=JSON.parse(await fs.readFile(manifestPath,'utf8'));
      if(manifest.version!==1||manifest.cacheKey!==key||manifest.kind!==kind)throw fail('预览缓存版本无效。');
      for(const[name,hash]of Object.entries(manifest.files||{})){
        if(!['audio.wav','final.mp4','report.json','mix.wav'].includes(name)||!HASH.test(hash))throw fail('预览缓存引用无效。');
        const file=path.join(folder,name),item=await fs.lstat(file);if(!item.isFile()||item.isSymbolicLink()||!item.size||await hashFile(file)!==hash)throw fail('预览缓存已改变。');
      }
      if(!manifest.files?.[kind==='audio'?'audio.wav':'final.mp4']||!manifest.files?.['report.json']||!manifest.files?.['mix.wav'])throw fail('预览缓存不完整。');
      const report=JSON.parse(await fs.readFile(path.join(folder,'report.json'),'utf8'));
      if(JSON.stringify(report)!==JSON.stringify(manifest.report))throw fail('预览缓存报告不一致。');
      validateReport(report,kind,plan);
      if(manifest.files['mix.wav']!==report.mix_sha256||await wavSamples(path.join(folder,'mix.wav'))!==plan.totalSamples)throw fail('预览完整混音事实不一致。');
      if(kind==='audio'&&await wavSamples(path.join(folder,'audio.wav'))!==plan.window.endSample-plan.window.startSample)throw fail('预览缓存音频样本不一致。');
      return {folder,manifest};
    }catch(error){if(['EACCES','EPERM'].includes(error.code))throw error;return null;}
  }
  function validateReport(report,kind,plan){
    const w=plan.window,sampleCount=w.endSample-w.startSample;
    const music=plan.mode!=='voice'&&plan.settings.music;
    if(report?.version!==2||report.sample_rate!==48000||report.total_samples!==plan.totalSamples||report.mix_version!==1||!HASH.test(report.mix_sha256)||report.voice_volume!==plan.settings.voiceVolume||report.bgm_volume!==(music?plan.settings.volume:0)||report.bgm_speed!==(music?plan.settings.musicSpeed:null)||report.bgm_fade_out_seconds!==(music?Math.min(plan.settings.musicFadeOut,plan.totalSamples/48000):null))throw fail('后台混音报告与试听计划不一致。','INVALID_PREVIEW_REPORT');
    if(kind==='audio'){
      if(report.sample_count!==sampleCount||report.global_start_sample!==w.startSample||report.duration_basis!==plan.durationBasis||!Number.isFinite(report.peak)||report.peak<0||report.peak>1)throw fail('后台试听样本报告无效。','INVALID_PREVIEW_REPORT');
    }else{
      const localBoundary=kind==='publish'?null:plan.transitions.find(row=>row.leftStageId===plan.leftStageId).boundaryFrame-w.startFrame;
      if(report.width!==plan.width||report.height!==plan.height||report.fps!==plan.fps||report.global_start_frame!==w.startFrame||report.global_start_sample!==w.startSample||report.window_frame_count!==w.endFrame-w.startFrame||report.video_frame_count!==w.endFrame-w.startFrame||report.local_boundary_frame!==localBoundary)throw fail('后台音画预览报告与计划不一致。','INVALID_PREVIEW_REPORT');
    }
  }
  async function prune(){
    const protectedKeys=new Set([...active.values()].map(item=>item.cacheKey).filter(Boolean)),entries=[];
    for(const name of await fs.readdir(root)){
      if(!HASH.test(name)||protectedKeys.has(name))continue;
      const dir=path.join(root,name);
      try{await ordinaryDirectory(fs,dir);const stat=await fs.stat(path.join(dir,'manifest.json'));let bytes=0;for(const file of await fs.readdir(dir)){const row=await fs.lstat(path.join(dir,file));if(row.isSymbolicLink()||!row.isFile())throw fail('预览缓存包含异常文件。');bytes+=row.size;}entries.push({dir,mtime:stat.mtimeMs,bytes});}catch{}
    }
    entries.sort((a,b)=>b.mtime-a.mtime);
    let bytes=0,count=protectedKeys.size;
    for(const entry of entries){bytes+=entry.bytes;count++;if(count>32||bytes>512*1024*1024||Date.now()-entry.mtime>7*86400000)await removeOwned(entry.dir);}
  }
  async function work(item,kind){
    let snapshot,temp;
    try{
      await item.previous;check(item);progress(item,'preparing','正在核对当前试听内容…');
      snapshot=await timed('preview.snapshot',{phase:'initial'},()=>resolveSnapshot(item.request,item.owner,{signal:item.controller.signal,onProgress:event=>progress(item,'preparing',event.message||'正在准备示例声音…')}));check(item,snapshot);
      if(snapshot.owner!==item.owner||snapshot.draftEpoch!==item.request.draftEpoch||snapshot.previewRevision!==item.request.previewRevision||!HASH.test(snapshot.snapshotKey)||typeof snapshot.isCurrent!=='function')throw fail('试听快照身份无效。');
      let trackSamples;
      if(kind==='audio'&&item.request.mode==='music'&&!Object.keys(snapshot.narrations||{}).length){
        if(!snapshot.settings.music||!snapshot.assets.musicPath)throw fail('请先选择并启用背景音乐。','MUSIC_NOT_READY');
        const info=JSON.parse(await runner({command:runtime.tool('ffprobe'),args:['-v','error','-select_streams','a:0','-show_entries','stream=duration:format=duration','-of','json',snapshot.assets.musicPath]},{signal:item.controller.signal,timeoutMs:30000}));
        check(item,snapshot);
        const duration=Number(info.streams?.[0]?.duration ?? info.format?.duration);
        if(!info.streams?.length||!Number.isFinite(duration)||duration<=0)throw fail('背景音乐时长无效。','MUSIC_NOT_READY');
        trackSamples=Math.max(1,Math.floor(Math.min(10,duration/snapshot.settings.musicSpeed)*48000));
      }
      const plan=kind==='audio'?buildAudioPlan(snapshot,item.request,{trackSamples}):kind==='publish'?buildPublishPlan(snapshot,item.request):buildBoundaryPlan(snapshot,item.request);
      const key=previewKey(snapshot,plan,kind);item.cacheKey=key;check(item,snapshot);
      await ensureRoot();let hit=await timed('preview.cache.lookup',{},()=>readCache(key,kind,plan)),cacheHit=Boolean(hit);
      if(!hit){
        temp=path.join(root,'.prepare-'+randomUUID());await fs.mkdir(temp);await ordinaryDirectory(fs,temp);
        const planPath=path.join(temp,'plan.json'),output=path.join(temp,'output');await fs.writeFile(planPath,JSON.stringify(plan),{flag:'wx'});
        check(item,snapshot);progress(item,kind==='audio'?'mixing':'rendering',kind==='audio'?'正在制作试听音频…':kind==='publish'?'正在准备音画预览…':'正在制作真实边界预览…');
        const report=JSON.parse(await runner(runtime.backend('stage-media',[kind==='audio'?'--audio-plan':kind==='publish'?'--publish-plan':'--boundary-plan',planPath,'--output',output,'--label-cache',labelCache]),{signal:item.controller.signal,onProgress:value=>progress(item,kind==='audio'?'mixing':'rendering',String(value)),timeoutMs:kind==='publish'?600000:180000}));
        check(item,snapshot);validateReport(report,kind,plan);await ordinaryDirectory(fs,output);
        const files={};for(const name of [kind==='audio'?'audio.wav':'final.mp4','report.json','mix.wav']){const file=path.join(output,name),stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||!stat.size)throw fail('后台未生成有效试听文件。');files[name]=await hashFile(file);}
        if(files['mix.wav']!==report.mix_sha256||await wavSamples(path.join(output,'mix.wav'))!==plan.totalSamples)throw fail('试听完整混音文件与后台报告不一致。');
        if(kind==='audio'&&await wavSamples(path.join(output,'audio.wav'))!==plan.window.endSample-plan.window.startSample)throw fail('试听音频实际样本数不一致。');
        await fs.writeFile(path.join(output,'manifest.json'),JSON.stringify({version:1,kind,cacheKey:key,created:new Date().toISOString(),files,report}),{flag:'wx'});
        check(item,snapshot);const existing=await readCache(key,kind,plan);
        if(existing){hit=existing;cacheHit=true;}else{
          // An interrupted or corrupt cache is never a hit. Retire only the
          // service's exact, checked cache directory before replacing it.
          const target=path.join(root,key);
          try{await fs.lstat(target);await removeOwned(target);}catch(error){if(error.code!=='ENOENT')throw error;}
          try{await fs.rename(output,path.join(root,key));}catch(error){if(!['EEXIST','ENOTEMPTY','EPERM'].includes(error.code))throw error;hit=await readCache(key,kind,plan);if(!hit)throw error;}
          hit ||= await readCache(key,kind,plan);if(!hit)throw fail('试听缓存提交校验失败。');
        }
      }
      check(item,snapshot);
      // Re-resolve the current contents before exposing a playable URL. This
      // catches same-revision file/config changes as well as renderer revisions.
      const latest=await timed('preview.snapshot',{phase:'recheck'},()=>resolveSnapshot(item.request,item.owner,{signal:item.controller.signal,readOnly:true}));
      try{check(item,snapshot);if(latest.snapshotKey!==snapshot.snapshotKey||!latest.isCurrent())throw fail('试听内容已改变。','STALE_PREVIEW');}finally{latest.release?.();}
      check(item,snapshot);
      const name=kind==='audio'?'audio.wav':'final.mp4',url=mediaUrl(path.join(hit.folder,name));item.urls.push(url);
      const transition=kind==='boundary'?plan.transitions.find(row=>row.leftStageId===plan.leftStageId):undefined;
      const response={...identity(item.request),cacheKey:key,cacheHit,scope:kind==='boundary'?'boundary':item.request.scope||'full',mode:plan.mode,durationBasis:plan.durationBasis||'project',[kind==='audio'?'audioUrl':'videoUrl']:url,sampleRate:48000,sampleCount:plan.window.endSample-plan.window.startSample,globalStartSample:plan.window.startSample,globalStartFrame:plan.window.startFrame||0,effective:{voiceVolume:plan.settings.voiceVolume,volume:plan.settings.volume,musicSpeed:plan.settings.musicSpeed,musicFadeOut:plan.settings.musicFadeOut,...(transition?{transition}:{})},...(kind!=='audio'?{fps:plan.fps,width:plan.width,height:plan.height,frameCount:plan.window.endFrame-plan.window.startFrame,localBoundaryFrame:transition?transition.boundaryFrame-plan.window.startFrame:null}:{})};
      if(snapshot.basis==='sample')Object.assign(response,{basis:'sample',sampleText:snapshot.sampleText});
      if(kind==='publish')response.timeline={sampleRate:48000,totalSamples:plan.totalSamples,stages:plan.stages.map(({id,startSample,endSample,speed})=>({id,startSample,endSample,speed}))};
      progress(item,'ready','试听已准备。');await fs.utimes(path.join(hit.folder,'manifest.json'),new Date(),new Date()).catch(()=>{});await prune();return response;
    }catch(error){throw Object.assign(error,identity(item.request));}
    finally{snapshot?.release?.();if(temp)await removeOwned(temp).catch(()=>{});}
  }
  function begin(request,owner,kind){
    if(closed)return Promise.reject(fail('试听服务已关闭。','PREVIEW_CLOSED'));
    if(!request||!Number.isSafeInteger(request.draftEpoch)||request.draftEpoch<0||request.draftEpoch!==getEpoch()||!UUID.test(request.requestId)||!Number.isSafeInteger(request.previewRevision)||request.previewRevision<1)return Promise.reject(fail('试听请求身份无效。'));
    if(isBusy())return Promise.reject(fail('正式任务运行时暂不可试听。','TASK_BUSY'));
    if(request.basis!==undefined&&!['sample','project'].includes(request.basis)||kind!=='audio'&&request.basis==='sample')return Promise.reject(fail('试听内容类型无效。'));
    const previous=active.get(owner),item={owner,request:{...request},controller:new AbortController(),urls:[],cacheKey:null};
    active.set(owner,item);item.previous=stop(previous);
    const details={kind,basis:request.basis||'project',mode:request.mode||'mix'};
    item.promise=withTiming(userDataDir,'preview.prepare',details,async()=>{
      const result=await work(item,kind);Object.assign(details,{cacheHit:result.cacheHit,key:result.cacheKey.slice(0,16),sampleCount:result.sampleCount,frameCount:result.frameCount});return result;
    });return item.promise;
  }
  async function cancel(request,owner){const item=active.get(owner);if(item&&(!request?.requestId||request.requestId===item.request.requestId)){active.delete(owner);await stop(item);}return {ok:true};}
  async function retire(owner){const items=owner===undefined?[...active.values()]:[active.get(owner)].filter(Boolean);for(const item of items)if(active.get(item.owner)===item)active.delete(item.owner);await Promise.all(items.map(stop));}
  async function close(){closed=true;await retire();}
  return {prepareAudio:(request,owner)=>begin(request,owner,'audio'),prepareBoundary:(request,owner)=>begin(request,owner,'boundary'),preparePublish:(request,owner)=>begin(request&&{...request,previewKind:'publish'},owner,'publish'),cancel,retire,close};
}
module.exports={createPreviewService};
