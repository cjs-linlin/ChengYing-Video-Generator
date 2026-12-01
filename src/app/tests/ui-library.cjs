'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {startElectronUiHarness}=require('./helpers/electron-ui-harness.cjs');
const {clickButton,selectOption,cardAction}=require('./ui-templates.cjs');
const {templateDefaults}=require('../desktop/material-library.cjs');

async function main(){
 let ui=await startElectronUiHarness({width:1552,height:939});
 const report={root:ui.root,checks:[],screenshots:[]};
 const shot=async name=>report.screenshots.push(await ui.screenshot(name));
 const listReady=()=>ui.waitFor(()=>!!document.querySelector('.library-tabs')&&document.querySelector('.library')?.getAttribute('aria-busy')==='false');
 const library=async label=>{if(!await ui.evaluate(()=>!!document.querySelector('.library-tabs')))await clickButton(ui,'素材库',{selector:'aside button'});await listReady();if(label)await clickButton(ui,label,{selector:'.library-tabs button'});};
 const dialogsClosed=()=>ui.waitFor(()=>[...document.querySelectorAll('.el-overlay')].every(n=>!n.getClientRects().length));
 const save=async()=>{await clickButton(ui,'保存配置',{selector:'.library-heading button'});await listReady();};
 const cancel=async()=>{await clickButton(ui,'取消',{selector:'.library-heading button'});await listReady();};
 const values=()=>ui.evaluate(()=>window.studio.libraryList());
 const measure=()=>ui.evaluate(()=>{
  const rect=n=>n.getBoundingClientRect().toJSON(),rows=[...document.querySelectorAll('.editor-form-scroll .config-row')];
  return {width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,editor:document.querySelector('.editor-fields')&&rect(document.querySelector('.editor-fields')),preview:document.querySelector('.live-sample')&&rect(document.querySelector('.live-sample')),rows:rows.map(n=>({row:rect(n),label:rect(n.querySelector('.config-label')),control:rect(n.querySelector('.config-control'))})),save:[...document.querySelectorAll('.library-heading button')].find(n=>n.textContent.trim()==='保存配置')?.getBoundingClientRect().toJSON()};
 });
 try{
  await ui.waitFor(()=>!!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));await ui.resize(1536,900);
  await library('成套模板');assert.equal(await ui.evaluate(()=>document.querySelectorAll('.library-card').length),0);await shot('library-empty.png');
  const base=await values();
  for(const type of ['voice','subtitle','music','cover']){
   const original=base.configs.find(item=>item.type===type&&(type!=='music'||item.settings.enabled));
   for(let i=base.configs.filter(item=>item.type===type).length;i<9;i++){
    const settings=structuredClone(original.settings);if(type==='music'&&i===8)settings.speed=1.3;
    const result=await ui.evaluate(payload=>window.studio.librarySaveConfig(payload),{type,name:({voice:'配音演示',subtitle:'字幕方案',music:'音乐方案',cover:'封面样式'})[type]+' '+String(i+1).padStart(2,'0'),settings});assert.ok(!result.error,result.error);
   }
  }
  const enabledMusic=base.configs.find(item=>item.type==='music'&&item.settings.enabled);
  for(let i=0;i<9;i++){const settings=templateDefaults();settings.music=structuredClone(enabledMusic.settings);settings.videoAspect=i===0?'16:9':'9:16';const result=await ui.evaluate(payload=>window.studio.librarySaveTemplate(payload),{name:'成套方案 '+String(i+1).padStart(2,'0'),settings});assert.ok(!result.error,result.error);}
  const picture=path.join(ui.root,'fixtures','library-picture.png');await fs.copyFile(path.resolve(__dirname,'../../../design/assets/editor-reference-v2.png'),picture);
  for(let i=0;i<9;i++){await ui.queueOpenDialog(picture);const image=await ui.evaluate(category=>window.studio.libraryImportImage(category),i%2?'ip':'background');assert.ok(image.id,image.error);const renamed=await ui.evaluate(({id,name})=>window.studio.libraryRenameImage(id,name),{id:image.id,name:'图片素材 '+String(i+1).padStart(2,'0')});assert.ok(!renamed.error);}
  await clickButton(ui,'刷新素材库');await listReady();
  for(const label of ['成套模板','配音','字幕','背景音乐','封面','图片素材']){
   await library(label);assert.equal(await ui.evaluate(()=>document.querySelectorAll('.library-card').length),8,label+'每页8项');
   assert.equal(await ui.evaluate(()=>document.querySelector('.library-count').textContent),'9');
   const metrics=await ui.evaluate(()=>({width:innerWidth,height:innerHeight,pager:document.querySelector('[aria-label="素材分页"]').getBoundingClientRect().toJSON(),columns:getComputedStyle(document.querySelector('.library-grid')).gridTemplateColumns,card:getComputedStyle(document.querySelector('.library-card')),active:getComputedStyle(document.querySelector('.library-tabs .active')).backgroundColor}));
   assert.equal(metrics.columns.split(' ').length,4);assert.ok(Math.abs(metrics.pager.bottom-(metrics.height-24))<=1);assert.equal(metrics.active,'rgb(255, 242, 194)');
   await ui.click('[aria-label="素材分页"] [aria-label="第 2 页"]');assert.equal(await ui.evaluate(()=>document.querySelectorAll('.library-card').length),1);
   await ui.click('[aria-label="素材分页"] [aria-label="第 1 页"]');
  }
  await library('配音');await shot('library-voice-list.png');
  const voice=base.configs.find(item=>item.type==='voice');
  await ui.click(`[aria-label="试听：${voice.name}"]`);await ui.waitFor(()=>{const a=document.querySelector('.list-audio audio');return a?.readyState>=2&&!a.paused;});
  await ui.click('[aria-label="素材分页"] [aria-label="第 2 页"]');assert.equal(await ui.evaluate(()=>!!document.querySelector('.list-audio audio')),false);await ui.click('[aria-label="素材分页"] [aria-label="第 1 页"]');
  report.checks.push('六类均9项：4列、8/1分页、沉底24px；真实列表配音试听，切页停止；图片导入/重命名实际落库');

  await cardAction(ui,voice.name,'编辑');await ui.setInput('#config-name','');await clickButton(ui,'保存配置',{selector:'.library-heading button'});await ui.waitFor(()=>document.querySelector('.library-feedback')?.innerText.includes('请输入配置名称'));
  await ui.setInput('#config-name',base.configs.find(item=>item.type==='voice'&&item.id!==voice.id).name);await clickButton(ui,'保存配置',{selector:'.library-heading button'});await ui.waitFor(()=>!!document.querySelector('.library-feedback .el-alert--error')&&!!document.querySelector('.library-heading .el-button--primary:not(.is-loading)'));
  assert.equal((await values()).configs.find(item=>item.id===voice.id).name,voice.name);assert.equal(await ui.evaluate(()=>!!document.querySelector('.editor-fields')),true);await ui.setInput('#config-name','阶段2配音配置');
  await ui.evaluate(()=>document.querySelector('.voice-fields [role="slider"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',code:'ArrowRight',bubbles:true})));
  await clickButton(ui,'试听音色');await ui.waitFor(()=>{const a=document.querySelector('.sound-preview audio');return a?.readyState>=2&&!a.paused;});
  report.voiceLayout=await measure();assert.equal(report.voiceLayout.editor.top,report.voiceLayout.preview.top);assert.ok(Math.abs(report.voiceLayout.editor.bottom-report.voiceLayout.preview.bottom)<1);
  assert.ok(report.voiceLayout.rows.every(row=>Math.abs(row.row.height-44)<1));assert.ok(report.voiceLayout.rows.every(row=>Math.abs(row.control.right-report.voiceLayout.rows[0].control.right)<1));
  await shot('library-voice-editor.png');await save();let stored=(await values()).configs.find(item=>item.id===voice.id);assert.equal(stored.name,'阶段2配音配置');assert.equal(stored.settings.rate,1.05);
  await cardAction(ui,stored.name,'编辑');assert.equal(await ui.evaluate(()=>document.querySelector('#config-name').value),stored.name);
  await clickButton(ui,'另存为新配置');await ui.waitFor(()=>!!document.querySelector('.el-message-box input'));await ui.setInput('.el-message-box input','配音另存副本');await clickButton(ui,'另存',{selector:'.el-message-box button'});await listReady();await dialogsClosed();
  const copy=(await values()).configs.find(item=>item.name==='配音另存副本');assert.notEqual(copy.id,voice.id);assert.equal(copy.settings.rate,1.05);assert.equal((await values()).configs.find(item=>item.id===voice.id).name,'阶段2配音配置');
  report.checks.push('空名称/同名保存拒绝并保留编辑；真实配音试听/保存/重新打开/另存：原ID更新、副本独立，顶部操作栏、44px单列与等高预览');

  await library('字幕');const sub=(await values()).configs.find(item=>item.type==='subtitle');await cardAction(ui,sub.name,'编辑');await ui.setInput('#config-name','阶段2字幕样式');
  await selectOption(ui,'.subtitle-fields .config-row:has(#subtitle-color) .el-select','黄色');
  report.subtitleLayout=await measure();assert.equal(report.subtitleLayout.editor.top,report.subtitleLayout.preview.top);assert.ok(Math.abs(report.subtitleLayout.editor.bottom-report.subtitleLayout.preview.bottom)<1);
  assert.ok(report.subtitleLayout.rows.every(row=>Math.abs(row.row.height-44)<1));assert.ok(report.subtitleLayout.rows.every(row=>Math.abs(row.control.right-report.subtitleLayout.rows[0].control.right)<1));
  await shot('library-subtitle-editor.png');await save();assert.equal((await values()).configs.find(item=>item.id===sub.id).settings.color,'yellow');
  await cardAction(ui,'阶段2字幕样式','编辑');await ui.setInput('#config-name','未保存的名字');await clickButton(ui,'首页',{selector:'aside button'});await clickButton(ui,'继续编辑',{selector:'.el-message-box button'});await dialogsClosed();assert.equal(await ui.evaluate(()=>document.querySelector('#config-name').value),'未保存的名字');
  await clickButton(ui,'取消',{selector:'.library-heading button'});await clickButton(ui,'放弃修改',{selector:'.el-message-box button'});await dialogsClosed();await listReady();assert.equal((await values()).configs.find(item=>item.id===sub.id).name,'阶段2字幕样式');
  report.checks.push('字幕配置真实保存与预览；未保存离开可继续或放弃，不写入未保存内容');

  await library('背景音乐');await ui.click('[aria-label="素材分页"] [aria-label="第 2 页"]');const old=(await values()).configs.find(item=>item.type==='music'&&item.settings.speed===1.3);
  await cardAction(ui,old.name,'编辑');assert.match(await ui.evaluate(()=>document.querySelector('.legacy-speed').textContent),/1.30/);assert.equal(await ui.evaluate(()=>document.querySelectorAll('.music-fields [role="slider"]').length),1);
  await clickButton(ui,'试听音乐');await ui.waitFor(()=>{const a=document.querySelector('.sound-preview audio');return a?.readyState>=2&&!a.paused;});assert.equal(await ui.evaluate(()=>document.querySelector('.sound-preview audio').playbackRate),1.3);await save();assert.equal((await values()).configs.find(item=>item.id===old.id).settings.speed,1.3);
  await clickButton(ui,'新建背景音乐');assert.equal(await ui.evaluate(()=>!!document.querySelector('.legacy-speed')),false);await cancel();report.checks.push('旧音乐1.3x只读、试听和保存保留；新配置默认1x且无音乐倍速控件');

  await library('成套模板');const templates=(await values()).templates,first=templates[0],second=templates[1];
  const epoch=(await ui.evaluate(()=>window.studio.getDraftState())).draftEpoch;await cardAction(ui,first.name,'设为默认');await ui.waitFor(()=>!!document.querySelector('.default-mark'));assert.equal((await ui.evaluate(()=>window.studio.getDraftState())).draftEpoch,epoch);
  await ui.click(`[aria-label="试听模板：${first.name}"]`);await clickButton(ui,'配音试听',{selector:'.template-auditions button'});await ui.waitFor(()=>{const a=document.querySelector('.list-audio audio');return a?.readyState>=2&&!a.paused;});
  await clickButton(ui,'音乐试听',{selector:'.template-auditions button'});await ui.waitFor(()=>{const a=document.querySelector('.list-audio audio');return a?.readyState>=2&&!a.paused;});assert.equal(await ui.evaluate(()=>document.querySelector('.list-audio audio').volume),first.settings.music.volume);
  await clickButton(ui,'首页',{selector:'aside button'});await ui.waitFor(()=>!!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));await ui.click('.task-home-actions .home-primary-button');await ui.waitFor(()=>document.querySelector('.template-draft-notice')?.textContent.includes('成套方案 01'));
  await ui.setInput('.materials textarea','阶段2模板套用保留的口播稿');await ui.queueOpenDialog(ui.fixtures.source);await ui.click('.source-upload');await ui.waitFor(()=>!!document.querySelector('.source-file'));
  await library('成套模板');await cardAction(ui,second.name,'选用');await ui.waitFor("document.querySelector('.template-draft-notice')?.textContent.includes("+JSON.stringify(second.name)+")");assert.equal(await ui.evaluate(()=>document.querySelector('.materials textarea').value),'阶段2模板套用保留的口播稿');assert.ok(await ui.evaluate(()=>document.querySelector('.source-file').textContent.includes('示例视频')));
  report.checks.push('模板两路分别试听；设默认不改当前草稿、新增才应用；卡片选用真实套用并保留稿件和原片');

  await library('成套模板');await ui.click('[aria-label="素材分页"] [aria-label="末页"]');const last=templates.at(-1);await cardAction(ui,last.name,'删除');await clickButton(ui,'取消',{selector:'.el-message-box button'});await dialogsClosed();assert.equal((await values()).templates.length,9);
  await cardAction(ui,last.name,'删除');await clickButton(ui,'删除',{selector:'.el-message-box button'});await dialogsClosed();await ui.waitFor(()=>document.querySelectorAll('.library-card').length===8&&!!document.querySelector('[aria-label="素材分页"] [aria-label="第 1 页"][aria-current="page"]'));assert.equal((await values()).templates.length,8);
  await library('图片素材');await clickButton(ui,'背景图',{selector:'.image-filters button'});assert.equal(await ui.evaluate(()=>document.querySelector('.library-count').textContent),'5');await clickButton(ui,'IP 图片',{selector:'.image-filters button'});assert.equal(await ui.evaluate(()=>document.querySelector('.library-count').textContent),'4');
  const image=(await values()).images.find(item=>item.category==='ip');await ui.click(`[aria-label="预览：${image.name}"]`);await ui.waitFor(()=>!!document.querySelector('.image-preview-dialog img')&&document.querySelector('.image-preview-dialog img').naturalWidth>0);await ui.click('.image-preview-dialog .el-dialog__headerbtn');await dialogsClosed();
  const libraryDir=path.join(ui.root,'app-data','short-video-desktop','material-library'),disk=JSON.parse(await fs.readFile(path.join(libraryDir,'library.json'),'utf8'));
  const missing=path.resolve(libraryDir,'images',disk.images.find(item=>item.id===image.id).file);assert.ok(missing.startsWith(path.resolve(ui.root)+path.sep));await fs.unlink(missing);
  await clickButton(ui,'刷新素材库');await listReady();await ui.waitFor(()=>!!document.querySelector('.asset-unavailable'));
  assert.equal(await ui.evaluate(label=>[...document.querySelectorAll('button')].find(n=>n.getAttribute('aria-label')===label)?.disabled,'预览：'+image.name),true);
  report.checks.push('删除取消不变、9→8末页回退且刷新落库一致；图片分类/真实预览；受控图片文件缺失时提示并禁用预览');

  await library('字幕');await cardAction(ui,'阶段2字幕样式','编辑');report.small=[];
  for(const factor of [1.25,1.5]){await ui.zoom(factor);await ui.waitFor(`innerWidth===${Math.round(1536/factor)}`);const m=await measure();assert.ok(m.scrollWidth<=m.width);assert.ok(m.save.right<=m.width&&m.save.top>=0);assert.ok(Math.abs(m.editor.bottom-m.preview.bottom)<1);report.small.push({factor,...m});await shot('library-editor-zoom-'+(factor===1.25?'125':'150')+'.png');}
  await ui.zoom(1);await ui.resize(818,594);await ui.waitFor(()=>innerWidth<1000);const minimum=await measure();assert.ok(minimum.scrollWidth<=minimum.width);assert.ok(minimum.save.right<=minimum.width&&minimum.save.bottom<=minimum.height);report.minimum=minimum;await shot('library-editor-minimum.png');await cancel();await ui.resize(1536,900);
  report.firstExit=await ui.close();assert.equal(report.firstExit.code,0);ui=await startElectronUiHarness({root:report.root,width:1552,height:939});await ui.waitFor(()=>!!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));await ui.resize(1536,900);
  await library('配音');await cardAction(ui,'阶段2配音配置','编辑');assert.equal(await ui.evaluate(()=>document.querySelector('#config-name').value),'阶段2配音配置');assert.equal((await values()).configs.find(item=>item.id===voice.id).settings.rate,1.05);await cancel();
  report.checks.push('125%/150%实际页面缩放、最小窗口按钮可见和双栏等高；关闭并重开隔离桌面后配置仍可编辑');
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);
 }catch(error){report.error=error.stack;report.failureDom=await ui.evaluate(()=>document.body.innerText.slice(0,4500)).catch(()=>null);report.failureAudit=await ui.audit().catch(()=>null);await shot('library-failure.png').catch(()=>{});throw error;}
 finally{report.exit=await ui.close();report.logs=ui.logs();await fs.writeFile(path.join(report.root,'library-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:report.root,checks:report.checks,error:report.error,screenshots:report.screenshots.map(s=>s.file),exit:report.exit}));}
 assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
if(require.main===module)main().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={main};
