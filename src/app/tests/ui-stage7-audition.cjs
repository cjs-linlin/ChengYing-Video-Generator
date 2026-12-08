'use strict';
// Opt-in live Edge test. Own hidden packaged process/profile only, public text,
// no provider mocks, credentials, existing task data, or desktop input.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process'),{randomUUID,createHash}=require('node:crypto');
const {createRuntimeLocator}=require('../desktop/core/runtime-locator.cjs');
const {createNarrationService}=require('../desktop/core/narration-service.cjs');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const CAPTION_TEXT='字幕应该跟着声音逐句出现，每次只显示一小段，不能把整段文案堆在屏幕里。最后一句也要完整保留。';
function pcmFacts(bytes){
 let offset=12;
 while(offset+8<=bytes.length){const size=bytes.readUInt32LE(offset+4);if(bytes.toString('ascii',offset,offset+4)==='data'){
  const pcm=bytes.subarray(offset+8,offset+8+size);let squared=0,peak=0;
  for(let i=0;i+1<pcm.length;i+=2){const value=pcm.readInt16LE(i)/32768;squared+=value*value;peak=Math.max(peak,Math.abs(value));}
  return{samples:pcm.length/2,rms:Math.sqrt(squared/(pcm.length/2)),peak,sha256:createHash('sha256').update(bytes).digest('hex')};
 }offset+=8+size+size%2;}throw Error('Missing WAV PCM');
}
async function connect(url){
 const ws=new WebSocket(url),pending=new Map();let counter=0;
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 ws.addEventListener('message',event=>{const msg=JSON.parse(event.data),entry=pending.get(msg.id);if(!entry)return;pending.delete(msg.id);clearTimeout(entry.timer);msg.error?entry.reject(Error(JSON.stringify(msg.error))):entry.resolve(msg.result);});
 return{close:()=>ws.close(),send:(method,params={})=>new Promise((resolve,reject)=>{const id=++counter,timer=setTimeout(()=>{pending.delete(id);reject(Error('Owned inspector timeout '+method));},210000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));})};
}
async function main(){
 assert.ok(process.argv.includes('--live-edge'),'Live network test requires --live-edge');
 const build=await read(path.join(__dirname,'.cache/stage7-audition-active.json'));
 assert.ok(build.executable&&build.built,'Fixed frozen package required');
 assert.equal(path.dirname(path.dirname(path.dirname(build.executable))),build.root);
 const root=path.join(__dirname,'.cache/stage7',randomUUID()),profile=path.join(root,'profile');await fs.mkdir(path.join(profile,'temp'),{recursive:true});
 const resources=path.join(path.dirname(build.executable),'resources');
 const env={...process.env,TEMP:path.join(profile,'temp'),TMP:path.join(profile,'temp'),TMPDIR:path.join(profile,'temp'),PYTHONDONTWRITEBYTECODE:'1'};
 delete env.ELECTRON_RUN_AS_NODE;for(const key of Object.keys(env))if(key.startsWith('STUDIO_'))delete env[key];
 const runtime=createRuntimeLocator({appRoot:path.join(resources,'app'),resourcesPath:resources,isPackaged:true,env});
 const report={root,profile,executable:build.executable,started:new Date().toISOString(),checks:[],screenshots:[],limitations:['真实免费Edge仅固定公开短句；无用户稿件、密钥或付费接口。隐藏静音测试可验证音频和播放时钟，不能代替人工扬声器听感。']};
 const pass=(name,detail)=>{report.checks.push({name,detail});console.log('PASS '+name);};
 let child,remote,exited,stdout='',stderr='',evaluate,renderer;const seenAudio=new Set();
 async function shot(name){
  await renderer('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await sleep(80);
  const image=await evaluate("(()=>{const w=__audioElectron.BrowserWindow.getAllWindows()[0],[width,height]=w.getContentSize();return w.webContents.capturePage({x:0,y:0,width,height},{stayHidden:true,stayAwake:true}).then(i=>({data:i.toPNG().toString('base64'),...i.getSize()}));})()");
  assert.ok(image.width>=800&&image.height>=600);const file=path.join(root,name+'.png');await fs.writeFile(file,Buffer.from(image.data,'base64'));report.screenshots.push(file);
 }
 async function wait(expression,timeout=30000){const deadline=Date.now()+timeout;while(Date.now()<deadline){if(await renderer(expression))return;await sleep(100);}throw Error('UI timeout: '+expression+'\n'+await renderer('document.body.innerText'));}
 async function click(selector){assert.equal(await renderer(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return false;e.click();return true;})()`),true,'Enabled control '+selector);}
 async function byText(text,selector='button'){assert.equal(await renderer(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(n=>n.textContent.trim().startsWith(${JSON.stringify(text)})&&!n.disabled&&n.getClientRects().length);if(!e)return false;e.click();return true;})()`),true,'Control '+text);}
 async function maxGain(label,value){
  await renderer(`(()=>{const e=document.querySelector('[role="slider"][aria-label="${label}"]');if(!e)throw Error('Missing gain slider');e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'End',code:'End',bubbles:true}));return true;})()`);
  await wait(`Number(document.querySelector('[role="slider"][aria-label="${label}"]').getAttribute('aria-valuenow'))===${value}`);
 }
 async function rows(){const folder=path.join(profile,'app-data/short-video-desktop/narration-cache');const names=await fs.readdir(folder).catch(()=>[]);return Promise.all(names.filter(n=>/^[a-f0-9]{64}$/.test(n)).map(n=>read(path.join(folder,n,'manifest.json'))));}
 async function audio(name){
  await wait("document.querySelector('.stage6-audio-player audio')?.readyState>=2 || document.querySelector('.studio-toast.is-error')",190000);
  assert.equal(await renderer("!!document.querySelector('.stage6-audio-player audio')"),true,'Audio must be ready: '+await renderer('document.body.innerText'));
  const result=await renderer("(async()=>{const a=document.querySelector('.stage6-audio-player audio');a.currentTime=0;await a.play();const before=a.currentTime;await new Promise(r=>setTimeout(r,350));const after=a.currentTime;a.pause();return{before,after,readyState:a.readyState,duration:Number.isFinite(a.duration)?a.duration:String(a.duration),url:a.currentSrc};})()");
  report.playbackAttempts||=[];report.playbackAttempts.push({name,...result});
  assert.ok(result.after>result.before+.1);assert.ok(result.readyState>=2,JSON.stringify(result));assert.ok(result.url.startsWith('studio-media:'));
  const cache=path.join(profile,'app-data/short-video-desktop/preview-cache'),keys=(await fs.readdir(cache)).filter(n=>/^[a-f0-9]{64}$/.test(n)&&!seenAudio.has(n));assert.equal(keys.length,1,'Exactly one new preview per click');seenAudio.add(keys[0]);
  const manifest=await read(path.join(cache,keys[0],'manifest.json')),file=path.join(root,name+'.wav');await fs.copyFile(path.join(cache,keys[0],'audio.wav'),file);const facts=pcmFacts(await fs.readFile(file));assert.equal(facts.sha256,manifest.files['audio.wav']);assert.equal(facts.samples,manifest.report.sample_count);
  // studio-media WAV streams may report Infinity until end; the production
  // player intentionally uses validated sampleCount/48000 for its duration.
  assert.ok(facts.samples>0);if(typeof result.duration==='number')assert.ok(Math.abs(facts.samples/48000-result.duration)<.001);else assert.equal(result.duration,'Infinity');assert.ok(facts.rms>0.0001&&facts.peak>0.005,'Non-silent PCM');
  execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-i',file,'-f','null','-'],{env,windowsHide:true,stdio:'pipe'});
  await shot(name);await click('[aria-label="关闭声音试听"]');return{...result,...facts,file};
 }
 try{
  // Source service uses the real Node UTF-8 pipe and actual Edge TTS too.
  if(!process.argv.includes('--static-only')){
  const sourceRuntime=createRuntimeLocator({appRoot:path.resolve(__dirname,'..'),env});
  const narration=createNarrationService({userDataDir:path.join(root,'source-service'),runtime:sourceRuntime});
  try{const artifact=await narration.prepare({text:'这是本地桌面配音测试。',voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge',pitch:0}});const facts=pcmFacts(await fs.readFile(artifact.pcmPath));assert.equal(facts.samples,artifact.sampleCount);assert.ok(facts.rms>.0001);pass('源码真实Edge中文配音生成及PCM校验',facts);}finally{await narration.close();}
  }
  child=spawn(build.executable,[`--studio-profile-root=${profile}`,'--studio-headless','--inspect=0'],{env,cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
  exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal,pid:child.pid})));child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  const deadline=Date.now()+45000;let match;while(Date.now()<deadline){match=stderr.match(/Debugger listening on (ws:\/\/127\.0\.0\.1:\d+\/[^\s]+)/);if(match)break;if(child.exitCode!==null)throw Error('Owned package exited '+child.exitCode);await sleep(100);}assert.ok(match);
  remote=await connect(match[1]);evaluate=async expression=>{const r=await remote.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;};
  const bootstrap=Date.now()+20000;while(Date.now()<bootstrap){try{if(await evaluate("(()=>{const e=process.getBuiltinModule('module').createRequire(process.execPath)('electron');if(!e.app)return false;globalThis.__audioElectron=e;return true;})()"))break;}catch{}await sleep(100);}
  renderer=expression=>evaluate(`__audioElectron.BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(${JSON.stringify(expression)},true)`);
  while(!await evaluate('__audioElectron.app.isReady() && __audioElectron.BrowserWindow.getAllWindows().length>0'))await sleep(100);
  await evaluate('__audioElectron.BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false);true');
  report.runtime=await evaluate("({isPackaged:__audioElectron.app.isPackaged,resourcesPath:process.resourcesPath,userData:__audioElectron.app.getPath('userData'),hidden:!__audioElectron.BrowserWindow.getAllWindows()[0].isVisible(),muted:__audioElectron.BrowserWindow.getAllWindows()[0].webContents.isAudioMuted()})");
  assert.equal(report.runtime.isPackaged,true);assert.equal(report.runtime.userData,path.join(profile,'app-data/short-video-desktop'));assert.ok(report.runtime.hidden&&report.runtime.muted);
  await wait("!!document.querySelector('.home-primary-button:not(:disabled)')");await click('.home-primary-button');await wait("!!document.querySelector('.stage5-editor')");
  await wait("!!document.querySelector('[aria-label=\"试听当前配音\"]:not(:disabled)')");
  if(process.argv.includes('--subtitle-check')){
   await click('button[aria-label="阶段1口播"]');await wait("!!document.querySelector('textarea[aria-label=\"阶段1口播\"]')");
   await renderer(`(()=>{const e=document.querySelector('textarea[aria-label="阶段1口播"]');e.value=${JSON.stringify(CAPTION_TEXT)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));return true;})()`);
   await wait("!!document.querySelector('.stage5-phone-subtitle')");const text=await renderer("document.querySelector('.stage5-phone-subtitle').innerText");await shot('subtitle-before-speech');assert.ok(Array.from(text).length<=14,'Unprepared preview must show a short fragment: '+text);pass('未配音预览只显示短句，不堆整段',text);
  }
  if(process.argv.includes('--static-only')){report.passed=true;return;}
  const music=await renderer("window.studio.libraryList().then(x=>x.configs.find(n=>n.type==='music'&&n.settings.enabled))");assert.ok(music);report.music=music.name;
  await click('.stage6-music-choice .el-select__wrapper');await wait("[...document.querySelectorAll('.el-select-dropdown__item')].some(n=>n.getClientRects().length&&n.textContent.trim()==="+JSON.stringify(music.name)+")");await byText(music.name,'.el-select-dropdown__item');
  await wait("!!document.querySelector('[aria-label=\"试听当前音乐\"]:not(:disabled)')");
  await click('[aria-label="试听当前音乐"]');const musicBase=await audio('packaged-music');pass('打包版音乐小喇叭：空稿直接试听、可解码且播放前进',musicBase);
  if(process.argv.includes('--gain-check')){await maxGain('背景音乐音量',1);await click('[aria-label="试听当前音乐"]');const full=await audio('packaged-music-100');assert.ok(full.rms>musicBase.rms*5);assert.ok(full.peak<=.9501);pass('音乐100%真实RMS提升且时长不变',{baseline:musicBase,full});}
  assert.equal((await rows()).length,0,'Music-only must never synthesize voice');
  await click('[aria-label="试听当前配音"]');const voiceBase=await audio('packaged-voice');pass('打包版配音小喇叭：真实在线固定示例、可解码且播放前进',voiceBase);
  if(process.argv.includes('--gain-check')){await maxGain('配音音量',2);await click('[aria-label="试听当前配音"]');const full=await audio('packaged-voice-200');assert.ok(full.rms>voiceBase.rms*1.8);assert.equal(full.samples,voiceBase.samples);assert.ok(full.peak<=.9501);pass('配音200%真实RMS提升、限幅且零重复TTS',{baseline:voiceBase,full});}
  const fixed=await rows();assert.equal(fixed.length,1);assert.equal(fixed[0].request.text,'这是我的声音。');
  await byText('同步试听','.stage5-panel-bottom button');pass('打包版同步试听：固定示例加当前BGM',await audio('packaged-mix'));assert.equal((await rows()).length,1,'Mix reuses real fixed-sample TTS');
  // Exercise actual text editing and stage narration independently of sample.
  await click('button[aria-label="阶段1口播"]');await wait("!!document.querySelector('textarea[aria-label=\"阶段1口播\"]')");
  const stageText=process.argv.includes('--subtitle-check')?CAPTION_TEXT:'这是第一阶段的中文口播。';
  await renderer(`(()=>{const e=document.querySelector('textarea[aria-label="阶段1口播"]');e.value=${JSON.stringify(stageText)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));return true;})()`);
  await byText('更新配音','.stage5-voice-actions button');await wait("[...document.querySelectorAll('.stage5-voice-actions button')].some(n=>n.textContent.trim()==='试听本段'&&!n.disabled)",190000);
  const actual=await rows();assert.equal(actual.length,2);assert.ok(actual.some(n=>n.request.text===stageText));assert.ok(actual.every(n=>n.sampleCount>0));await shot('packaged-stage-narration');pass('打包版轨道中文口播真实生成，与固定示例缓存分离',actual.map(n=>({text:n.request.text,sampleCount:n.sampleCount})));
  if(process.argv.includes('--subtitle-check')){
   const key=actual.find(n=>n.request.text===stageText).key;
   const events=await read(path.join(profile,'app-data/short-video-desktop/narration-cache',key,'events.json'));
   assert.equal(events.cues.map(c=>c.text).join(''),CAPTION_TEXT);assert.ok(events.cues.length>=4);assert.ok(events.cues.every(c=>Array.from(c.text).length<=14));
   await byText('试听本段','.stage5-voice-actions button');
   const captions=await renderer("(async()=>{const a=document.querySelector('.stage5-editor > audio'),rows=[],end=performance.now()+15000;while(performance.now()<end&&rows.length<3){const text=document.querySelector('.stage5-phone-subtitle')?.textContent.trim()||'';if(text&&text!==rows.at(-1)?.text)rows.push({text,seconds:a.currentTime});await new Promise(r=>setTimeout(r,50));}a.pause();return rows;})()");
   assert.ok(captions.length>=3,JSON.stringify(captions));assert.ok(captions.every(row=>events.cues.some(c=>c.text===row.text)));report.subtitleEvents=events;report.captionPlayback=captions;await shot('subtitle-real-cue-playback');pass('实际配音字幕按真实词时间连续切换，完整文字无丢失',captions);
  }
  // Material-library preview entry uses voice_service, not narration_prepare.
  const voiceResult=await renderer("window.studio.previewVoice('zh-CN-XiaoxiaoNeural',1,{provider:'edge',pitch:0})");assert.ok(voiceResult.url&&!voiceResult.error,voiceResult.error);
  const voiceFolder=path.join(profile,'temp/short-video-studio-previews'),voiceFiles=(await fs.readdir(voiceFolder)).filter(n=>n.endsWith('.mp3'));assert.equal(voiceFiles.length,1);const voiceFile=path.join(root,'library-voice.mp3');await fs.copyFile(path.join(voiceFolder,voiceFiles[0]),voiceFile);const decoded=execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-i',voiceFile,'-ar','48000','-ac','1','-f','wav','pipe:1'],{env,windowsHide:true,maxBuffer:8*1024*1024});const libraryFacts=pcmFacts(decoded);assert.ok(libraryFacts.rms>.0001);pass('素材库音色试听真实IPC及冻结voice_service在线生成',libraryFacts);
  if(process.argv.includes('--regenerate-check')){
   const fixture=path.join(root,'public-source.mp4');
   execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-f','lavfi','-i','color=c=0x526578:s=360x640:r=30:d=12','-c:v','libx264','-pix_fmt','yuv420p',fixture],{env,windowsHide:true,stdio:'pipe'});
   // Only the native picker in this owned hidden test is replaced; all source
   // authorization, probing, narration, archives and rendering remain real.
   await evaluate(`__audioElectron.dialog.showOpenDialog=async()=>({canceled:false,filePaths:[${JSON.stringify(fixture)}]});true`);
   await click('[aria-label="播放阶段1视频"]');await wait("!document.querySelector('.stage5-video-cell.is-empty')");
   await click('button[aria-label="阶段1标签"]');await wait("!!document.querySelector('input[aria-label=\"阶段1标签\"]')");
   await renderer("(()=>{const e=document.querySelector('input[aria-label=\"阶段1标签\"]');e.value='准备阶段';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));return true;})()");
   const products=[];
   for(const enabled of [false,true]){
    for(const label of ['显示字幕','显示阶段标签'])await renderer(`(()=>{const e=document.querySelector('[aria-label="${label}"]');if(e.checked!==${enabled})e.click();return true;})()`);
    await click('.stage5-next');await wait("!!document.querySelector('.stage3-publish-settings')");
    if(process.argv.includes('--publish-60')&&await renderer("document.querySelector('#stage6-fps')?.value!=='60 fps'")){
      await renderer("document.querySelector('#stage6-fps').closest('.el-select').querySelector('.el-select__wrapper').click();true");await byText('60 fps','.el-select-dropdown__item');
    }
    await wait("document.querySelector('.stage3-preview video')?.readyState>=2",210000);
    const publishClock=await renderer("(async()=>{const v=document.querySelector('.stage3-preview video');v.currentTime=.2;await v.play();await new Promise(r=>setTimeout(r,400));v.pause();return {time:v.currentTime,duration:v.duration,muted:v.muted,volume:v.volume};})()");
    assert.ok(publishClock.time>.4);assert.equal(publishClock.muted,false);assert.ok(publishClock.volume>0);assert.ok(Math.abs(publishClock.duration-actual.find(n=>n.request.text===stageText).sampleCount/48000)<1/30+.001);
    assert.equal(await renderer("!!document.querySelector('.stage3-publish-subtitle,.stage3-publish-tag')"),false,'baked preview must not double-overlay DOM effects');
    const publishRoot=path.join(profile,'app-data/short-video-desktop/preview-cache'),publishEntries=[];
    for(const key of await fs.readdir(publishRoot)){if(!/^[a-f0-9]{64}$/.test(key))continue;const m=await read(path.join(publishRoot,key,'manifest.json'));if(m.kind==='publish')publishEntries.push({key,m});}
    publishEntries.sort((a,b)=>b.m.created.localeCompare(a.m.created));const currentPublish=publishEntries[0],publishFile=path.join(publishRoot,currentPublish.key,'final.mp4'),publishPlan=await read(path.join(publishRoot,currentPublish.key,'render-plan.json'));
    assert.equal(currentPublish.m.report.fps,process.argv.includes('--publish-60')?60:30);
    assert.equal(publishPlan.showTags,enabled);assert.equal(!!currentPublish.m.report.subtitle_events,enabled);
    const publishPcm=pcmFacts(execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-i',publishFile,'-map','0:a:0','-ar','48000','-ac','1','-f','wav','pipe:1'],{env,windowsHide:true,maxBuffer:8*1024*1024}));assert.ok(publishPcm.rms>.001);
    pass('发布页真实稿件音画预览'+(enabled?'（字幕标签开启）':'（字幕标签关闭）'),{clock:publishClock,rms:publishPcm.rms,report:currentPublish.m.report});
    await renderer(`(()=>{const e=document.querySelector('#stage3-cover-title');e.value=${JSON.stringify(enabled?'开启字幕标签':'关闭字幕标签')};e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);
    await shot(enabled?'package-publish-on':'package-publish-off');await byText('开始生成','.stage3-publish-settings button');await wait("!!document.querySelector('.stage3-result')&&!document.querySelector('.stage3-toolbar button:disabled')",210000);
    const task=await renderer("window.studio.listTasks().then(x=>x.items.sort((a,b)=>b.created.localeCompare(a.created))[0])"),folder=path.join(profile,'documents/短视频工作台/任务',task.id),meta=await read(path.join(folder,'meta.json'));
    assert.equal(meta.settings.subtitle,enabled);assert.equal(meta.project.showTags,enabled);assert.equal(meta.settings.voiceVolume,process.argv.includes('--gain-check')?2:1);
    const file=path.join(folder,'成片/final.mp4'),srt=await fs.readFile(path.join(folder,'成片/subtitle.srt'),'utf8').catch(e=>{if(e.code==='ENOENT')return null;throw e;});assert.equal(!!srt,enabled);
    if(enabled)assert.ok(srt.includes('字幕应该跟着声音逐句出现，'));
    const output=path.join(root,enabled?'actual-on.png':'actual-off.png');execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-ss','1','-i',file,'-frames:v','1',output],{env,windowsHide:true,stdio:'pipe'});
    products.push({enabled,folder,id:task.id,frame:output,srt,report:meta.report,pcm:pcmFacts(await fs.readFile(path.join(folder,'成片/voice.wav'))),videoSha256:createHash('sha256').update(await fs.readFile(file)).digest('hex')});await shot(enabled?'package-result-on':'package-result-off');
    if(!enabled){await click('[aria-label="继续编辑"]');await wait("!!document.querySelector('.stage5-editor')");}
   }
   assert.notEqual(products[0].videoSha256,products[1].videoSha256);assert.equal(products[0].pcm.sha256,products[1].pcm.sha256);assert.equal((await rows()).length,2);report.regeneratedProducts=products;pass('真实打包版关闭再开启字幕标签：两份新成片、当前预览与零重复TTS',products.map(p=>({id:p.id,enabled:p.enabled,subtitleEvents:p.report.subtitle_events,voiceVolume:p.report.voice_volume,musicVolume:p.report.bgm_volume})));
  }
  const previewCache=path.join(profile,'app-data/short-video-desktop/preview-cache');
  report.previewManifests=await Promise.all((await fs.readdir(previewCache)).filter(n=>/^[a-f0-9]{64}$/.test(n)).map(n=>read(path.join(previewCache,n,'manifest.json'))));
  const audioCount=process.argv.includes('--gain-check')?5:3,publishCount=process.argv.includes('--regenerate-check')?2:0;
  assert.equal(report.previewManifests.filter(m=>m.kind==='audio').length,audioCount);
  assert.equal(report.previewManifests.filter(m=>m.kind==='publish').length,publishCount);
  assert.equal(report.previewManifests.length,audioCount+publishCount);
  report.passed=true;
 }catch(error){report.error=error.stack;if(renderer)try{report.body=await renderer('document.body.innerText');await shot('failure');}catch{}throw error;}
 finally{
  if(remote){try{await evaluate('setTimeout(()=>__audioElectron.app.quit(),50);true');}catch{}remote.close();}
  if(child){report.exit=await Promise.race([exited,sleep(15000).then(()=>null)]);if(!report.exit){child.kill();report.exit=await exited;report.forced=true;}}
  report.stdout=stdout;report.stderr=stderr;report.finished=new Date().toISOString();await fs.writeFile(path.join(root,'audition-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root,passed:!!report.passed,checks:report.checks.length,error:report.error,exit:report.exit}));
 }
 assert.equal(report.exit.code,0);assert.ok(!report.forced);
}
if(require.main===module)main().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={main};
