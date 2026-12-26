'use strict';
// Isolated, serial A1 service-chain baseline. No production profile or UI access.
// Examples: node tests/a1-performance-baseline.cjs --provider=fixture --durations=15
//           node tests/a1-performance-baseline.cjs --provider=edge --durations=15
// Edge uses free real network TTS; its actual duration is reported, never called 15s.
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {performance} = require('node:perf_hooks');
const {createRuntimeLocator} = require('../desktop/core/runtime-locator.cjs');
const {runBackend} = require('../desktop/core/backend-runner.cjs');
const {createNarrationService, wavSamples} = require('../desktop/core/narration-service.cjs');
const {createStageSession} = require('../desktop/stage-session.cjs');
const {createPreviewService} = require('../desktop/core/preview-service.cjs');
const {createSamplePreview, SAMPLE_TEXT} = require('../desktop/core/sample-preview.cjs');
const {authorizePreviewAssets} = require('../desktop/preview-assets.cjs');
const {createTaskService} = require('../desktop/core/task-service.cjs');
const {createExportService} = require('../desktop/core/export-service.cjs');
const {createTaskRepository} = require('../desktop/core/task-repository.cjs');
const {createWorkspaceSettings} = require('../desktop/core/workspace-settings.cjs');
const {hashFile} = require('../desktop/core/asset-integrity.cjs');

