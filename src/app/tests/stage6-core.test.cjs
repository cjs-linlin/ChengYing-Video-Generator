'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {normalizeProject,upgradeProject,splitStage,narrationKey,TRANSITION_MODES}=require('../desktop/core/project-model.cjs');
const {buildTimeline}=require('../desktop/core/timeline-plan.cjs');
const {outputSpec,productionSettings,ASPECTS,RESOLUTIONS,FRAME_RATES}=require('../desktop/core/output-spec.cjs');
const {buildAudioPlan,buildBoundaryPlan,previewKey}=require('../desktop/core/preview-plan.cjs');
const stage=(mode='fade',durationSeconds=.5)=>({id:randomUUID(),label:'标签',text:'口播。',source:{token:randomUUID(),inSeconds:0,outSeconds:1},transition:{mode,durationSeconds}});
const project=(stages,version=2)=>({version,showTags:true,tagPosition:'left',stages});
const artifacts=(stages,counts)=>Object.fromEntries(stages.map((row,i)=>[row.id,{key:String(i%10).repeat(64),sampleRate:48000,sampleCount:counts?.[i]||48000,hashes:{pcm:'f'.repeat(64)},rawPath:'/raw',pcmPath:'/pcm',eventsPath:'/events',manifestPath:'/manifest'}]));

