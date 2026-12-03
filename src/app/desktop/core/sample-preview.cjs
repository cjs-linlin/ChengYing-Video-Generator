'use strict';
const {narrationKey,requestKey}=require('./project-model.cjs');
const {productionSettings}=require('./output-spec.cjs');
const {throwIfAborted}=require('./backend-runner.cjs');

const SAMPLE_TEXT='这是我的声音。';
const SAMPLE_STAGE_ID='16586ec0-3d19-4fd0-ae70-a1c3a3eb8043';
const fail=(message,code='INVALID_PREVIEW')=>Object.assign(new Error(message),{code});

// This synthetic stage is an in-memory mixer input only. It never enters the
// editing session, task repository, track state, or archived production project.
function createSamplePreview({narration,getEpoch}) {
  return async function snapshot(request,owner,{signal,readOnly=false,onProgress}={}) {
    if(request.basis!=='sample'||!['voice','music','mix'].includes(request.mode)||request.scope!=='full'||request.leftStageId!==undefined)throw fail('示例试听范围无效。');
    const epoch=getEpoch();
    const isCurrent=()=>getEpoch()===epoch&&!signal?.aborted;
    const check=()=>{throwIfAborted(signal);if(!isCurrent()||request.draftEpoch!==epoch)throw fail('当前任务已切换，请重新试听。','STALE_PREVIEW');};
    check();
    const settings=productionSettings(Object.fromEntries(['voice','rate','tts','voiceVolume','music','volume','musicSpeed','musicFadeOut'].filter(k=>request[k]!==undefined).map(k=>[k,request[k]])));
    const project={version:2,showTags:false,tagPosition:'left',stages:[{id:SAMPLE_STAGE_ID,label:'',text:SAMPLE_TEXT,source:null,transition:{mode:'none',durationSeconds:.5}}]};
    let artifact,release=()=>{};
    try{
      if(request.mode!=='music') {
        const input={text:SAMPLE_TEXT,voice:settings.voice,rate:settings.rate,tts:settings.tts},key=narrationKey(input);
        release=narration.hold([key]);
        artifact=readOnly?await narration.resolve(key):await narration.prepare(input,{signal,onProgress});
        if(!artifact)throw fail('示例声音已失效，请重新试听。','NARRATION_NOT_READY');
      }
      check();
      return {owner,draftEpoch:epoch,previewRevision:request.previewRevision,basis:'sample',sampleText:SAMPLE_TEXT,project,settings,
        sources:{},narrations:artifact?{[SAMPLE_STAGE_ID]:artifact}:{},timeline:null,
        assets:{musicPath:null,subtitleMaskPath:null},assetHashes:{music:null,subtitleMask:null},isCurrent,release,
        snapshotKey:requestKey({basis:'sample',settings,key:artifact?.key,hashes:artifact?.hashes,sampleCount:artifact?.sampleCount})};
    }catch(error){release();throw error;}
  };
}
module.exports={createSamplePreview,SAMPLE_TEXT,SAMPLE_STAGE_ID};
