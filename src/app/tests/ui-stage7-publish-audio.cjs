'use strict';
// Owned hidden Electron only. Deliberately silent originals; real FFmpeg and
// declared offline TTS fixture isolate publication playback from source audio.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {startElectronUiHarness,appRoot}=require('./helpers/electron-ui-harness.cjs');
const {createRuntimeLocator}=require('../desktop/core/runtime-locator.cjs');
async function main(){
 const root=path.join(appRoot,'tests/.cache/stage7',randomUUID()),report={root,started:new Date().toISOString(),checks:[],limitations:['TTS为公开短句离线fixture，自有隐藏静音窗口，非人工扬声器听感。']};
 const ui=await startElectronUiHarness({root,width:1300,height:900}),runtime=createRuntimeLocator({appRoot});
 const frame=()=>ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const edit=async(field,text,index=1)=>{await ui.click(`[aria-label="阶段${index}${field}"]`);await ui.setInput('.stage5-inline-input',text);await ui.evaluate(()=>document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));await frame();};
 try{
  const source=path.join(root,'fixtures','silent.mp4');execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-f','lavfi','-i','color=c=slateblue:s=320x480:r=30:d=7','-an','-c:v','libx264','-pix_fmt','yuv420p',source],{windowsHide:true});
  await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));await ui.click('.home-primary-button');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
  for(let index=1;index<=2;index++){
   if(index===2)await ui.click('[aria-label="新增阶段"]');
   await edit('标签',`预览第${index}段`,index);await edit('口播',index===1?'发布预览应该有真实配音。':'第二段也应连续播放。',index);
   await ui.queueOpenDialog(source);await ui.click(`[aria-label="播放阶段${index}视频"]`);await ui.waitFor(()=>!document.querySelector('.stage5-column.active .stage5-video-cell.is-empty'));
  }
  await ui.queueOpenDialog(ui.fixtures.music);await ui.click('[aria-label="导入背景音乐"]');await ui.waitFor(()=>!document.querySelector('[aria-label="试听当前音乐"]')?.disabled);
  await ui.click('.stage5-next');await ui.waitFor(()=>!!document.querySelector('.stage3-publish-settings'));
  await ui.waitFor(()=>document.querySelector('.stage3-preview video')?.readyState>=2,{timeoutMs:180000,message:'publish audio/video preview'});
  const facts=await ui.evaluate(()=>{const v=document.querySelector('.stage3-preview video');return {src:v.currentSrc,duration:v.duration,muted:v.muted,volume:v.volume};});report.video=facts;
  assert.ok(facts.duration<4,'publication must follow 2.6s narration, not the 7s silent source');
  assert.equal(facts.muted,false);assert.ok(facts.volume>0);
  // Source harness uses its own userData path; derive it from its audited paths.
  const audit=await ui.audit();report.paths=audit.paths;
  const userData=audit.paths.userData || Object.values(audit.paths).find(v=>typeof v==='string'&&v.endsWith('app-data'));
  const cache=path.join(userData,'preview-cache'),entries=[];
  for(const key of await fs.readdir(cache)){if(!/^[a-f0-9]{64}$/.test(key))continue;const folder=path.join(cache,key),m=JSON.parse(await fs.readFile(path.join(folder,'manifest.json'),'utf8'));if(m.kind==='publish')entries.push({folder,manifest:m});}
  assert.equal(entries.length,1);const {folder,manifest}=entries[0],file=path.join(folder,'final.mp4');
  const probe=JSON.parse(execFileSync(runtime.tool('ffprobe'),['-v','error','-show_streams','-show_format','-of','json',file],{windowsHide:true,encoding:'utf8'}));
  assert.ok(probe.streams.some(s=>s.codec_type==='audio'));assert.ok(probe.streams.some(s=>s.codec_type==='video'));
  const pcm=execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-i',file,'-map','0:a:0','-f','s16le','-ac','1','-ar','48000','pipe:1'],{windowsHide:true,maxBuffer:20*1024*1024});
  let energy=0;for(let i=0;i<pcm.length;i+=2)energy+=(pcm.readInt16LE(i)/32768)**2;
  const rms=Math.sqrt(energy/(pcm.length/2));assert.ok(rms>.001,'actual publication MP4 must contain audible PCM');
  assert.equal(manifest.report.voice_volume,1);assert.ok(manifest.report.bgm_volume>0);assert.ok(manifest.report.subtitle_events>=2);
  assert.ok(Math.abs(facts.duration-manifest.report.total_samples/48000)<1/30+.001);
  report.preview={folder,rms,sampleCount:manifest.report.total_samples,report:manifest.report};report.checks.push('无声原片生成含真实稿件/BGM/字幕标签的整段预览，时长遵循配音');
  await ui.evaluate(async()=>{const v=document.querySelector('.stage3-preview video');v.currentTime=.2;await v.play();});
  await new Promise(r=>setTimeout(r,450));const played=await ui.evaluate(()=>document.querySelector('.stage3-preview video').currentTime);assert.ok(played>.4);
  await ui.evaluate(()=>document.querySelector('.stage3-preview video').pause());const paused=await ui.evaluate(()=>document.querySelector('.stage3-preview video').currentTime);await new Promise(r=>setTimeout(r,200));assert.ok(Math.abs(await ui.evaluate(()=>document.querySelector('.stage3-preview video').currentTime)-paused)<.02);
  report.checks.push('播放器未静音且播放时钟前进，暂停停止');
  await ui.evaluate(async()=>{const v=document.querySelector('.stage3-preview video');v.currentTime=2;await new Promise(r=>v.addEventListener('seeked',r,{once:true}));});
  await ui.clickByText('选当前帧');await frame();
  assert.ok((await ui.evaluate(()=>document.querySelector('#stage3-original-time')?.value))?.startsWith('3.77'),'selected preview frame maps to stage2 original seconds');
  report.checks.push('整段预览2秒映射为第二阶段原片3.77秒，保持原片封面语义');
  await ui.screenshot('publish-audio.png');report.screenshot=path.join(root,'screenshots','publish-audio.png');
  await ui.evaluate(()=>{window.__realEncodeProgress=[];window.__visibleEncodeProgress=[];window.studio.onProgress(value=>window.__realEncodeProgress.push(value));window.__progressObserver=new MutationObserver(()=>{const text=document.querySelector('.archive-feedback')?.textContent||'';if(text)window.__visibleEncodeProgress.push(text);});window.__progressObserver.observe(document.body,{subtree:true,childList:true,characterData:true});});
  await ui.setInput('#stage3-cover-title','发布声音回归');await ui.clickByText('开始生成',{selector:'.stage3-publish-settings button'});
  await ui.waitFor(()=>!!document.querySelector('.stage3-result'),{timeoutMs:180000,message:'production after publication preview'});
  const encodeProgress=await ui.evaluate(()=>window.__realEncodeProgress);assert.ok(encodeProgress.some(value=>/画面编码.*\d+\/\d+ 帧/.test(value)));assert.ok(encodeProgress.some(value=>value.includes('核验音轨')));
  const visibleProgress=await ui.evaluate(()=>{window.__progressObserver.disconnect();return window.__visibleEncodeProgress;});assert.ok(visibleProgress.some(value=>/画面编码.*\d+\/\d+ 帧/.test(value)),'actual UI must display encoder progress, not only receive IPC');
  report.encodingProgress=encodeProgress;report.visibleEncodingProgress=visibleProgress;report.checks.push('预览后正式任务能取消预览并生成成功，界面显示真实帧数/核验反馈');
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.backendCalls.filter(n=>n.kind==='narration').length,2);report.passed=true;
 }catch(error){report.error=error.stack;report.body=await ui.evaluate(()=>document.body.innerText).catch(()=>null);throw error;}
 finally{report.exit=await ui.close();report.finished=new Date().toISOString();await fs.writeFile(path.join(root,'publish-audio-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root,passed:!!report.passed,error:report.error,exit:report.exit}));}
 assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1;});
