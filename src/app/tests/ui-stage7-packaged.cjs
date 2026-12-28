'use strict';
// Tests only an executable spawned here; never attaches to a user's process.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {randomUUID,createHash}=require('node:crypto');
const {createRuntimeLocator}=require('../desktop/core/runtime-locator.cjs');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const sha=async file=>createHash('sha256').update(await fs.readFile(file)).digest('hex');
function pcm(b){let p=12;while(p+8<=b.length){const n=b.readUInt32LE(p+4);if(b.toString('ascii',p,p+4)==='data')return b.subarray(p+8,p+8+n);p+=8+n+n%2;}throw Error('missing PCM');}

async function connect(url){
 const ws=new WebSocket(url),pending=new Map();let id=0;
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
 ws.addEventListener('message',event=>{const msg=JSON.parse(event.data),row=pending.get(msg.id);if(!row)return;pending.delete(msg.id);clearTimeout(row.timer);msg.error?row.reject(Error(JSON.stringify(msg.error))):row.resolve(msg.result);});
 return {close:()=>ws.close(),send:(method,params={})=>new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('Owned inspector timed out: '+method));},45000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));})};
}
async function main(){
 const executable=path.resolve(process.argv[2]||''),sourceReport=path.resolve(process.argv[3]||''),backendOnly=process.argv.includes('--backend-only'),uiOnly=process.argv.includes('--ui-only');assert.ok(!(backendOnly&&uiOnly));
 assert.equal(path.basename(executable),'短视频工作台.exe');assert.ok((await fs.stat(executable)).isFile());
 const source=await json(sourceReport);if(!source.passed){const remainder=await json(path.join(path.dirname(sourceReport),'ui-stage7-remainder-report.json'));assert.equal(remainder.passed,true,'source UI remainder must independently pass');assert.equal(source.products.length,3);assert.equal(source.checks.length,8);}
 const root=path.join(__dirname,'.cache','stage7',randomUUID()),profile=path.join(root,'profile');await fs.mkdir(path.join(profile,'temp'),{recursive:true});
 const resources=path.join(path.dirname(executable),'resources'),packageApp=path.join(resources,'app');
 const env={...process.env,TEMP:path.join(profile,'temp'),TMP:path.join(profile,'temp'),TMPDIR:path.join(profile,'temp')};delete env.ELECTRON_RUN_AS_NODE;
 for(const key of Object.keys(env))if(key.startsWith('STUDIO_'))delete env[key];
 const runtime=createRuntimeLocator({appRoot:packageApp,isPackaged:true,resourcesPath:resources,env});
 const report={root,executable,profile,resources,sourceReport,mode:backendOnly?'frozen-backend-only':uiOnly?'packaged-ui-with-fingerprinted-media-evidence':'packaged-executable-and-frozen-backend',started:new Date().toISOString(),checks:[],screenshots:[],products:[],limitations:['仅允许既有启动流程的免费只读Edge音色目录请求；未调用真实TTS、付费服务或用户密钥。音视频使用已明确离线的缓存artifact。隐藏静音窗口不代表人工扬声器听感。仅当前Windows机器；无安装器/签名/跨机验证。']};
 const pass=(name,detail)=>{report.checks.push({name,detail});console.log('PASS '+name);};
 let child,remote,exited,stdout='',stderr='';
 const command=(tool,args)=>execFileSync(runtime.tool(tool),args,{env,cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
 function backend(kind,args,input){const spec=runtime.backend(kind,args);assert.equal(spec.command,path.join(resources,'backend','studio-backend.exe'));return execFileSync(spec.command,spec.args,{env:{...spec.env,TEMP:env.TEMP,TMP:env.TMP,TMPDIR:env.TMPDIR},cwd:root,windowsHide:true,encoding:'utf8',input,maxBuffer:32*1024*1024});}
 try{
  report.backendFingerprints={};for(const relative of ['backend\\studio-backend.exe','ffmpeg\\ffmpeg.exe','ffmpeg\\ffprobe.exe'])report.backendFingerprints[relative]=await sha(path.join(resources,relative));
  if(uiOnly){const value=process.argv.find(n=>n.startsWith('--backend-report='));assert.ok(value,'--ui-only requires --backend-report=<passed frozen media report>');const file=path.resolve(value.slice('--backend-report='.length)),previous=await json(file);assert.equal(previous.passed,true);assert.equal(previous.mode,'frozen-backend-only');assert.equal(previous.products.length,2);const fingerprints=await json(path.join(path.dirname(file),'backend-fingerprints.json'));assert.deepEqual(report.backendFingerprints,fingerprints,'reused media evidence must match this package binary and tools exactly');report.reusedMediaEvidence=file;}
  const fonts=await json(path.join(packageApp,'desktop/assets/fonts/manifest.json'));
  for(const font of fonts.fonts){const base=path.join(packageApp,'desktop/assets/fonts');assert.equal(await sha(path.join(base,font.file)),font.sha256);assert.equal(await sha(path.join(base,font.licenseFile)),font.licenseSha256);}
  const music=await json(path.join(packageApp,'desktop/assets/music/manifest-v2.json'));for(const track of music.tracks)assert.equal(await sha(path.join(packageApp,'desktop/assets/music',track.file)),track.sha256);assert.ok((await fs.stat(path.join(packageApp,'desktop/assets/music/CC0-V2.md'))).size>0);
  const fontFile=path.join(packageApp,'desktop/assets/fonts',fonts.fonts[0].file);
  const packagedBackend=path.join(resources,'backend','studio-backend.exe');
  let retiredFontRejected=false;
  try{execFileSync(packagedBackend,['font','--font',fontFile],{env:{...env,TEMP:env.TEMP,TMP:env.TMP,TMPDIR:env.TMPDIR},cwd:root,windowsHide:true,encoding:'utf8',input:'',maxBuffer:32*1024*1024});}
  catch(error){retiredFontRejected=error.status!==0&&/未知后台操作类型/.test(String(error.stderr||''));}
  assert.equal(retiredFontRejected,true,'retired packaged font action must be rejected');
  assert.ok((await fs.stat(path.join(resources,'ffmpeg/LICENSE'))).size>0);report.ffmpeg=command('ffmpeg',['-version']).split('\n')[0];report.ffprobe=command('ffprobe',['-version']).split('\n')[0];pass('包内冻结后台、媒体工具、字体资产与授权真实可读；退役font动作被拒绝',{backend:packagedBackend,ffmpeg:report.ffmpeg,fonts:fonts.fonts.length});
  // Copy archives into this executable's new profile; originals stay untouched.
  const archiveRoot=path.join(profile,'documents','短视频工作台','任务');await fs.mkdir(archiveRoot,{recursive:true});
  const multi=source.products.find(n=>n.count===4&&n.fps===30);assert.ok(multi);
  const copied=path.join(archiveRoot,multi.id);await fs.cp(multi.folder,copied,{recursive:true,errorOnExist:true});
  const originalHash=await sha(path.join(multi.folder,'meta.json'));
  if(!backendOnly){
  child=spawn(executable,[`--studio-profile-root=${profile}`,'--studio-headless','--inspect=0'],{env,cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
  exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({pid:child.pid,code,signal})));
  child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  const deadline=Date.now()+45000;let match;
  while(Date.now()<deadline){match=stderr.match(/Debugger listening on (ws:\/\/127\.0\.0\.1:\d+\/[^\s]+)/);if(match)break;if(child.exitCode!==null)throw Error('Owned packaged executable exited before main: '+child.exitCode);await sleep(100);}
  assert.ok(match,'owned packaged process must expose its own main inspector');remote=await connect(match[1]);
  async function evaluate(expression){const result=await remote.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.text+': '+result.exceptionDetails.exception?.description);return result.result?.value;}
  const moduleDeadline=Date.now()+20000;let moduleReady=false;
  while(Date.now()<moduleDeadline){try{moduleReady=await evaluate("(()=>{const get=process.getBuiltinModule('module').createRequire(process.execPath),e=get('electron');if(!e.app)return false;globalThis.__stage7electron=e;return true;})()");}catch{}if(moduleReady)break;await sleep(100);}assert.equal(moduleReady,true,'owned main inspector waits for Electron module bootstrap');
  async function renderer(expression){return evaluate(`__stage7electron.BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(${JSON.stringify(expression)},true)`);}
  const readyDeadline=Date.now()+45000;while(Date.now()<readyDeadline){if(await evaluate('__stage7electron.app.isReady() && __stage7electron.BrowserWindow.getAllWindows().length>0'))break;await sleep(100);}
  report.runtime=await evaluate(`(()=>{const e=__stage7electron,a=e.app;return{isPackaged:a.isPackaged,appPath:a.getAppPath(),resourcesPath:process.resourcesPath,paths:Object.fromEntries(['userData','documents','temp','sessionData','home'].map(k=>[k,a.getPath(k)])),menuRemoved:e.Menu.getApplicationMenu()===null,windows:e.BrowserWindow.getAllWindows().map(w=>({id:w.id,visible:w.isVisible(),muted:w.webContents.isAudioMuted(),menuVisible:w.isMenuBarVisible(),bounds:w.getBounds()}))};})()`);
  assert.equal(report.runtime.isPackaged,true);assert.equal(report.runtime.resourcesPath,resources);assert.equal(report.runtime.menuRemoved,true);for(const value of Object.values(report.runtime.paths))assert.ok(value.startsWith(profile+path.sep));assert.ok(report.runtime.windows.every(w=>!w.visible&&w.muted&&!w.menuVisible));
  // Hidden acceptance windows need the same renderer-clock setting as the
  // source UI harness. This affects only this process, never package files.
  await evaluate('__stage7electron.BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false);true');report.testInstrumentation={ownedHiddenWindowBackgroundThrottling:false};
  const uiDeadline=Date.now()+45000;while(Date.now()<uiDeadline){if(await renderer("!!document.querySelector('.home-primary-button:not(:disabled)')"))break;await sleep(100);}
  assert.equal(await renderer("!!document.querySelector('.task-home')"),true);pass('真实exe app.isPackaged=true，所有profile路径独立，原生菜单移除且窗口隐藏静音',report.runtime);
  const shot=async name=>{await renderer('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');const capture=await evaluate("(()=>{const w=__stage7electron.BrowserWindow.getAllWindows()[0],[width,height]=w.getContentSize();return w.webContents.capturePage({x:0,y:0,width,height},{stayHidden:true,stayAwake:true}).then(image=>({data:image.toPNG().toString('base64'),...image.getSize()}));})()");assert.ok(capture.width>=800&&capture.height>=600,'packaged capture must contain the complete hidden window');const file=path.join(root,name+'.png');await fs.writeFile(file,Buffer.from(capture.data,'base64'));report.screenshots.push({file,width:capture.width,height:capture.height,sha256:await sha(file)});};
  await shot('stage7-package-home');
  await renderer(`document.querySelector('[data-task-id="${multi.id}"] [aria-label^="打开任务"]').click();true`);
  const openDeadline=Date.now()+20000;while(Date.now()<openDeadline){if(await renderer("document.querySelector('.stage3-read-only video')?.readyState>=1"))break;await sleep(100);}
  assert.equal(await renderer("document.querySelector('.stage3-read-only video')?.readyState>=1"),true);
  const mediaDeadline=Date.now()+20000;while(Date.now()<mediaDeadline){if(await renderer("document.querySelector('.stage3-read-only video')?.readyState>=2"))break;await sleep(100);}
  assert.equal(await renderer("document.querySelector('.stage3-read-only video')?.readyState>=2"),true,'packaged video frame must load');
  report.playback=await renderer("(async()=>{const v=document.querySelector('.stage3-read-only video');const before=v.currentTime;await v.play();const deadline=performance.now()+5000;while(performance.now()<deadline&&v.currentTime<=before+.1)await new Promise(resolve=>setTimeout(resolve,100));const after=v.currentTime;v.pause();return{before,after,readyState:v.readyState,width:v.videoWidth,height:v.videoHeight};})()");assert.ok(report.playback.after>report.playback.before+.1,'actual packaged playback clock advances');
  assert.equal(await sha(path.join(multi.folder,'meta.json')),originalHash);assert.equal(await sha(path.join(copied,'meta.json')),originalHash);await shot('stage7-package-fast-open');pass('真实包首页读取隔离归档，视频实际时钟前进，原归档和副本meta哈希不变',report.playback);
  }
  for(const fps of uiOnly?[]:[30,60]){
   const product=source.products.find(n=>n.count===4&&n.fps===fps);assert.ok(product);const plan=await json(path.join(product.folder,'成片','render-plan.json'));
   const planFile=path.join(root,'frozen-plan-'+fps+'.json'),output=path.join(root,'frozen-'+fps);await fs.writeFile(planFile,JSON.stringify(plan));
   const facts=JSON.parse(backend('stage-media',['--probe',plan.stages[0].source.path]));assert.ok(facts.width>0);
   const raw=backend('stage-media',['--plan',planFile,'--output',output]);await fs.writeFile(path.join(root,'frozen-'+fps+'.stdout.log'),raw);
   const actual=await json(path.join(output,'report.json'));assert.equal(actual.fps,fps);assert.equal(actual.transitions.length,3);assert.equal(actual.total_samples,plan.totalSamples);
   const frames=JSON.parse(command('ffprobe',['-v','error','-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',path.join(output,'final.mp4')])).frames.map(n=>+n.best_effort_timestamp_time);assert.equal(frames.length,plan.totalFrames);assert.ok(frames.every((t,i)=>Math.abs(t-i/fps)<1.1e-6));
   const expected=Buffer.concat(await Promise.all(plan.stages.map(async stage=>pcm(await fs.readFile(stage.narration.pcmPath)))));assert.deepEqual(pcm(await fs.readFile(path.join(output,'voice.wav'))),expected);assert.equal(pcm(await fs.readFile(path.join(output,'mix.wav'))).length,plan.totalSamples*2);command('ffmpeg',['-nostdin','-v','error','-i',path.join(output,'final.mp4'),'-f','null','-']);assert.ok(frames.length/fps-plan.totalSamples/48000<=1/fps+1e-7);
   const coverOutput=path.join(root,'frozen-cover-'+fps);
   let retiredPlatformRejected=false;
   try{execFileSync(packagedBackend,['platform','--video',path.join(output,'final.mp4'),'--folder',coverOutput,'--font-file',fontFile],{env:{...env,TEMP:env.TEMP,TMP:env.TMP,TMPDIR:env.TMPDIR},cwd:root,windowsHide:true,encoding:'utf8',input:JSON.stringify({platform:'xiaohongshu',data:{cover_text:'退役封面',frame_seconds:0}}),maxBuffer:32*1024*1024});}
   catch(error){retiredPlatformRejected=error.status!==0&&/未知后台操作类型/.test(String(error.stderr||''));}
   assert.equal(retiredPlatformRejected,true,'retired packaged platform action must be rejected');
   assert.equal(await fs.stat(path.join(coverOutput,'平台素材')).then(()=>true,()=>false),false);
   const row={fps,output,frames:frames.length,samples:plan.totalSamples,tailSeconds:frames.length/fps-plan.totalSamples/48000,finalSha256:await sha(path.join(output,'final.mp4'))};report.products.push(row);pass('包内冻结后台真实四段三转场'+fps+'fps：逐帧PTS、完整PCM及解码通过；退役platform动作被拒绝',row);
  }
  assert.equal(await sha(path.join(multi.folder,'meta.json')),originalHash);report.passed=true;
 }catch(error){report.error=error.stack;throw error;}
 finally{
  if(remote){try{await remote.send('Runtime.evaluate',{expression:'setTimeout(()=>__stage7electron.app.quit(),50);true',returnByValue:true});}catch{}remote.close();}
  if(child){report.exit=await Promise.race([exited,sleep(15000).then(()=>null)]);if(!report.exit){child.kill();report.exit=await exited;report.forced=true;}}
  report.stdout=stdout;report.stderr=stderr;report.finished=new Date().toISOString();await fs.writeFile(path.join(root,'ui-stage7-package-report.json'),JSON.stringify(report,null,2));if(report.backendFingerprints)await fs.writeFile(path.join(root,'backend-fingerprints.json'),JSON.stringify(report.backendFingerprints,null,2));console.log(JSON.stringify({root,passed:!!report.passed,error:report.error,exit:report.exit}));
 }
 if(child){assert.equal(report.exit.code,0);assert.ok(!report.forced);}
}
if(require.main===module)main().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={main};
