'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {startElectronUiHarness}=require('./helpers/electron-ui-harness.cjs');
const {SAMPLE_TEXT}=require('../desktop/core/sample-preview.cjs');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 const ui=await startElectronUiHarness({width:1300,height:900});const report={root:ui.root,checks:[],screenshots:[]};
 const frame=()=>ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const count=async()=>(await ui.audit()).backendCalls.filter(n=>n.kind==='narration').length;
 const shot=async name=>report.screenshots.push(await ui.screenshot(name));
 const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));
 const manifestList=async sub=>{const base=path.join(ui.root,'app-data','short-video-desktop',sub),rows=[];for(const name of await fs.readdir(base).catch(()=>[])){if(!/^[a-f0-9]{64}$/.test(name))continue;const file=path.join(base,name,'manifest.json');rows.push({folder:path.dirname(file),mtime:(await fs.stat(file)).mtimeMs,...await json(file)});}return rows.sort((a,b)=>b.mtime-a.mtime);};
 const play=async(mode='mix')=>{if(mode==='mix')await ui.clickByText('同步试听',{selector:'.stage5-panel-bottom button'});else await ui.click(`[aria-label="${mode==='voice'?'试听当前配音':'试听当前音乐'}"]`);await ui.waitFor(()=>document.querySelector('.stage6-audio-player audio')?.readyState>=2,{timeoutMs:65000,message:'sample WAV ready'});return(await manifestList('preview-cache'))[0];};
 const edit=async text=>{await ui.click('[aria-label="阶段1口播"]');await ui.setInput('.stage5-inline-input',text);await ui.evaluate(()=>document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));await frame();};
 const option=async(selector,label)=>{await ui.evaluate(s=>{const n=document.querySelector(s);(n.matches('.el-select')?n:n.closest('.el-select')).querySelector('.el-select__wrapper').click();},selector);await ui.clickByText(label,{selector:'.el-select-dropdown__item'});await frame();};
 const gain=async(label,direction,n)=>{for(let i=0;i<n;i++){await ui.evaluate((l,key)=>{const n=document.querySelector(`[role="slider"][aria-label="${l}"]`);n.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}));},label,direction);await frame();}};
 try{
  await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));await ui.click('.home-primary-button');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
  assert.equal(await ui.evaluate(()=>document.querySelector('.stage5-panel-bottom>.stage5-primary').disabled),false);
  const empty=await play();assert.equal(empty.report.sample_count,62400);assert.equal(await count(),1);let voices=await manifestList('narration-cache');assert.equal(voices.length,1);assert.equal(voices[0].request.text,SAMPLE_TEXT);
  assert.equal(await ui.evaluate(()=>document.querySelector('.stage5-narration-cell').textContent.includes('填写本段口播')),true);assert.equal(await ui.evaluate(()=>document.querySelectorAll('.stage5-video-cell.is-empty').length),1);await shot('sample-blank.png');report.checks.push('空白任务无视频/标签/口播也可播放固定示例，不写轨道');
  const text='这是实际任务口播，不要用于上方声音示例。';await edit(text);assert.ok(await ui.evaluate(()=>!!document.querySelector('.stage6-audio-player')));await play('voice');assert.equal(await count(),1);
  await ui.queueOpenDialog(ui.fixtures.music);await ui.click('[aria-label="导入背景音乐"]');await gain('配音音量','ArrowLeft',10);await gain('背景音乐音量','ArrowRight',10);
  const mixed=await play();assert.equal(mixed.report.voice_volume,.5);assert.equal(mixed.report.bgm_volume,.25);assert.equal(await count(),1);report.mixed=mixed.report;await shot('sample-music-mix.png');report.checks.push('修改轨道文案不改变示例；加入音乐/两路50%与25%增益真实生效，示例缓存不重TTS');
  await play('music');assert.equal(await count(),1);
  await option('[aria-label="配音音调"]','+2Hz');await play();assert.equal(await count(),2);voices=await manifestList('narration-cache');assert.ok(voices.every(row=>row.request.text===SAMPLE_TEXT));assert.ok(voices.some(row=>row.request.pitchHz===2));report.checks.push('独听音乐0新增TTS，音调变更只合成新示例，所有示例文本固定');
  await ui.clickByText('准备本段',{selector:'.stage6-voice-actions button'});await ui.waitFor(()=>/\d+\.\d+s/.test(document.querySelector('.stage5-narration-meta>span')?.textContent||''),{timeoutMs:65000});voices=await manifestList('narration-cache');assert.ok(voices.some(row=>row.request.text===text));assert.equal(await count(),3);assert.equal(await ui.evaluate(()=>document.querySelector('.stage5-narration-cell .stage5-inline-copy').textContent),text);report.checks.push('本段试听仍合成实际口播，原文保留且与示例缓存隔离');
  await fs.writeFile(path.join(ui.root,'stage-narration-control.json'),JSON.stringify({delaySeconds:3}));await option('[aria-label="配音音调"]','+3Hz');await ui.clickByText('同步试听',{selector:'.stage5-panel-bottom button'});await ui.waitFor(()=>!!document.querySelector('.stage6-preview-preparing'));await ui.clickByText('取消',{selector:'.stage6-preview-preparing button'});await sleep(800);assert.equal(await ui.evaluate(()=>!!document.querySelector('.stage6-audio-player')),false);assert.equal((await fs.readdir(path.join(ui.root,'app-data','short-video-desktop','narration-cache'))).some(n=>n.startsWith('.prepare-')),false);report.checks.push('取消在途示例无迟到播放，清理未完成合成目录');
  await ui.resize(840,650);await shot('sample-minimum.png');report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);report.passed=true;
 }catch(error){report.error=error.stack;try{report.body=await ui.evaluate(()=>document.body.innerText);report.audit=await ui.audit();await shot('sample-failure.png');}catch{}throw error;}
 finally{report.exit=await ui.close();await fs.writeFile(path.join(ui.root,'sample-audition-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:ui.root,passed:!!report.passed,checks:report.checks.length,error:report.error,exit:report.exit}));}
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
