'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {createFrontendPreviewService}=require('../desktop/core/frontend-preview-service.cjs');
const {openPcmAsset}=require('../desktop/core/pcm-reader.cjs');
const {createNeutralMusicService}=require('../desktop/core/neutral-music-service.cjs');
const {buildTimeline}=require('../desktop/core/timeline-plan.cjs');
const {removeTimedFixture}=require('./helpers/timing-cleanup.cjs');
function wave(count=144000,junk=true){
 const offset=junk?58:44,b=Buffer.alloc(offset+count*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(48000,24);b.writeUInt32LE(96000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
 let at=36;if(junk){b.write('JUNK',at);b.writeUInt32LE(5,at+4);b.write('abcde',at+8);at+=14;}b.write('data',at);b.writeUInt32LE(count*2,at+4);for(let i=0;i<count;i++)b.writeInt16LE(i%2000-1000,offset+i*2);return b;
}
async function fixture(t){
 const root=path.join(__dirname,'.cache','a2-backend',randomUUID());await fs.mkdir(root,{recursive:true});const file=path.join(root,'voice.wav');await fs.writeFile(file,wave());
 const sourceFile=path.join(root,'source.mp4');await fs.writeFile(sourceFile,'authorized video marker');
 const source={token:randomUUID(),url:'studio-media://local/source',file:sourceFile,width:320,height:480};
 const project={version:2,showTags:true,tagPosition:'left',stages:[0,1,2,3].map(i=>({id:randomUUID(),text:'实际'+i,label:'阶段'+i,source:{token:source.token,inSeconds:i*3,outSeconds:i*3+3},transition:{mode:i===3?'none':'fade',durationSeconds:.5}}))};
 const narrations=Object.fromEntries(project.stages.map((stage,i)=>[stage.id,{key:String(i+1).repeat(64),pcmPath:file,sampleRate:48000,sampleCount:144000,text:stage.text,cues:[{text:stage.text,startSample:0,endSample:144000}],splitPoints:[]}]));
 let epoch=0,releases=0,runnerCalls=0,current=true,missing=[],music=false,speed=1,services=[];
 const settings=()=>({voiceVolume:1,volume:.15,musicFadeOut:1.5,musicSpeed:speed,music,outputFps:30,subtitle:false});
 const snapshot=async(req,owner)=>({owner,draftEpoch:epoch,project,settings:settings(),narrations:Object.fromEntries(Object.entries(narrations).filter(([id])=>!missing.includes(id))),sources:{[source.token]:source},timeline:missing.length?null:buildTimeline({project,narrations}),missingStageIds:missing,isCurrent:()=>current,release:()=>releases++});
 const service=createFrontendPreviewService({userDataDir:root,runtime:{backend:()=>{throw Error('must not render')}},runner:()=>{runnerCalls++;throw Error('must not render')},getEpoch:()=>epoch,isBusy:()=>false,resolveSnapshot:snapshot,getAssets:()=>({musicPath:music?file:null}),mediaUrl:()=> 'studio-media://local/mask',revokeUrl:()=>{}});services.push(service);
 t.after(async()=>{for(const service of services)await service.close();await removeTimedFixture(root,{recursive:true,force:true});});
 const request=patch=>({draftEpoch:epoch,requestId:randomUUID(),previewRevision:1,mode:'mix',scope:'full',...patch});
 return {root,file,source,project,narrations,snapshot,service,request,services,runnerCalls:()=>runnerCalls,releases:()=>releases,setCurrent:v=>current=v,setMissing:v=>missing=v,setMusic:v=>music=v,setSpeed:v=>speed=v,setEpoch:v=>epoch=v};
}
test('RIFF chunks are parsed; bounded exact ArrayBuffer, EOF and mutation are checked',async t=>{
 const f=await fixture(t),reader=await openPcmAsset(f.file,144000);t.after(()=>reader.close());assert.equal(reader.dataOffset,58);
 const block=await reader.read(7,96000);assert.equal(block.pcm.byteLength,192000);assert.equal(new DataView(block.pcm).getInt16(0,true),-993);assert.equal(block.format,'s16le');
 await assert.rejects(reader.read(0,96001),{code:'INVALID_PCM_RANGE'});await assert.rejects(reader.read(143999,2),{code:'INVALID_PCM_RANGE'});await assert.rejects(reader.read(-1,1),{code:'INVALID_PCM_RANGE'});
 await fs.appendFile(f.file,'bad');await assert.rejects(reader.read(0,1),{code:'INVALID_PCM_ASSET'});
});
test('ready manifest carries authoritative timeline and lease-owned bounded PCM, no synthesis',async t=>{
 const f=await fixture(t),manifest=await f.service.prepare(f.request(),42);assert.equal(manifest.status,'ready');assert.equal(manifest.timeline.totalSamples,576000);assert.equal(manifest.stages.length,4);assert.equal(manifest.timeline.transitions.length,3);assert.equal(f.runnerCalls(),0);
 assert.ok(!JSON.stringify(manifest).includes(f.root));assert.equal(manifest.stages[0].source.url,f.source.url);
 const read={draftEpoch:0,playbackToken:manifest.playbackToken,pcmAssetKey:manifest.stages[0].pcmAssetKey,startSample:0,sampleCount:96000};
 assert.equal((await f.service.readPcm(read,42)).pcm.byteLength,192000);await assert.rejects(f.service.readPcm(read,99),{code:'INVALID_PCM_LEASE'});await assert.rejects(f.service.readPcm({...read,pcmAssetKey:randomUUID()},42),{code:'INVALID_PCM_LEASE'});
 await f.service.release({draftEpoch:0,playbackToken:manifest.playbackToken},42);assert.equal(f.releases(),1);await assert.rejects(f.service.readPcm(read,42),{code:'INVALID_PCM_LEASE'});assert.deepEqual(await f.service.release({draftEpoch:0,playbackToken:manifest.playbackToken},42),{ok:true});
});
test('partial missing narration is explicit; stage and boundary windows use Node coordinates',async t=>{
 const f=await fixture(t);f.setMissing([f.project.stages[1].id]);let manifest=await f.service.prepare(f.request(),42);assert.equal(manifest.status,'waiting');assert.equal(manifest.timeline,null);assert.equal(manifest.window,null);assert.deepEqual(manifest.missingStageIds,[f.project.stages[1].id]);assert.equal(manifest.stages[1].pcmAssetKey,null);
 f.setMissing([]);manifest=await f.service.prepare(f.request({scope:'stage',stageId:f.project.stages[2].id}),42);assert.equal(manifest.window.startSample,288000);assert.equal(manifest.window.endSample,432000);
 manifest=await f.service.prepare(f.request({scope:'boundary',leftStageId:f.project.stages[0].id}),42);const row=manifest.timeline.transitions[0];assert.equal(manifest.window.startFrame,row.startFrame-30);assert.equal(manifest.window.endFrame,row.endFrame+30);
});
test('native mono PCM music is registered without FFmpeg; speed miss stays pending unless explicitly requested',async t=>{
 const f=await fixture(t);f.setMusic(true);let manifest=await f.service.prepare(f.request(),42);assert.equal(manifest.music.status,'ready');assert.equal(manifest.music.sampleCount,144000);assert.equal(f.runnerCalls(),0);
 f.setSpeed(16);manifest=await f.service.prepare(f.request(),42);assert.equal(manifest.status,'waiting');assert.equal(manifest.music.status,'pending');assert.equal(manifest.music.speedApplied,16);assert.equal(manifest.music.sampleCount,null);assert.equal(f.runnerCalls(),0);
});
test('music prewarm never replaces a playing lease; mode and scope remain explicit',async t=>{
 const f=await fixture(t);f.setMusic(true);const manifest=await f.service.prepare(f.request({mode:'music',scope:'full'}),42);assert.equal(manifest.mode,'music');assert.equal(manifest.scope,'full');
 const warm=await f.service.warmMusic({draftEpoch:0,requestId:randomUUID(),musicSpeed:1},42);assert.equal(warm.status,'ready');assert.equal(warm.key,manifest.music.key);assert.ok(!JSON.stringify(warm).includes(f.root));
 const read={draftEpoch:0,playbackToken:manifest.playbackToken,pcmAssetKey:manifest.music.pcmAssetKey,startSample:7,sampleCount:10};assert.equal((await f.service.readPcm(read,42)).sampleCount,10);assert.equal(f.releases(),0);
 await assert.rejects(f.service.warmMusic({draftEpoch:8,musicSpeed:1},42));await assert.rejects(f.service.warmMusic({draftEpoch:0,musicSpeed:99},42));assert.equal(f.runnerCalls(),0);
});
test('PCM service enforces two in-flight reads and epoch ownership',async t=>{
 const f=await fixture(t),manifest=await f.service.prepare(f.request(),42),request={draftEpoch:0,playbackToken:manifest.playbackToken,pcmAssetKey:manifest.stages[0].pcmAssetKey,startSample:0,sampleCount:96000};
 const first=f.service.readPcm(request,42),second=f.service.readPcm(request,42);await assert.rejects(f.service.readPcm(request,42),{code:'PCM_READ_BUSY'});await Promise.all([first,second]);
 f.setEpoch(1);await assert.rejects(f.service.readPcm(request,42),{code:'STALE_PREVIEW'});await f.service.retire(42);assert.equal(f.releases(),1);
});
test('release by requestId cancels preparation and releases a late snapshot; epoch and stale snapshot cannot read',async t=>{
 const f=await fixture(t);let provide,started;const began=new Promise(r=>started=r),pending=new Promise(r=>provide=r);const service=createFrontendPreviewService({userDataDir:f.root,runtime:{},getEpoch:()=>0,resolveSnapshot:async(req,owner)=>{started();await pending;return f.snapshot(req,owner);}});f.services.push(service);
 const req=f.request(),work=service.prepare(req,7);await began;const cancelled=service.release({draftEpoch:0,requestId:req.requestId},7);provide();await assert.rejects(work,{code:'ABORT_ERR'});await cancelled;assert.equal(f.releases(),1);
 let manifest=await f.service.prepare(f.request(),42);f.setCurrent(false);await assert.rejects(f.service.readPcm({draftEpoch:0,playbackToken:manifest.playbackToken,pcmAssetKey:manifest.stages[0].pcmAssetKey,startSample:0,sampleCount:1},42),{code:'STALE_PREVIEW'});
});
test('neutral same-key work is shared; one cancelled waiter does not cancel the other lease',async t=>{
 const f=await fixture(t);let calls=0,finish,started;const began=new Promise(r=>started=r),wait=new Promise(r=>finish=r);
 const neutral=createNeutralMusicService({userDataDir:f.root,runtime:{backend:(_kind,args)=>({args})},runner:async(spec,{signal})=>{calls++;started();await wait;assert.equal(signal.aborted,false);await fs.writeFile(spec.args[1],wave(9000));}});f.services.push(neutral);
 const input={source:f.file,speed:16},controller=new AbortController();const a=neutral.prepare(input,{allowPrepare:true,signal:controller.signal});await began;const b=neutral.prepare(input,{allowPrepare:true});await new Promise(r=>setTimeout(r,25));controller.abort();await assert.rejects(a,{code:'ABORT_ERR'});finish();const result=await b;assert.equal(result.sampleCount,9000);assert.equal(calls,1);assert.equal((await neutral.prepare(input)).key,result.key);assert.equal(calls,1);
});
test('replacing music prewarm aborts its own conversion and closes its temporary directory',async t=>{
 const f=await fixture(t);f.setMusic(true);let started,exited=false;const began=new Promise(r=>started=r);
 const service=createFrontendPreviewService({userDataDir:f.root,runtime:{backend:(_kind,args)=>({args})},runner:async(_spec,{signal})=>{started();await new Promise((_,reject)=>signal.addEventListener('abort',()=>{exited=true;reject(Object.assign(Error('cancelled'),{code:'ABORT_ERR'}));},{once:true}));},getEpoch:()=>0,resolveSnapshot:f.snapshot,getAssets:()=>({musicPath:f.file})});f.services.push(service);
 const request={draftEpoch:0,requestId:randomUUID(),musicSpeed:16},first=service.warmMusic(request,42);const firstRejected=assert.rejects(first,{code:'ABORT_ERR'});await began;
 const next=await service.warmMusic({...request,requestId:randomUUID(),musicSpeed:1},42);assert.equal(next.status,'ready');await firstRejected;await service.close();assert.equal(exited,true);
 const remaining=await fs.readdir(path.join(f.root,'neutral-music-cache'));assert.deepEqual(remaining.filter(name=>name.startsWith('.prepare-')),[]);
});
