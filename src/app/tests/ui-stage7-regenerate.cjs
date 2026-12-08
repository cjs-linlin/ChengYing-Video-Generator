'use strict';
// Own hidden desktop + production IPC/FFmpeg. Only TTS is an explicit fixture.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {startElectronUiHarness,appRoot}=require('./helpers/electron-ui-harness.cjs');
const {createRuntimeLocator}=require('../desktop/core/runtime-locator.cjs');
const json=async f=>JSON.parse(await fs.readFile(f,'utf8'));
const sha=async f=>createHash('sha256').update(await fs.readFile(f)).digest('hex');
async function main(){
 const root=path.join(__dirname,'.cache/stage7',randomUUID()),ui=await startElectronUiHarness({root,width:1300,height:900});
 const report={root,started:new Date().toISOString(),products:[],limitations:['真实IPC/归档/FFmpeg；TTS为明确离线fixture，非在线/听感证据。']};
 const frame=()=>ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const click=async(text,selector='button')=>{await ui.waitFor(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(n=>n.getClientRects().length&&!n.disabled&&n.textContent.trim().startsWith(${JSON.stringify(text)}))`);await ui.evaluate(`(()=>{const n=[...document.querySelectorAll(${JSON.stringify(selector)})].find(n=>n.getClientRects().length&&!n.disabled&&n.textContent.trim().startsWith(${JSON.stringify(text)}));n.click();return true;})()`);await frame();};
 const edit=async(field,value,i=1)=>{await ui.click(`[aria-label="阶段${i}${field}"]`);await ui.setInput('.stage5-inline-input',value);await ui.evaluate(()=>document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));await frame();};
 const toggle=async(label,on)=>{const checked=await ui.evaluate(label=>document.querySelector(`[aria-label="${label}"]`).checked,label);if(checked!==on)await ui.click(`[aria-label="${label}"]`);await frame();assert.equal(await ui.evaluate(label=>document.querySelector(`[aria-label="${label}"]`).checked,label),on,label);};
 async function generate(label,effects){
  await ui.click('.stage5-next');await ui.waitFor(()=>!!document.querySelector('.stage3-publish-settings'));await ui.setInput('#stage3-cover-title',label);
  if(process.argv.includes('--expect-publish-effects')){
   await ui.waitFor(()=>document.querySelector('.stage3-preview video')?.readyState>=2,{timeoutMs:180000});await frame();
   assert.equal(await ui.evaluate(()=>!!document.querySelector('.stage3-publish-subtitle,.stage3-publish-tag')),false,'preview burns effects once, without duplicate DOM overlay');
   const cache=path.join((await ui.audit()).paths.userData,'preview-cache'),entries=[];
   for(const key of await fs.readdir(cache)){if(!/^[a-f0-9]{64}$/.test(key))continue;const manifest=await json(path.join(cache,key,'manifest.json'));if(manifest.kind==='publish')entries.push({key,manifest});}
   entries.sort((a,b)=>b.manifest.created.localeCompare(a.manifest.created));const selected=entries[0],previewPlan=await json(path.join(cache,selected.key,'render-plan.json'));
   assert.equal(previewPlan.showTags,effects);assert.equal(!!selected.manifest.report.subtitle_events,effects);
   assert.ok(Math.abs(await ui.evaluate(()=>document.querySelector('.stage3-preview video').duration)-selected.manifest.report.total_samples/48000)<1/30+.001,'full muxed preview follows current narration, including restored sources');
   await ui.screenshot(effects?'publish-effects-on.png':'publish-effects-off.png');
  }
  await click('开始生成','.stage3-publish-settings button');
  await ui.waitFor(()=>!!document.querySelector('.stage3-result')&&!document.querySelector('.stage3-toolbar button:disabled'),{timeoutMs:180000});
  const tasks=(await ui.evaluate(()=>window.studio.listTasks())).items.sort((a,b)=>b.created.localeCompare(a.created));
  const settings=await ui.evaluate(()=>window.studio.getWorkspaceSettings()),folder=path.join(settings.archiveRoot,tasks[0].id),meta=await json(path.join(folder,'meta.json'));
  const plan=await json(path.join(folder,'成片/render-plan.json')),video=path.join(folder,'成片/final.mp4');
  const srt=await fs.readFile(path.join(folder,'成片/subtitle.srt'),'utf8').catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  const image=path.join(root,label+'.png'),runtime=createRuntimeLocator({appRoot});execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-ss','0.5','-i',video,'-frames:v','1',image],{windowsHide:true,stdio:'pipe'});
  const row={label,id:tasks[0].id,folder,subtitle:meta.settings.subtitle,showTags:meta.project.showTags,planSubtitle:plan.settings.subtitle,planShowTags:plan.showTags,voiceVolume:meta.settings.voiceVolume,musicVolume:meta.settings.volume,reportVoice:meta.report.voice_volume,reportMusic:meta.report.bgm_volume,srt,videoSha256:await sha(video),image,pcmSha256:await sha(path.join(folder,'成片/voice.wav'))};
  if(process.argv.includes('--high-gain')){assert.equal(row.voiceVolume,2);assert.equal(row.musicVolume,1);assert.equal(row.reportVoice,2);assert.equal(row.reportMusic,1);}
  report.products.push(row);console.log(JSON.stringify(row));return row;
 }
 try{
  await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));await ui.click('.home-primary-button');await ui.waitFor(()=>!!document.querySelector('.stage5-editor')&&!document.querySelector('.stage5-next')?.disabled);
  await edit('标签','准备阶段');await edit('口播','字幕随当前设置生成。');await ui.queueOpenDialog(ui.fixtures.source);await ui.click('[aria-label="播放阶段1视频"]');await ui.waitFor(()=>!document.querySelector('.stage5-video-cell.is-empty'));
  if(process.argv.includes('--two-stages')){
   const secondSource=path.join(root,'fixtures','second.mp4'),runtime=createRuntimeLocator({appRoot});execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-f','lavfi','-i','color=c=red:s=320x480:r=30:d=2.4','-c:v','libx264','-pix_fmt','yuv420p',secondSource],{windowsHide:true,stdio:'pipe'});
   await ui.click('[aria-label="新增阶段"]');await edit('标签','演示阶段',2);await edit('口播','第二阶段当前设置。',2);await ui.queueOpenDialog(secondSource);await ui.click('[aria-label="播放阶段2视频"]');await ui.waitFor(()=>!document.querySelector('.stage5-column.active .stage5-video-cell.is-empty'));
  }
  if(process.argv.includes('--high-gain')){
   await ui.queueOpenDialog(ui.fixtures.music);await ui.click('[aria-label="导入背景音乐"]');await ui.waitFor(()=>!document.querySelector('[aria-label="试听当前音乐"]')?.disabled);
   for(const label of ['配音音量','背景音乐音量'])await ui.evaluate(label=>{const e=document.querySelector(`[role="slider"][aria-label="${label}"]`);if(!e)throw Error('Missing slider '+label);e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'End',code:'End',bubbles:true}));},label);
   await frame();assert.equal(await ui.evaluate(()=>document.querySelector('[role="slider"][aria-label="配音音量"]').getAttribute('aria-valuenow')),'2');
  }
  await toggle('显示字幕',false);await toggle('显示阶段标签',false);const first=await generate('第一次关闭字幕标签',false);
  await ui.click('[aria-label="继续编辑"]');await ui.waitFor(()=>!!document.querySelector('.stage5-editor')&&!document.querySelector('.stage5-next')?.disabled);await toggle('显示字幕',true);await toggle('显示阶段标签',true);const second=await generate('第二次打开字幕标签',true);
  assert.equal(first.subtitle,false);assert.equal(first.showTags,false);assert.equal(first.srt,null);
  assert.equal(second.subtitle,true);assert.equal(second.showTags,true);assert.equal(second.planSubtitle,true);assert.equal(second.planShowTags,true);assert.ok(second.srt.includes('字幕随当前设置生成。'));assert.notEqual(second.videoSha256,first.videoSha256);assert.equal(second.pcmSha256,first.pcmSha256);
  const audit=await ui.assertIsolation();assert.equal(audit.backendCalls.filter(n=>n.kind==='narration').length,process.argv.includes('--two-stages')?2:1);assert.deepEqual(audit.errors,[]);report.passed=true;
 }catch(error){report.error=error.stack;report.body=await ui.evaluate(()=>document.body.innerText).catch(()=>null);throw error;}
 finally{report.exit=await ui.close();report.finished=new Date().toISOString();await fs.writeFile(path.join(root,'regenerate-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root,passed:!!report.passed,error:report.error,exit:report.exit}));}
 assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1});
