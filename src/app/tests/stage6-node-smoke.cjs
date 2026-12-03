'use strict';
// Offline Node -> real Python/FFmpeg integration. Never uses a user profile.
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {makeMediaFixture}=require('./helpers/media-fixture.cjs');
const {runBackend}=require('../desktop/core/backend-runner.cjs');
const {createNarrationService}=require('../desktop/core/narration-service.cjs');
const {createStageSession}=require('../desktop/stage-session.cjs');
const {createPreviewService}=require('../desktop/core/preview-service.cjs');
const {createTaskService}=require('../desktop/core/task-service.cjs');
const {createTaskRepository}=require('../desktop/core/task-repository.cjs');
const {createWorkspaceSettings}=require('../desktop/core/workspace-settings.cjs');
const {requestKey}=require('../desktop/core/project-model.cjs');
const {hashFile}=require('../desktop/core/asset-integrity.cjs');
function pcm(buffer){let p=12;while(p+8<=buffer.length){const n=buffer.readUInt32LE(p+4);if(buffer.toString('ascii',p,p+4)==='data')return buffer.subarray(p+8,p+8+n);p+=8+n+n%2;}throw Error('missing PCM');}
async function main(){
  const root=path.resolve(__dirname,'.cache','stage6-node-smoke',randomUUID()),media=await makeMediaFixture(root),owner=42,userDataDir=path.join(root,'profile'),calls=[],events=[];
  const runtime={...media.runtime,backend(kind,args){const spec=media.runtime.backend(kind,args);if(kind!=='narration')return spec;return {...spec,args:[path.join(__dirname,'fixtures','stage_narration_backend.py'),'--fixture',media.voice,'--root',root,...args]};}};
  const runner=async(spec,options={})=>{calls.push({command:path.basename(spec.command),script:path.basename(spec.args?.[0]||''),action:spec.args?.find(a=>a.startsWith('--'))});return runBackend(spec,{...options,timeoutMs:options.timeoutMs||180000});};
  const narration=createNarrationService({userDataDir,runtime,runner}),session=createStageSession({runtime,runner,narration,getEpoch:()=>0,mediaUrl:p=>p,send:()=>{}}),settings=createWorkspaceSettings({userDataDir,defaultArchiveRoot:path.join(root,'archive')}),repository=createTaskRepository({settings,userDataDir});
  let preview,result;
  try{
    const source=await session.authorize(media.source,owner),stages=Array.from({length:4},(_,i)=>({id:randomUUID(),label:'阶段'+i,text:'第'+i+'段离线受控口播，尾音完整。',source:{token:source.token,inSeconds:.1,outSeconds:1.4},transition:{mode:['fade','slideleft','zoomin','none'][i],durationSeconds:.5}}));
    const project={version:2,showTags:true,tagPosition:'left',stages},production={voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'},voiceVolume:.5,music:true,volume:.15,musicSpeed:1.5,musicFadeOut:1.5,videoAspect:'1:1',outputResolution:'1080p',outputFps:60,subtitle:true,subtitleMask:false,subtitleFont:'Microsoft YaHei',subtitleSize:14,subtitleColor:'white',subtitlePosition:'bottom',coverTitle:'',platforms:[],coverSource:{version:2,kind:'original',stage_id:stages[0].id,source_id:source.token,original_seconds:.2,final_seconds:0,image_ref:null,snapshot:{}}};
    const request={draftEpoch:0,previewRevision:1,project,...production};session.sync(request,owner);
    for(const stage of stages)await session.prepare({...request,text:stage.text,stageId:stage.id,speechRevision:1,requestId:randomUUID()},owner);
    const beforeTts=calls.filter(c=>c.script==='stage_narration_backend.py').length,musicHash=await hashFile(media.music);
    const resolveSnapshot=async(req,who)=>{const s=await session.previewSnapshot(req,who);return {...s,assets:{musicPath:media.music,subtitleMaskPath:null},assetHashes:{music:musicHash,subtitleMask:null},snapshotKey:requestKey({stage:s.snapshotKey,music:musicHash})};};
    preview=createPreviewService({userDataDir,runtime,runner,mediaUrl:p=>p,revokeUrl:()=>{},getEpoch:()=>0,isBusy:()=>false,resolveSnapshot,send:(who,event)=>events.push(event)});
    const full=await preview.prepareAudio({...request,requestId:randomUUID(),mode:'mix',scope:'full'},owner),repeated=await preview.prepareAudio({...request,requestId:randomUUID(),mode:'mix',scope:'full'},owner);assert.equal(repeated.cacheHit,true);
    const boundary=await preview.prepareBoundary({...request,requestId:randomUUID(),leftStageId:stages[1].id},owner);assert.equal(boundary.width,360);assert.equal(boundary.height,360);
    const service=createTaskService({userDataDir,settings,repository,runtime,runner,narration});
    result=await service.runTask({project,sources:session.resolveSources(project,owner),narration:await session.resolveNarrations(project,production,owner),settings:production,sourceMusic:media.music,assets:{}});
    const entry=await repository.locate(result.id);assert.equal(entry.kind,'current');assert.equal(entry.schemaVersion,3);assert.equal(entry.data.project.version,2);assert.equal(entry.data.timeline.version,2);assert.equal(result.report.fps,60);assert.equal(result.report.width,1080);assert.equal(result.report.height,1080);
    assert.deepEqual(pcm(await fs.readFile(full.audioUrl)),pcm(await fs.readFile(await repository.safeFile(entry,'成片/mix.wav'))));assert.equal(calls.filter(c=>c.script==='stage_narration_backend.py').length,beforeTts);
    const evidence={passed:true,root,taskId:result.id,folder:result.folder,ttsCalls:beforeTts,audio:full,boundary,report:result.report,calls,events};await fs.writeFile(path.join(root,'verification.json'),JSON.stringify(evidence,null,2));console.log(JSON.stringify({passed:true,root,taskId:result.id,ttsCalls:beforeTts,frames:result.report.video_frame_count,samples:result.report.total_samples,tail:result.report.tail_error_seconds}));
  }catch(error){await fs.writeFile(path.join(root,'failure.json'),JSON.stringify({root,error:error.stack,calls,events},null,2));throw error;}
  finally{await preview?.close();await narration.close();await session.retire();}
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={main};
