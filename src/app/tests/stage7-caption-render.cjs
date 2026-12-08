'use strict';
// Reuse only the public real-Edge artifact from the owned packaged UI check.
// Render with the delivered frozen backend; no further TTS or user task access.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{randomUUID,createHash}=require('node:crypto');
const {createRuntimeLocator}=require('../desktop/core/runtime-locator.cjs');
const {createNarrationService}=require('../desktop/core/narration-service.cjs');
const {buildTimeline}=require('../desktop/core/timeline-plan.cjs');
const {productionSettings,outputSpec}=require('../desktop/core/output-spec.cjs');
const {runBackend}=require('../desktop/core/backend-runner.cjs');
const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const sha=async file=>createHash('sha256').update(await fs.readFile(file)).digest('hex');
function pcm(bytes){let p=12;while(p+8<=bytes.length){const n=bytes.readUInt32LE(p+4);if(bytes.toString('ascii',p,p+4)==='data')return bytes.subarray(p+8,p+8+n);p+=8+n+n%2;}throw Error('Missing PCM');}
async function main(){
 const evidenceFile=path.resolve(process.argv[2]||''),evidence=await json(evidenceFile);
 assert.equal(evidence.passed,true);assert.ok(evidence.subtitleEvents?.cues.length>=4);
 assert.equal(path.dirname(evidence.root),path.resolve(__dirname,'.cache/stage7'));
 const root=path.join(evidence.root,'caption-render-'+randomUUID());await fs.mkdir(root);
 const executable=process.argv.includes('--latest-package')?(await json(path.join(__dirname,'.cache/stage7-audition-active.json'))).executable:evidence.executable;
 const resources=path.join(path.dirname(executable),'resources'),temp=path.join(root,'temp');await fs.mkdir(temp);
 const runtime=createRuntimeLocator({appRoot:path.join(resources,'app'),resourcesPath:resources,isPackaged:true,env:{...process.env,TEMP:temp,TMP:temp}});
 const userDataDir=path.join(evidence.profile,'app-data/short-video-desktop'),cache=path.join(userDataDir,'narration-cache');
 const manifests=await Promise.all((await fs.readdir(cache)).filter(n=>/^[a-f0-9]{64}$/.test(n)).map(n=>json(path.join(cache,n,'manifest.json'))));
 const manifest=manifests.find(n=>n.request.text===evidence.subtitleEvents.text);assert.ok(manifest);
 const service=createNarrationService({userDataDir,runtime});let report={root,sourceEvidence:evidenceFile,executable};
 try{
  const artifact=await service.resolve(manifest.key);assert.ok(artifact);const before=await sha(artifact.pcmPath);
  const source=path.join(root,'source.mp4');
  await runBackend({command:runtime.tool('ffmpeg'),args:['-nostdin','-v','error','-f','lavfi','-i','color=c=0x526578:s=360x640:r=30:d=12','-c:v','libx264','-pix_fmt','yuv420p',source]},{timeoutMs:30000});
  const token=randomUUID(),id=randomUUID(),stage={id,label:'',text:manifest.request.text,source:{token,inSeconds:0,outSeconds:10},transition:{mode:'none',durationSeconds:.5}};
  const project={version:2,showTags:false,tagPosition:'left',stages:[stage]},timeline=buildTimeline({project,narrations:{[id]:artifact}});
  const settings=productionSettings({videoAspect:'9:16',subtitle:true,subtitleFont:'Microsoft YaHei',subtitleSize:14,subtitleColor:'white',subtitlePosition:'bottom',subtitleMask:true,subtitleMaskStyle:{mode:'color',color:'#000000',opacity:50},music:false});
  const plan={version:2,purpose:'production',sampleRate:48000,...outputSpec(settings),totalSamples:timeline.totalSamples,totalFrames:timeline.totalFrames,transitions:[],showTags:false,tagPosition:'left',settings,assets:{subtitleMaskPath:null,musicPath:null},stages:[{...stage,...timeline.stages[0],source:{path:source,inSeconds:0,outSeconds:10},narration:artifact}]};
  const file=path.join(root,'plan.json'),output=path.join(root,'rendered');await fs.writeFile(file,JSON.stringify(plan));
  const actual=JSON.parse(await runBackend(runtime.backend('stage-media',['--plan',file,'--output',output]),{timeoutMs:180000}));
  const srt=await fs.readFile(path.join(output,'subtitle.srt'),'utf8'),ass=await fs.readFile(path.join(output,'subtitle.ass'),'utf8');
  const srtRows=srt.trim().split(/\r?\n\r?\n/).map(block=>{const [number,times,...text]=block.split(/\r?\n/);return{number,times,text:text.join('\n')};});
  assert.deepEqual(srtRows.map(n=>n.text),evidence.subtitleEvents.cues.map(n=>n.text));assert.equal(srtRows.map(n=>n.text).join(''),manifest.request.text);
  const assRows=ass.split(/\r?\n/).filter(n=>n.startsWith('Dialogue:'));
  const groups=new Map();for(const line of assRows){const cells=line.split(','),key=cells[1]+'/'+cells[2],text=cells.slice(9).join(',').replace(/^\{[^}]*\}/,'');groups.set(key,(groups.get(key)||'')+text);}
  // ASS emits one positioned line/escaped fragment per cue. Group the shared
  // timestamps; the number of physical lines is not the number of timed cues.
  assert.deepEqual([...groups.values()],srtRows.map(n=>n.text));assert.equal(actual.subtitle_events,srtRows.length);
  assert.equal(actual.video_frame_count,timeline.totalFrames);assert.equal(actual.total_samples,artifact.sampleCount);assert.equal(await sha(artifact.pcmPath),before);
  const renderedAudio=await fs.readFile(path.join(output,'voice.wav')),original=await fs.readFile(artifact.pcmPath);assert.deepEqual(pcm(renderedAudio),pcm(original),'Full original narration PCM preserved');
  execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-i',path.join(output,'final.mp4'),'-f','null','-'],{windowsHide:true,stdio:'pipe'});
  const frames=[];
  for(const [i,cue] of evidence.subtitleEvents.cues.entries()){
   const seconds=(cue.startSample+cue.endSample)/2/48000,image=path.join(root,'caption-'+(i+1)+'.png');
   execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-ss',String(seconds),'-i',path.join(output,'final.mp4'),'-frames:v','1',image],{windowsHide:true,stdio:'pipe'});frames.push({text:cue.text,seconds,image,sha256:await sha(image)});
  }
  report={...report,passed:true,backend:runtime.backend('stage-media').command,backendSha256:await sha(runtime.backend('stage-media').command),actual,cues:srtRows,frames,sourcePcmSha256:before};console.log(JSON.stringify({root,passed:true,cues:srtRows.length,samples:actual.total_samples,frames:actual.video_frame_count}));
 }catch(error){report.error=error.stack;throw error;}finally{await service.close();await fs.writeFile(path.join(root,'caption-render-report.json'),JSON.stringify(report,null,2));}
}
if(require.main===module)main().catch(error=>{console.error(error.stack);process.exitCode=1;});