test('新工程严格转场、末段none、显式升级旧工程不改旧对象',()=>{
  const a=stage(),b=stage('zoomin'),p=project([a,b]);
  assert.deepEqual(normalizeProject(p).stages[1].transition,{mode:'none',durationSeconds:.5});
  for(const transition of [{mode:'bad',durationSeconds:.5},{mode:'fade',durationSeconds:NaN},{mode:'fade',durationSeconds:.09},{mode:'fade',durationSeconds:2.01},{mode:'fade',durationSeconds:.5,extra:1},[],null])assert.throws(()=>normalizeProject(project([{...a,transition},b])),/转场/);
  for(const mode of TRANSITION_MODES)assert.equal(normalizeProject(project([stage(mode),b])).stages[0].transition.mode,mode);
  const old=project([{...a,transition:{unknown:'preserved'}},b],1),bytes=JSON.stringify(old);
  assert.deepEqual(normalizeProject(old),old);assert.equal(upgradeProject(old).version,2);assert.equal(upgradeProject(old).stages[0].transition.mode,'none');assert.equal(JSON.stringify(old),bytes);
  const split=splitStage(p,{stageId:a.id,playbackSample:24000,artifact:{sampleRate:48000,sampleCount:48000,splitPoints:[{charIndex:1,sample:24000}]}});
  assert.equal(split.stages[0].transition.mode,'none');assert.equal(split.stages[1].transition.mode,'fade');
});
test('30/60累计时钟、奇偶窗和短段预算精确覆盖全局帧',()=>{
  for(const fps of FRAME_RATES)for(const counts of [[34225,43153,49777,1601,48001,60107],[800,1600,2400,3200,48000],[48000,48000,48000,48000]]){
    const rows=counts.map((_,i)=>stage(TRANSITION_MODES[1+i%5],i%2?.5:.1)),p=project(rows),result=buildTimeline({project:p,narrations:artifacts(rows,counts),fps});
    assert.equal(result.totalFrames,Math.ceil(counts.reduce((a,b)=>a+b,0)*fps/48000));
    let covered=0;
    result.stages.forEach((s,i)=>{const before=result.transitions[i-1]?.postFrames||0,after=result.transitions[i]?.preFrames||0;assert.ok(before+after<=s.endFrame-s.startFrame);covered+=s.endFrame-s.startFrame-before-after;});
    for(const t of result.transitions){covered+=t.effectiveFrames;assert.equal(t.endFrame-t.startFrame,t.effectiveFrames);assert.equal(t.startFrame,t.boundaryFrame-t.preFrames);if(t.effectiveFrames)assert.ok(t.effectiveFrames<=Math.floor(Math.min(...result.stages.filter(s=>[t.leftStageId,t.rightStageId].includes(s.id)).map(s=>s.endFrame-s.startFrame))/2));}
    assert.equal(covered,result.totalFrames);
  }
  const rows=[stage(),stage()],n=artifacts(rows,[1,48000]);assert.throws(()=>buildTimeline({project:project(rows),narrations:n}),/零帧/);
  assert.throws(()=>buildTimeline({project:project(rows,1),narrations:artifacts(rows),fps:60}),/帧率/);
  assert.equal(buildTimeline({project:project(rows,1),narrations:artifacts(rows)}).version,1);
});
test('全部30输出规格和严格生产设置，预览只用派生360表',()=>{
  let count=0;for(const videoAspect of ASPECTS)for(const outputResolution of RESOLUTIONS)for(const outputFps of FRAME_RATES){const s=outputSpec({videoAspect,outputResolution,outputFps}),p=outputSpec({videoAspect,outputResolution,outputFps},{preview:true});assert.equal(Math.min(s.width,s.height),Number(outputResolution.slice(0,-1)));assert.equal(Math.min(p.width,p.height),360);assert.ok([s.width,s.height,p.width,p.height].every(v=>Number.isSafeInteger(v)&&v%2===0));count++;}assert.equal(count,30);
  for(const settings of [{voiceVolume:5.01},{voiceVolume:'1'},{volume:5.01},{outputFps:'60'},{outputResolution:'720p'},{musicSpeed:16.1}])assert.throws(()=>productionSettings(settings));
  assert.equal(productionSettings({musicSpeed:1.5}).musicSpeed,1.5);
});
test('音频计划不需要原片，窗口保留全局相位，键排除fps和转场且语音key不受后期影响',()=>{
  const rows=[stage(),stage()],p=project(rows),n=artifacts(rows,[48001,96001]),settings=productionSettings({voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'}}),snapshot={project:p,narrations:n,settings,assets:{musicPath:null},assetHashes:{music:null}};
  rows.forEach(row=>row.source=null);
  const full=buildAudioPlan(snapshot,{mode:'mix',scope:'full'}),part=buildAudioPlan(snapshot,{mode:'voice',scope:'stage',stageId:rows[1].id});
  assert.equal(full.totalSamples,144002);assert.equal(part.window.startSample,48001);assert.equal(part.stages.length,2);
  const original=previewKey(snapshot,full,'audio');snapshot.settings.outputFps=60;snapshot.settings.outputResolution='2160p';rows[0].transition.mode='slideleft';assert.equal(previewKey(snapshot,buildAudioPlan(snapshot,{mode:'mix'}),'audio'),original);
  const req={...settings,text:'你好。'};assert.equal(narrationKey(req),narrationKey({...req,voiceVolume:.1,outputFps:60,outputResolution:'2160p',transition:{mode:'fade',durationSeconds:1}}));
  snapshot.narrations={};assert.throws(()=>buildAudioPlan(snapshot,{mode:'mix'}),e=>e.code==='NARRATION_NOT_READY'&&e.stageId===rows[0].id);
  snapshot.settings.music=true;snapshot.assets.musicPath='/music';const track=buildAudioPlan(snapshot,{mode:'music'},{trackSamples:480000});assert.equal(track.durationBasis,'track-preview');assert.equal(track.stages.length,0);
});
test('边界预览固定360尺寸，使用实际全局帧窗和音频相位',()=>{
  const rows=[stage(),stage(),stage(),stage()],p=project(rows),n=artifacts(rows),settings=productionSettings({videoAspect:'16:9',outputFps:60,outputResolution:'2160p'}),timeline=buildTimeline({project:p,narrations:n,fps:60});
  const snapshot={project:p,narrations:n,settings,timeline,sources:Object.fromEntries(rows.map(s=>[s.source.token,{file:'/source',sha256:'a'.repeat(64)}])),assets:{musicPath:null}};
  const plan=buildBoundaryPlan(snapshot,{leftStageId:rows[1].id}),t=timeline.transitions[1];assert.equal(plan.width,640);assert.equal(plan.height,360);assert.equal(plan.window.startFrame,t.startFrame-60);assert.equal(plan.window.startSample,plan.window.startFrame*800);assert.equal(plan.totalSamples,192000);assert.equal(plan.stages.length,4);
});
