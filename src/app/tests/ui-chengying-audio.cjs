'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {startElectronUiHarness,appRoot}=require('./helpers/electron-ui-harness.cjs');
async function main(){
 const root=path.join(appRoot,'tests/.cache/stage7',randomUUID()),report={root,checks:[],limitations:['自有隐藏隔离窗口，离线配音fixture；音频真实变速另由媒体测试验证，未接管用户桌面或验证人工听感。']};
 const ui=await startElectronUiHarness({root,width:1300,height:900});
 const frame=()=>ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const speed=async(label,value)=>{await ui.click(`[aria-label="${label}"]`);await ui.clickByText(value===1&&label==='配音语速'?'标准 · 1.00×':value.toFixed(2)+'×',{selector:'.el-select-dropdown__item'});await frame();};
 try{
  await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));
  assert.equal(await ui.evaluate(()=>document.title),'成映');assert.equal(await ui.evaluate(()=>document.querySelector('.stage1-brand strong').textContent),'成映');assert.equal(await ui.evaluate(()=>document.querySelector('.stage1-brand small').textContent),'CHENGYING');
  report.checks.push('窗口、侧栏及英文品牌统一');await ui.screenshot('chengying-home-empty.png');
  await ui.click('.home-primary-button');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
  assert.equal(await ui.evaluate(()=>document.querySelector('[aria-label="显示阶段标签"]').getAttribute('aria-checked')),'false');
  report.checks.push('新工程阶段标签默认关闭');
  await speed('配音语速',16);
  await ui.queueOpenDialog(ui.fixtures.music);await ui.click('[aria-label="导入背景音乐"]');await ui.waitFor(()=>!document.querySelector('[aria-label="试听当前音乐"]')?.disabled);
  await speed('音乐播放速度',16);
  assert.ok(await ui.evaluate(()=>document.querySelector('[aria-label="音乐播放速度"]').closest('.el-select').textContent.includes('16.00×')));
  for(const label of ['配音音量','背景音乐音量'])await ui.evaluate(label=>{const slider=document.querySelector(`[role="slider"][aria-label="${label}"]`);if(!slider)throw new Error('slider missing '+label);slider.dispatchEvent(new KeyboardEvent('keydown',{key:'End',code:'End',bubbles:true}));},label);
  await frame();assert.equal(await ui.evaluate(()=>[...document.querySelectorAll('.stage6-gain small')].every(n=>n.textContent==='500%')),true);
  report.checks.push('真实下拉选择双16倍、键盘调整双500%，非直接写状态');
  await ui.screenshot('chengying-editor-500-16.png');
  report.geometry=await ui.evaluate(()=>[...document.querySelectorAll('.stage5-panel-scroll')].map(n=>({height:n.clientHeight,scrollHeight:n.scrollHeight})));
  if(process.argv.includes('--layout-only')){report.audit=await ui.assertIsolation();report.passed=true;return;}
  await ui.click('[aria-label="试听当前音乐"]');await ui.waitFor(()=>!!document.querySelector('.production-audio-player audio,.stage6-audio-player audio,audio[src]'),{timeoutMs:60000});
  await speed('配音语速',1);await speed('音乐播放速度',1);
  await ui.click('[aria-label="阶段1口播"]');await ui.setInput('.stage5-inline-input','成映任务入口验证。');await ui.evaluate(()=>document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
  await ui.queueOpenDialog(ui.fixtures.source);await ui.click('[aria-label="播放阶段1视频"]');await ui.waitFor(()=>!document.querySelector('.stage5-video-cell.is-empty'));
  await ui.click('.stage5-next');await ui.waitFor(()=>!!document.querySelector('.stage3-publish-settings'));
  await ui.setInput('#stage3-cover-title','成映入口验证');
  await ui.clickByText('开始生成');await ui.waitFor(()=>!!document.querySelector('.stage3-result'),{timeoutMs:180000,message:'generated task'});
  report.checks.push('新任务真实归档及成片完成');
  await ui.click('.stage1-navigation button');await ui.waitFor(()=>!!document.querySelector('.home-task-open:not(:disabled)'));
  await ui.screenshot('chengying-home-task.png');await ui.click('.home-task-open');await ui.waitFor(()=>!!document.querySelector('.stage3-read-only video'));
  report.checks.push('首页点击标题直接进入任务');
  await ui.click('.stage1-navigation button',1);await ui.waitFor(()=>!!document.querySelector('.library-tabs'));
  await ui.clickByText('背景音乐',{selector:'.library-tabs button'});await ui.waitFor(()=>!!document.querySelector('[aria-label^="编辑："]'));await ui.evaluate(()=>{const card=[...document.querySelectorAll('.library-card')].find(n=>!n.querySelector('.card-summary').textContent.includes('不使用背景音乐'));if(!card)throw new Error('enabled music preset missing');card.querySelector('[aria-label^="编辑："]').click();});await ui.waitFor(()=>!!document.querySelector('.music-fields'));
  await speed('音乐播放速度',16);await ui.evaluate(()=>document.querySelector('[role="slider"][aria-label="音乐音量"]').dispatchEvent(new KeyboardEvent('keydown',{key:'End',code:'End',bubbles:true})));await frame();
  await ui.clickByText('试听音乐');await ui.waitFor(()=>document.querySelector('.sound-preview audio')?.readyState>=2&&Number.isFinite(document.querySelector('.sound-preview audio').duration),{timeoutMs:60000});
  const music=await ui.evaluate(()=>{const a=document.querySelector('.sound-preview audio');return{duration:a.duration,rate:a.playbackRate,volume:a.volume};});assert.equal(music.duration,10);assert.equal(music.rate,1);assert.equal(music.volume,1);report.music=music;
  await ui.screenshot('chengying-music-editor.png');await ui.clickByText('保存配置',{selector:'.heading-actions button'});await ui.waitFor(()=>!!document.querySelector('.library-tabs'));await ui.evaluate(()=>{const card=[...document.querySelectorAll('.library-card')].find(n=>!n.querySelector('.card-summary').textContent.includes('不使用背景音乐'));if(!card)throw new Error('enabled music preset missing');card.querySelector('[aria-label^="编辑："]').click();});await ui.waitFor(()=>!!document.querySelector('.music-fields'));
  assert.ok(await ui.evaluate(()=>document.querySelector('.music-fields').textContent.includes('500%')&&document.querySelector('.music-fields').textContent.includes('16.00×')));report.checks.push('素材库500%/16倍真实试听及保存重开，播放文件已处理无需HTML高速静音');
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);report.passed=true;
 }catch(error){report.error=error.stack;report.body=await ui.evaluate(()=>document.body.innerText).catch(()=>null);await ui.screenshot('failure.png').catch(()=>{});report.audit=await ui.audit().catch(()=>null);throw error;}
 finally{report.exit=await ui.close();await fs.writeFile(path.join(root,'chengying-ui-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root,passed:!!report.passed,error:report.error,exit:report.exit}));}
}
main().catch(e=>{console.error(e.stack);process.exitCode=1;});