function options(argv) {
  const result = {provider:'fixture', durations:[15]};
  for (const arg of argv) {
    if (arg.startsWith('--provider=')) result.provider = arg.slice(11);
    else if (arg.startsWith('--durations=')) result.durations = arg.slice(12).split(',').map(Number);
    else throw Error('Unknown argument: '+arg);
  }
  if (!['fixture','edge'].includes(result.provider) || !result.durations.length || result.durations.some(n=>![15,30,60].includes(n))) throw Error('Use --provider=fixture|edge --durations=15[,30,60]');
  if (result.provider==='edge' && result.durations.length!==1) throw Error('Run real Edge natural-duration samples separately; nominal fixture duration does not control speech duration.');
  return result;
}
function describe(value) {
  if (!value || typeof value!=='object') return value;
  const keys=['cacheHit','key','basis','sampleText','scope','mode','durationBasis','sampleCount','sampleRate','frameCount','fps','width','height','effective','id','folder','videoPath','report','coverWarnings','coverCancelled','coverPath','files','directory','kind','platforms','ok','openError'];
  return Object.fromEntries(keys.filter(key=>value[key]!==undefined).map(key=>[key,value[key]]));
}
function pcm(buffer) {
  let offset=12;
  while (offset+8<=buffer.length) {const n=buffer.readUInt32LE(offset+4);if(buffer.toString('ascii',offset,offset+4)==='data') return buffer.subarray(offset+8,offset+8+n);offset+=8+n+n%2;}
  throw Error('WAV has no PCM data');
}
async function readLog(file) {
  try {return (await fs.readFile(file,'utf8')).trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));}
  catch (error) {if(error.code==='ENOENT') return [];throw error;}
}
async function runSample(baseRoot, config, nominalSeconds, timings) {
  const root=path.join(baseRoot,config.provider+'-'+nominalSeconds), userDataDir=path.join(root,'profile');
  await fs.mkdir(root,{recursive:true});
  const evidence={version:1,root,userDataDir,provider:config.provider,material:config.provider==='edge'?'real-edge-natural-speech':'controlled-diagnostic-fixture',nominalSourceSeconds:nominalSeconds,environment:{node:process.version,platform:process.platform,arch:process.arch},
    interpretation:'Serial real service-chain wall clock, not renderer click latency or first-audible-sample latency. Fixture cache misses contain no Edge network request.',rows:[],runnerCalls:[],events:[],failures:[],skipped:[]};
  const logFile=typeof timings.timingLogFile==='function'?timings.timingLogFile(userDataDir):path.join(userDataDir,'logs','performance.jsonl');
  const save=()=>fs.writeFile(path.join(root,'baseline.json'),JSON.stringify(evidence,null,2),'utf8');
  const runtimeBase=createRuntimeLocator({appRoot:path.resolve(__dirname,'..')}), voice=path.join(root,'diagnostic-voice.mp3'), sourceFile=path.join(root,'diagnostic-video.mp4'), music=path.join(root,'diagnostic-bed.wav');
  const runtime={...runtimeBase,backend(kind,args){const spec=runtimeBase.backend(kind,args);if(kind!=='narration'||config.provider==='edge')return spec;
    return {...spec,args:[path.join(__dirname,'fixtures','stage_narration_backend.py'),'--fixture',voice,'--root',root,...args]};}};
  let activeScenario=null;
  const runner=async(spec,opts={})=>{
    const call={scenario:activeScenario,command:path.basename(spec.command),script:path.basename(spec.args?.[0]||''),action:spec.args?.find(a=>a.startsWith('--'))||null,started:new Date().toISOString()},start=performance.now();
    evidence.runnerCalls.push(call);
    try {const result=await runBackend(spec,{...opts,timeoutMs:opts.timeoutMs||600000});call.ok=true;return result;}
    catch(error){call.ok=false;call.error={message:error.message,code:error.code};throw error;}
    finally {call.wallMs=performance.now()-start;}
  };
  async function measure(name,fn,check) {
    activeScenario=name;await timings.flushTimings();const before=(await readLog(logFile)).length,callStart=evidence.runnerCalls.length,start=performance.now();
    const row={name,material:evidence.material,started:new Date().toISOString()};let result;
    try {result=await timings.withTiming(userDataDir,'baseline.'+name,{},fn);row.wallMs=performance.now()-start;row.returned=describe(result);if(check)await check(result);row.ok=true;}
    catch(error){row.wallMs??=performance.now()-start;row.ok=false;row.error={message:error.message,code:error.code,stack:error.stack};evidence.failures.push({scenario:name,...row.error});}
    finally {
      await timings.flushTimings();const log=(await readLog(logFile)).slice(before),ended=log.filter(event=>event.event==='end');
      row.logRange={from:before,to:before+log.length};
      row.loggedFFmpegCalls=ended.filter(event=>String(event.operation).startsWith('ffmpeg.')).length;
      row.loggedFFprobeCalls=ended.filter(event=>String(event.operation).startsWith('ffprobe.')).length;
      row.timingOperationCounts=ended.reduce((counts,event)=>(counts[event.operation]=(counts[event.operation]||0)+1,counts),{});
      row.timingOperations=ended.reduce((summary,event)=>{const current=summary[event.operation]??={count:0,totalMs:0};current.count++;current.totalMs+=event.durationMs;return summary;},{});
      row.backendCalls=evidence.runnerCalls.slice(callStart);
      row.directFFmpegCalls=row.backendCalls.filter(call=>/^ffmpeg(?:\.exe)?$/i.test(call.command)).length;
      row.directFFprobeCalls=row.backendCalls.filter(call=>/^ffprobe(?:\.exe)?$/i.test(call.command)).length;
      row.ffmpegCalls=row.loggedFFmpegCalls+row.directFFmpegCalls;row.ffprobeCalls=row.loggedFFprobeCalls+row.directFFprobeCalls;
      evidence.rows.push(row);activeScenario=null;await save();
    }
    return row.ok?result:null;
  }
  let narration,session,preview;
  try {
    const exportDirectory=path.join(root,'exports'),settings=createWorkspaceSettings({userDataDir,defaultArchiveRoot:path.join(root,'archive')});
    await fs.mkdir(exportDirectory,{recursive:true});await settings.save({exportDirectory});evidence.defaultExportDirectory=exportDirectory;
    await measure('fixture.setup',async()=>{
      const run=args=>runner({command:runtime.tool('ffmpeg'),args:['-nostdin','-v','error',...args]});
      await run(['-f','lavfi','-i',`testsrc2=s=320x480:r=30:d=${nominalSeconds}`,'-an','-c:v','libx264','-pix_fmt','yuv420p',sourceFile]);
      await run(['-f','lavfi','-i',`sine=frequency=220:sample_rate=48000:duration=${nominalSeconds}`,'-c:a','pcm_s16le',music]);
      if(config.provider==='fixture')await run(['-f','lavfi','-i',`sine=frequency=440:sample_rate=48000:duration=${nominalSeconds/4}`,'-c:a','libmp3lame',voice]);
      return {sourceFile,music,voice:config.provider==='fixture'?voice:null};
    });
    if(evidence.failures.length)throw Error('Diagnostic media setup failed; remaining dependent scenarios cannot run.');
    const owner=42,getEpoch=()=>0;
    narration=createNarrationService({userDataDir,runtime,runner});
    session=createStageSession({userDataDir,runtime,runner,narration,getEpoch,mediaUrl:file=>file,send:(...event)=>evidence.events.push(event)});
    const source=await measure('source.authorize',()=>session.authorize(sourceFile,owner));
    if(!source)throw Error('Source authorization failed.');
    const texts=['第一段诊断配音，观察起始画面。','第二段诊断配音，观察连续转场。','第三段诊断配音，观察字幕位置。','第四段诊断配音，观察结束时钟。'];
    const stages=texts.map((text,index)=>({id:randomUUID(),label:'阶段'+(index+1),text,source:{token:source.token,inSeconds:index*nominalSeconds/4,outSeconds:(index+1)*nominalSeconds/4},transition:{mode:['fade','slideleft','zoomin','none'][index],durationSeconds:.5}}));
    const project={version:2,showTags:true,tagPosition:'left',stages};
    const production={voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'},voiceVolume:1,music:true,volume:.15,musicSpeed:1,musicFadeOut:1.5,videoAspect:'9:16',outputResolution:'1080p',outputFps:30,subtitle:true,subtitleMask:false,subtitleFont:'Microsoft YaHei',subtitleSize:14,subtitleColor:'white',subtitlePosition:'bottom',coverTitle:'成映耗时诊断',platforms:[],exportScript:true,coverSource:{version:2,kind:'original',stage_id:stages[0].id,source_id:source.token,original_seconds:.2,final_seconds:0,image_ref:null,snapshot:{}}};
    const request={draftEpoch:0,previewRevision:1,project,...production};session.sync(request,owner);
    const ttsInput={...production,text:stages[0].text};
    const cold=await measure(config.provider==='edge'?'tts.real-edge.cold':'tts.fixture.cache-miss',()=>narration.prepare(ttsInput),value=>assert.equal(value.cacheHit,false));
    if(!cold)throw Error('Initial narration failed; remaining narration-dependent scenarios skipped.');
    await measure(config.provider==='edge'?'tts.real-edge.warm':'tts.fixture.cache-hit',()=>narration.prepare(ttsInput),value=>assert.equal(value.cacheHit,true));
    let prepared=true;
    for(const [index,stage]of stages.entries()) {
      const value=await measure('stage.prepare.'+(index+1),()=>session.prepare({...request,text:stage.text,stageId:stage.id,speechRevision:1,requestId:randomUUID()},owner));
      if(!value)prepared=false;
    }
    const musicHash=await hashFile(music),samplePreview=createSamplePreview({narration,getEpoch});
    preview=createPreviewService({userDataDir,runtime,runner,getEpoch,isBusy:()=>false,mediaUrl:file=>file,revokeUrl:()=>{},send:(...event)=>evidence.events.push(event),resolveSnapshot:async(req,who,opts)=>{
      const snapshot=req.basis==='sample'?await samplePreview(req,who,opts):await session.previewSnapshot(req,who);
      try{return await authorizePreviewAssets({request:req,snapshot,hashFile,getAssets:()=>({musicPath:music,subtitleMaskPath:null,musicHash,subtitleMaskHash:null})});}
      catch(error){snapshot.release?.();throw error;}
    }});
    const next=(extras={})=>({...request,...extras,requestId:randomUUID()});
    const sampleRequest=()=>next({basis:'sample',mode:'mix',scope:'full'});
    await measure('sample.sync.cache-miss',()=>preview.prepareAudio(sampleRequest(),owner),value=>{assert.equal(value.basis,'sample');assert.equal(value.sampleText,SAMPLE_TEXT);assert.equal(value.cacheHit,false);});
    await measure('sample.sync.cache-hit',()=>preview.prepareAudio(sampleRequest(),owner),value=>{assert.equal(value.basis,'sample');assert.equal(value.cacheHit,true);});
    const editedProject={...project,stages:stages.map((stage,index)=>index?stage:{...stage,text:stage.text+'当前编辑文字。'})};
    session.sync({...request,project:editedProject},owner);
    await measure('sample.sync.after-current-text-edit',()=>preview.prepareAudio(next({project:editedProject,basis:'sample',mode:'mix',scope:'full'}),owner),value=>{assert.equal(value.basis,'sample');assert.equal(value.sampleText,SAMPLE_TEXT);assert.equal(value.cacheHit,true);});
    evidence.sampleSemantics='Current editing sync audition remains the fixed sample “'+SAMPLE_TEXT+'”; current track text is not spoken. This is the A1 baseline.';
    session.sync(request,owner);
    if(!prepared)throw Error('At least one stage narration failed; project audio/publish/export scenarios skipped.');
    const track=await measure('track.audio.cache-miss',()=>preview.prepareAudio(next({basis:'project',mode:'mix',scope:'full'}),owner),value=>assert.equal(value.cacheHit,false));
    await measure('track.audio.cache-hit',()=>preview.prepareAudio(next({basis:'project',mode:'mix',scope:'full'}),owner),value=>assert.equal(value.cacheHit,true));
    await measure('publish.cache-miss',()=>preview.preparePublish(next({mode:'mix',scope:'full'}),owner),value=>assert.equal(value.cacheHit,false));
    await measure('publish.cache-hit',()=>preview.preparePublish(next({mode:'mix',scope:'full'}),owner),value=>assert.equal(value.cacheHit,true));
    const gainRequest={...request,previewRevision:2,voiceVolume:.8,volume:.25};session.sync(gainRequest,owner);
    await measure('publish.volume-change',()=>preview.preparePublish({...gainRequest,mode:'mix',scope:'full',requestId:randomUUID()},owner),value=>assert.equal(value.cacheHit,false));
    session.sync(request,owner);
    const repository=createTaskRepository({settings,userDataDir});
    const service=createTaskService({userDataDir,settings,repository,runtime,runner,narration});
    const exporter=createExportService({userDataDir,settings,repository,chooseDirectory:async()=>{throw Error('The isolated default export directory must be used.');},openFolder:async()=>''});
    const output=await measure('export.multistage',async()=>service.runTask({project,sources:session.resolveSources(project,owner),narration:await session.resolveNarrations(project,production,owner),settings:production,sourceMusic:music,assets:{}}),value=>{
      assert.equal(value.report.stages.length,4);assert.equal(value.report.transitions.length,3);assert.equal(value.report.width,1080);assert.equal(value.report.height,1920);assert.equal(value.report.fps,30);
      assert.ok(value.report.transitions.every(row=>row.effectiveMode!=='none'&&row.effectiveFrames>0));
    });
    if(output) {
      evidence.actualNarrationSeconds=output.report.total_samples/48000;
      evidence.actualVideoSeconds=output.report.video_end_seconds;
      evidence.actualOutputSeconds=evidence.actualVideoSeconds;
      await measure('export.verify',async()=>{
        const info=JSON.parse(await runner({command:runtime.tool('ffprobe'),args:['-v','error','-count_frames','-show_entries','stream=codec_type,width,height,nb_read_frames,r_frame_rate:format=duration','-of','json',output.videoPath]}));
        const video=info.streams.find(row=>row.codec_type==='video');assert.ok(info.streams.some(row=>row.codec_type==='audio'));
        assert.equal(Number(video.nb_read_frames),output.report.video_frame_count);assert.equal(video.width,1080);assert.equal(video.height,1920);
        assert.equal(await wavSamples(path.join(output.folder,'成片','mix.wav')),output.report.total_samples);
        if(track)assert.deepEqual(pcm(await fs.readFile(track.audioUrl)),pcm(await fs.readFile(path.join(output.folder,'成片','mix.wav'))));
        assert.equal(output.coverWarnings.length,0);
        return {report:info};
      });
      const verifyCopiedFiles=async(value,names)=>{
        assert.equal(value.ok,true,value.error);assert.equal(value.directory,exportDirectory);assert.equal(value.openError,'');assert.deepEqual([...value.files].sort(),[...names].sort());
        const mapping={'成片.mp4':output.videoPath,'口播稿.txt':path.join(output.folder,'口播稿.txt'),...Object.fromEntries(['小红书','抖音','视频号'].map(platform=>[platform+'-封面.jpg',path.join(output.folder,'平台素材',platform,'封面.jpg')]))};
        const proof=[];
        for(const name of names){const source=mapping[name],copy=path.join(value.folder,name),sourceHash=await hashFile(source),copyHash=await hashFile(copy);assert.equal(copyHash,sourceHash);proof.push({name,bytes:(await fs.stat(copy)).size,sha256:copyHash});}
        evidence.exportProof??=[];evidence.exportProof.push({kind:value.kind,folder:value.folder,files:proof});
      };
      await measure('export.bundle.copy',()=>exporter.exportArtifacts({taskId:output.id,kind:'bundle',directoryMode:'default'}),value=>verifyCopiedFiles(value,['成片.mp4','口播稿.txt']));
      for(const platform of ['xiaohongshu','douyin','shipinhao'])await measure('cover.'+platform,()=>service.savePlatform({taskId:output.id,platform,row:{cover_text:production.coverTitle,cover_source:output.coverSource},assets:{}}),async value=>assert.ok((await fs.stat(value.coverPath)).size>0));
      await measure('export.covers.copy',()=>exporter.exportArtifacts({taskId:output.id,kind:'covers',directoryMode:'default'}),value=>verifyCopiedFiles(value,['小红书-封面.jpg','抖音-封面.jpg','视频号-封面.jpg']));
    } else evidence.skipped.push({scenarios:['export.verify','export.bundle.copy','cover.xiaohongshu','cover.douyin','cover.shipinhao','export.covers.copy'],reason:'Export did not return a valid task.'});
  } catch(error) {evidence.failures.push({scenario:'pipeline',message:error.message,stack:error.stack});}
  finally {
    for(const [name,close]of [['preview',()=>preview?.close()],['narration',()=>narration?.close()],['session',()=>session?.retire()]])try{await close();}catch(error){evidence.failures.push({scenario:'cleanup.'+name,message:error.message});}
    await timings.flushTimings();const log=await readLog(logFile);
    evidence.timingLog={file:logFile,events:log.length,pythonEvents:log.filter(row=>row.source==='python').length,countBasis:'FFmpeg/FFprobe Python end events plus direct runner tool calls; setup diagnostics are separate from service scenarios.'};
    const expected=['fixture.setup','source.authorize',config.provider==='edge'?'tts.real-edge.cold':'tts.fixture.cache-miss',config.provider==='edge'?'tts.real-edge.warm':'tts.fixture.cache-hit',...stagesForExpected(),
      'sample.sync.cache-miss','sample.sync.cache-hit','sample.sync.after-current-text-edit','track.audio.cache-miss','track.audio.cache-hit','publish.cache-miss','publish.cache-hit','publish.volume-change','export.multistage','export.verify','export.bundle.copy','cover.xiaohongshu','cover.douyin','cover.shipinhao','export.covers.copy'];
    for(const name of expected)if(!evidence.rows.some(row=>row.name===name)&&!evidence.skipped.some(row=>row.scenarios?.includes(name)))evidence.skipped.push({scenarios:[name],reason:'A prerequisite failed; see failures.'});
    evidence.passed=evidence.failures.length===0;evidence.finished=new Date().toISOString();await save();
  }
  return evidence;
}
function stagesForExpected(){return [1,2,3,4].map(index=>'stage.prepare.'+index);}
async function main(argv=process.argv.slice(2)) {
  const config=options(argv),timings=require('../desktop/core/performance-timing.cjs');
  const root=path.resolve(__dirname,'.cache','a1-performance',randomUUID());await fs.mkdir(root,{recursive:true});
  const summary={version:1,root,config,started:new Date().toISOString(),runs:[]};
  console.log(JSON.stringify({event:'baseline-start',root,config}));
  for(const duration of config.durations) {const result=await runSample(root,config,duration,timings);summary.runs.push({root:result.root,passed:result.passed,material:result.material,actualOutputSeconds:result.actualOutputSeconds,actualNarrationSeconds:result.actualNarrationSeconds,actualVideoSeconds:result.actualVideoSeconds,failures:result.failures,rows:result.rows});console.log(JSON.stringify({event:'baseline-sample-complete',root:result.root,passed:result.passed,actualNarrationSeconds:result.actualNarrationSeconds,actualVideoSeconds:result.actualVideoSeconds,failures:result.failures}));}
  summary.passed=summary.runs.every(run=>run.passed);summary.finished=new Date().toISOString();
  await fs.writeFile(path.join(root,'summary.json'),JSON.stringify(summary,null,2),'utf8');
  console.log(JSON.stringify({event:'baseline-complete',root,passed:summary.passed}));
  if(!summary.passed)process.exitCode=1;
  return summary;
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={main,options};
