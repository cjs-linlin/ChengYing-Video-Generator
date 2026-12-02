'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {startElectronUiHarness}=require('./helpers/electron-ui-harness.cjs');
const {clickButton,cardAction,selectOption}=require('./ui-templates.cjs');
const {templateDefaults}=require('../desktop/material-library.cjs');
async function main(){
 const ui=await startElectronUiHarness({width:1552,height:939,trashMode:'relocate'}),report={root:ui.root,checks:[],screenshots:[],layouts:[]};
 const click=(text,selector)=>clickButton(ui,text,{selector:selector||'button'});
 const frames=()=>ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const shot=async name=>{await frames();report.screenshots.push(await ui.screenshot(name));};
 const pass=text=>{report.checks.push(text);console.log('PASS '+text);};
 const toast=text=>ui.waitFor('Array.from(document.querySelectorAll(".studio-toast")).some(n=>n.textContent.includes('+JSON.stringify(text)+'))');
 const clearToasts=()=>ui.waitFor(()=>{const nodes=[...document.querySelectorAll('.studio-toast')];for(const node of nodes){node.getBoundingClientRect();getComputedStyle(node).opacity;}return nodes.length===0;},{timeoutMs:5000,message:'Toast2.5秒自动消失并清理'});
 const libraryReady=()=>ui.waitFor(()=>!!document.querySelector('.library-tabs')&&document.querySelector('.library')?.getAttribute('aria-busy')==='false');
 const list=async label=>{if(!await ui.evaluate(()=>!!document.querySelector('.library-tabs')))await click('素材库','aside button');await libraryReady();await click(label,'.library-tabs button');await frames();};
 const values=()=>ui.evaluate(()=>window.studio.libraryList());
 const rect=selector=>ui.evaluate(s=>document.querySelector(s).getBoundingClientRect().toJSON(),selector);
 const noBars=async()=>assert.equal(await ui.evaluate(()=>document.querySelectorAll('.library-feedback,.stage3-feedback,.storage-message,.task-home-error,.task-home-warning,.creation-feedback,.template-draft-notice,.source-notice,.el-alert').length),0);
 async function layout(label){const m=await ui.evaluate(()=>{const r=n=>n.getBoundingClientRect().toJSON(),grid=document.querySelector('.library-grid');return {width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,grid:r(grid),rows:getComputedStyle(grid).gridTemplateRows.split(' ').map(parseFloat),columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,pager:r(document.querySelector('[aria-label="素材分页"]')),cards:[...document.querySelectorAll('.library-card')].map(r)};});assert.ok(m.scroll<=m.width+1);assert.ok(Math.abs(m.pager.bottom-(m.height-(m.width<=1100?16:24)))<2);assert.ok(m.cards.every(c=>Math.abs(c.height-m.rows[0])<1));assert.ok(Math.abs(m.cards[0].top-m.grid.top)<1);if(m.width>1100)assert.ok(m.cards[0].height<m.grid.height*.65);report.layouts.push({label,...m});return m;}
 try{
  await ui.waitFor(()=>!!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));await ui.resize(1536,900);await ui.waitFor(()=>innerWidth===1536&&innerHeight===900);
  await list('成套模板');for(let i=0;i<4;i++){const result=await ui.evaluate(p=>window.studio.librarySaveTemplate(p),{name:'两行高度模板 '+i,settings:templateDefaults()});assert.ok(result.item?.id,result.error);}
  const image=path.join(ui.root,'fixtures','polish-image.png');await fs.copyFile(path.resolve(__dirname,'../../../design/assets/editor-reference-v2.png'),image);
  for(let i=0;i<4;i++){await ui.queueOpenDialog(image);const p=await ui.evaluate(()=>window.studio.libraryImportImage('background'));assert.ok(p.id,p.error);await ui.evaluate(({id,name})=>window.studio.libraryRenameImage(id,name),{id:p.id,name:'样例背景 '+i});}
  await click('刷新素材库');await libraryReady();
  for(const name of ['成套模板','配音','字幕','背景音乐','封面','图片素材']){await list(name);assert.equal(await ui.evaluate(()=>document.querySelectorAll('.library-card').length),4);await layout(name+'-four');await noBars();}
  await list('配音');await shot('polish-library-four.png');const voice=(await values()).configs.find(x=>x.type==='voice');
  await cardAction(ui,voice.name,'编辑');await ui.setInput('#config-name','');await click('保存配置','.library-heading button');await toast('请输入配置名称');await shot('polish-validation-toast.png');await clearToasts();
  await click('保存配置','.library-heading button');await toast('请输入配置名称');await clearToasts();
  await ui.setInput('#config-name','界面修复保存验证');await click('保存配置','.library-heading button');await libraryReady();await toast('已保存');assert.ok((await values()).configs.some(x=>x.id===voice.id&&x.name==='界面修复保存验证'));await noBars();
  const before=await rect('.library-grid');await clearToasts();assert.deepEqual(await rect('.library-grid'),before);
  pass('六类4项保持两行常规高度、靠上及分页沉底；空名称重复校验均Toast；保存真实落库，提示不挤压网格');
  await list('图片素材');for(let i=0;i<2;i++){const upload=path.join(ui.root,'fixtures','连续上传-'+i+'.png');await fs.copyFile(image,upload);await ui.queueOpenDialog(upload);await click('上传背景图','.library-heading button');await toast('图片已上传');await clearToasts();}assert.equal((await values()).images.length,6);
  pass('连续两次同文上传反馈都可见并自动消失，图片实际写入隔离素材库');
  await list('配音');for(let i=0;i<5;i++){const p=await ui.evaluate(p=>window.studio.librarySaveConfig(p),{type:'voice',name:'分页配音 '+i,settings:voice.settings});assert.ok(p.id,p.error);}await click('刷新素材库');await libraryReady();assert.equal(await ui.evaluate(()=>document.querySelectorAll('.library-card').length),8);const full=await layout('voice-eight');
  await ui.click('[aria-label="素材分页"] [aria-label="第 2 页"]');assert.equal(await ui.evaluate(()=>document.querySelectorAll('.library-card').length),1);const last=await layout('voice-one');assert.ok(Math.abs(full.cards[0].height-last.cards[0].height)<1);await shot('polish-library-last-page.png');
  for(const [label,w,h,z]of [['minimum',818,594,1],['125',1536,900,1.25],['150',1536,900,1.5]]){await ui.zoom(1);await ui.resize(w,h);if(label==='minimum')await ui.waitFor(()=>innerWidth<900);else await ui.waitFor(()=>innerWidth===1536&&innerHeight===900);if(z!==1){await ui.zoom(z);await ui.waitFor('innerWidth==='+Math.round(w/z)+'&&innerHeight==='+Math.round(h/z));}await frames();await layout('last-'+label);await shot('polish-library-'+label+'.png');}
  await ui.zoom(1);await ui.resize(1536,900);await ui.waitFor(()=>innerWidth===1536&&innerHeight===900);
  pass('8项与末页1项卡高相同，最小窗口/125%/150%缩放无横向溢出，分页可达');
  await click('设置','aside button');await ui.waitFor(()=>!!document.querySelector('.storage-panel'));await clearToasts();const storage=await rect('.storage-panel');
  for(let i=0;i<2;i++){await click('保存设置','.storage-toolbar button');await toast('设置已保存');assert.deepEqual(await rect('.storage-panel'),storage);assert.equal(await ui.evaluate(()=>getComputedStyle(document.querySelector('.studio-toast')).position),'fixed');if(!i)await shot('polish-settings-toast.png');await clearToasts();assert.deepEqual(await rect('.storage-panel'),storage);}await noBars();
  pass('设置连续保存均显示顶部固定Toast、2.5秒自动消失，前中后设置卡片坐标严格不变');
  await click('首页','aside button');await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));await ui.click('.home-primary-button');await ui.waitFor(()=>!!document.querySelector('.source-upload:not(:disabled)'));
  await ui.setInput('#creation-script','界面修复隔离任务。用于验证保存封面、提示和回收。');await ui.queueOpenDialog(ui.fixtures.source);await ui.click('.source-upload');await ui.waitFor(()=>!!document.querySelector('.source-file'));await ui.setInput('#creation-cover','界面修复验证');await ui.click('.generate-button');await ui.waitFor(()=>!!document.querySelector('.stage3-publish'));await click('开始生成','.stage3-footer button');await ui.waitFor(()=>!!document.querySelector('.stage3-result')&&!document.querySelector('.stage3-toolbar button:disabled'),{timeoutMs:90000,message:'隔离任务生成与三平台封面'});
  const resultTask=(await ui.evaluate(()=>window.studio.listTasks())).items[0];const audit=await ui.audit(),taskFolder=path.join(audit.paths.documents,'短视频工作台','任务',resultTask.id);await clearToasts();await noBars();assert.equal(await ui.evaluate(()=>document.querySelectorAll('.archive-feedback').length),0);
  await click('编辑封面');await ui.waitFor(()=>!!document.querySelector('.stage3-cover-editor'));await ui.waitFor(()=>!!document.querySelector('.config-row:has(#stage3-edit-style) .el-select__wrapper'));
  const style=(await values()).configs.find(x=>x.type==='cover');const workspace=await rect('.stage3-workspace');await selectOption(ui,'.config-row:has(#stage3-edit-style) .el-select',style.name);await toast('已应用封面样式');assert.deepEqual(await rect('.stage3-workspace'),workspace);await shot('polish-cover-toast.png');await clearToasts();assert.deepEqual(await rect('.stage3-workspace'),workspace);await noBars();await click('保存封面','.stage3-toolbar button');await ui.waitFor(()=>!!document.querySelector('.stage3-result'));await toast('封面已保存');await clearToasts();
  pass('真实隔离生成MP4和三平台封面；归档终态不占位，套用封面样式Toast不移动两栏，保存后真实返回成品');
  const exported=path.join(ui.root,'polish-export');await fs.mkdir(exported);await ui.queueOpenDialog(exported);await click('导出视频与全部封面');await toast('已导出');await clearToasts();const bundles=await fs.readdir(exported);assert.equal(bundles.length,1);const product=path.join(exported,bundles[0],'成片.mp4');assert.ok((await fs.stat(product)).size>0);
  await ui.click('[aria-label="返回任务"]');await ui.waitFor(()=>!!document.querySelector('.home-task-card [aria-label^="删除"]:not(:disabled)'));await ui.click('.home-task-card [aria-label^="删除"]');await ui.waitFor(()=>!!document.querySelector('.el-message-box'));const prompt=await ui.evaluate(()=>document.querySelector('.el-message-box__message').textContent);assert.ok(prompt.includes('任务归档移入回收站，并保留原视频与已导出文件'));assert.ok(prompt.length<110);await shot('polish-delete-confirm.png');await click('取消','.el-message-box button');await ui.waitFor(()=>[...document.querySelectorAll('.el-overlay')].every(n=>!n.getClientRects().length));assert.ok(await fs.stat(taskFolder));
  await ui.click('.home-task-card [aria-label^="删除"]');await click('移入回收站','.el-message-box button');await ui.waitFor('window.studio.listTasks().then(result=>!result.items.some(x=>x.id==='+JSON.stringify(resultTask.id)+'))');await assert.rejects(fs.stat(taskFolder),{code:'ENOENT'});assert.ok(await fs.stat(ui.fixtures.source));assert.ok(await fs.stat(product));
  pass('简短删除确认：取消不动文件，确认清理隔离归档，原位置原片与独立导出文件均保留');
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);
 }catch(e){report.error=e.stack;try{report.failureDom=await ui.evaluate(()=>document.body.innerText);report.toastDebug=await ui.evaluate(()=>[...document.querySelectorAll('.studio-toast')].map(n=>({html:n.outerHTML,display:getComputedStyle(n).display,opacity:getComputedStyle(n).opacity,transition:getComputedStyle(n).transition})));report.screenshots.push(await ui.screenshot('polish-failure.png'));report.failureAudit=await ui.audit();}catch{}throw e;}
 finally{report.exit=await ui.close();await fs.writeFile(path.join(ui.root,'ui-feedback-polish-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:ui.root,checks:report.checks.length,exit:report.exit,error:report.error}));}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});module.exports={main};
