'use strict';

const {projectError,normalizeText,requestKey} = require('./project-model.cjs');
const {productionSettings,outputSpec} = require('./output-spec.cjs');
const RATE=48000;
const audioSettings=s=>Object.fromEntries(['voiceVolume','music','volume','musicSpeed','musicFadeOut'].map(key=>[key,s[key]]));
function audioFacts(snapshot) {
  let totalSamples=0;
  const stages=snapshot.project.stages.map(stage=>{
    const a=snapshot.narrations[stage.id];
    if (!a || a.sampleRate!==RATE || !Number.isSafeInteger(a.sampleCount) || a.sampleCount<1) throw projectError('本段配音尚未准备或已失效。',stage.id,'NARRATION_NOT_READY');
    const startSample=totalSamples,endSample=startSample+a.sampleCount;
    if (!Number.isSafeInteger(endSample)) throw projectError('试听时间线超出安全长度。',stage.id);
    totalSamples=endSample;
    const narration={key:a.key,sampleCount:a.sampleCount};
    for(const role of ['raw','pcm','events','manifest']) narration[role+'Path']=a[role+'Path'];
    return {id:stage.id,text:normalizeText(stage.text),startSample,endSample,narration};
  });
  return {stages,totalSamples};
}
function buildAudioPlan(snapshot,request,{trackSamples}={}) {
  const settings=productionSettings(snapshot.settings),mode=request.mode,scope=request.scope||'full';
  if (!['voice','music','mix'].includes(mode)||!['full','stage'].includes(scope)) throw projectError('试听声轨或范围无效。');
  if(mode==='music'&&(!settings.music||!snapshot.assets.musicPath)) throw projectError('请先选择并启用背景音乐。',null,'MUSIC_NOT_READY');
  if(settings.music&&mode==='mix'&&!snapshot.assets.musicPath) throw projectError('背景音乐已失效，请重新选择。',null,'MUSIC_NOT_READY');
  let facts,durationBasis='project';
  try {facts=audioFacts(snapshot);} catch(error) {
    if(mode!=='music'||error.code!=='NARRATION_NOT_READY') throw error;
    if(scope==='stage') throw error;
    if(!Number.isSafeInteger(trackSamples)||trackSamples<1||trackSamples>RATE*10) throw projectError('背景音乐预览时长无效。',null,'MUSIC_NOT_READY');
    facts={stages:[],totalSamples:trackSamples};durationBasis='track-preview';
  }
  let window={startSample:0,endSample:facts.totalSamples};
  if(scope==='stage') {
    const stage=facts.stages.find(row=>row.id===request.stageId);
    if(!stage) throw projectError('试听阶段不存在。',request.stageId);
    window={startSample:stage.startSample,endSample:stage.endSample};
  }
  return {version:2,purpose:'preview',sampleRate:RATE,mode,durationBasis,...facts,window,settings:audioSettings(settings),assets:{musicPath:mode==='voice'?null:snapshot.assets.musicPath}};
}
function buildBoundaryPlan(snapshot,request) {
  return buildVideoPlan(snapshot,request,false);
}
function buildPublishPlan(snapshot,request) {
  return buildVideoPlan(snapshot,request,true);
}
function buildVideoPlan(snapshot,request,full) {
  const {timeline,project}=snapshot,settings=productionSettings(snapshot.settings);
  if(timeline?.version!==2||!Array.isArray(timeline.transitions)) throw projectError('边界时间线尚未准备。');
  const transition=timeline.transitions.find(row=>row.leftStageId===request.leftStageId);
  if(!full&&!transition) throw projectError('所选边界不存在。',request.leftStageId);
  const fps=timeline.fps,startFrame=full?0:Math.max(0,transition.startFrame-fps),endFrame=full?timeline.totalFrames:Math.min(timeline.totalFrames,transition.endFrame+fps);
  const window={startFrame,endFrame,startSample:startFrame*RATE/fps,endSample:Math.min(timeline.totalSamples,endFrame*RATE/fps)};
  const facts=audioFacts(snapshot);
  const stages=project.stages.map((stage,index)=>{
    const source=snapshot.sources[stage.source?.token];
    if(!source?.file) throw projectError('本段视频已失效。',stage.id,'ASSET_UNAVAILABLE');
    return {...timeline.stages[index],label:stage.label,text:normalizeText(stage.text),source:{path:source.file,inSeconds:stage.source.inSeconds,outSeconds:stage.source.outSeconds},narration:facts.stages[index].narration};
  });
  return {version:2,purpose:'preview',sampleRate:RATE,...outputSpec(settings,{preview:true}),totalSamples:timeline.totalSamples,totalFrames:timeline.totalFrames,transitions:timeline.transitions,showTags:project.showTags,tagPosition:project.tagPosition,settings,assets:snapshot.assets,stages,window,...(full?{previewKind:'publish'}:{leftStageId:transition.leftStageId}),mode:'mix'};
}
function previewKey(snapshot,plan,kind) {
  const audio={mixVersion:1,mode:plan.mode,durationBasis:plan.durationBasis||'project',totalSamples:plan.totalSamples,window:plan.window,settings:audioSettings(plan.settings),music:plan.mode==='voice'?null:snapshot.assetHashes.music,
    stages:plan.stages.map(row=>({id:row.id,key:row.narration.key,sampleCount:row.narration.sampleCount,pcm:snapshot.narrations[row.id]?.hashes?.pcm}))};
  if(kind==='audio')return requestKey({version:1,kind,...audio});
  return requestKey({version:1,renderVersion:2,kind,...audio,project:snapshot.project,settings:plan.settings,fps:plan.fps,width:plan.width,height:plan.height,transitions:plan.transitions,sourceHashes:Object.values(snapshot.sources).map(row=>({token:row.token,sha256:row.sha256})),subtitleMask:snapshot.assetHashes.subtitleMask});
}
module.exports={audioFacts,buildAudioPlan,buildBoundaryPlan,buildPublishPlan,previewKey};
