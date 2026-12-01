const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { startElectronUiHarness } = require('./helpers/electron-ui-harness.cjs');

async function clickButton(ui,text,options={}) {
  const selector=options.selector||'button,[role="button"]';
  await ui.waitFor('Array.from(document.querySelectorAll('+JSON.stringify(selector)+')).some(node=>(node.textContent.replace(/\\s+/g," ").trim()==='+JSON.stringify(text)+'||node.getAttribute("aria-label")==='+JSON.stringify(text)+')&&!node.matches(":disabled")&&node.getClientRects().length)',{message:'可操作控件：'+text});
  return ui.evaluate((selector,text)=>{const nodes=[...document.querySelectorAll(selector)].filter(n=>n.getClientRects().length&&!n.matches(':disabled'));const found=nodes.find(n=>n.textContent.replace(/\s+/g,' ').trim()===text||n.getAttribute('aria-label')===text);if(!found)throw Error('Control unavailable: '+text);found.scrollIntoView({block:'nearest'});found.click();return true;},selector,text);
}
async function selectOption(ui,selector,label){await ui.click(selector+' .el-select__wrapper');await clickButton(ui,label,{selector:'.el-select-dropdown__item'});}
async function cardAction(ui,name,action){
  const prefix={'设为默认':'设为默认模板：','取消默认':'取消默认模板：','选用':'选用：','编辑':'编辑：','删除':'删除：','重命名':'重命名：'}[action]||action+'：';
  const label=prefix+name;
  await ui.waitFor('Array.from(document.querySelectorAll(".library-card button")).some(n=>n.getAttribute("aria-label")==='+JSON.stringify(label)+'&&!n.disabled)',{message:'卡片图标：'+label});
  return ui.evaluate(label=>{const n=[...document.querySelectorAll('.library-card button')].find(n=>n.getAttribute('aria-label')===label);n.click();return true;},label);
}
async function ready(ui) {
  await ui.waitFor(()=>!!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)')||!!document.querySelector('#template-picker'));
  if(await ui.evaluate(()=>!!document.querySelector('.task-home')))await ui.click('.task-home-actions .home-primary-button');
  await ui.waitFor(() => [...document.querySelectorAll('button')].some(node => node.textContent.trim()==='新建空白任务' && !node.disabled) && !document.body.innerText.includes('正在准备空白任务…'), { message:'显式新建后空白草稿初始化完成' });
}
async function aspect(ui) { return ui.evaluate(() => document.querySelector('.aspect-setting .el-select')?.textContent.replace(/\s+/g,'') || ''); }
async function backCreate(ui) {
  await clickButton(ui,'首页',{selector:'aside button'});
  await ui.waitFor(()=>!!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));
  await ui.click('.task-home-actions .home-primary-button');
  await clickButton(ui,'继续编辑',{selector:'.el-message-box button'});
  await ui.waitFor(()=>!!document.querySelector('#template-picker')&&[...document.querySelectorAll('.el-overlay')].every(n=>!n.getClientRects().length));
}
async function creationLayout(ui) {
  const result=await ui.evaluate(()=>({fields:[...document.querySelectorAll('.config-field')].map(node=>({box:node.getBoundingClientRect().toJSON(),children:[...node.children].map(child=>child.getBoundingClientRect().toJSON())})),actions:document.querySelector('.config-actions').getBoundingClientRect().toJSON(),card:document.querySelector('.configuration-card').getBoundingClientRect().toJSON(),width:innerWidth,scroll:document.documentElement.scrollWidth}));
  assert.equal(result.fields.length,4); assert.ok(result.scroll<=result.width+1,'创建页无水平溢出');
  for(const {box,children} of result.fields) { assert.ok(box.height>=40,'配置卡不能被压缩'); for(const child of children) assert.ok(child.top>=box.top-1&&child.bottom<=box.bottom+1,'配置控件应留在卡片内'); }
  assert.ok(result.fields[0].box.bottom<=result.fields[2].box.top&&result.fields[1].box.bottom<=result.fields[3].box.top,'配置两行不重叠');
  assert.ok(result.actions.top>=Math.max(...result.fields.map(item=>item.box.bottom))&&result.actions.bottom<=result.card.bottom,'管理入口不能与配置卡重叠');
  return result;
}
async function main() {
  let ui=await startElectronUiHarness();
  const report={root:ui.root,checks:[],screenshots:[]};
  try {
    await ready(ui); const base=await ui.evaluate(()=>window.studio.libraryList());
    assert.equal(base.version,2);
    await clickButton(ui, '素材库',{selector:'aside button'});
    await clickButton(ui, '成套模板',{selector:'.library-tabs button'});
    await clickButton(ui, '新建成套模板'); await ui.setInput('#template-name','日常整套');
    await ui.evaluate(()=>document.querySelector('.config-fields [role="slider"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',code:'ArrowRight',bubbles:true})));
    await clickButton(ui, '试听音色');
    await ui.waitFor(()=>{const a=document.querySelector('.sound-preview audio');return a?.readyState>=2&&!a.paused;},{timeoutMs:20000,message:'模板配音独立试听'});
    report.screenshots.push(await ui.screenshot('template-voice.png'));
    await clickButton(ui, '字幕',{selector:'.template-sections button'});
    const subtitle=base.configs.find(item=>item.type==='subtitle'&&item.settings.enabled&&item.settings.color==='yellow');
    await selectOption(ui,'.preset-copy .el-select',subtitle.name);
    assert.ok(await ui.evaluate(()=>!!document.querySelector('.sample-subtitle')));
    report.screenshots.push(await ui.screenshot('template-subtitle.png'));
    await clickButton(ui, '背景音乐',{selector:'.template-sections button'});
    const music=base.configs.find(item=>item.type==='music'&&item.settings.enabled);
    await selectOption(ui,'.preset-copy .el-select',music.name); await clickButton(ui, '试听音乐');
    await ui.waitFor(()=>{const a=document.querySelector('.sound-preview audio');return a?.readyState>=2&&!a.paused;},{message:'模板BGM独立试听'});
    const playback=await ui.evaluate(()=>{const a=document.querySelector('.sound-preview audio');return{volume:a.volume,rate:a.playbackRate}});
    assert.equal(playback.rate,music.settings.speed); assert.ok(Math.abs(playback.volume-music.settings.volume)<.001);
    report.screenshots.push(await ui.screenshot('template-music.png'));
    await clickButton(ui, '封面样式',{selector:'.template-sections button'});
    const cover=base.configs.find(item=>item.type==='cover'&&item.settings.titleWeight==='bold');
    await selectOption(ui,'.preset-copy .el-select',cover.name);
    report.screenshots.push(await ui.screenshot('template-cover.png'));
    await clickButton(ui, '视频比例',{selector:'.template-sections button'});
    await selectOption(ui,'.aspect-fields .el-select','16:9');
    report.screenshots.push(await ui.screenshot('template-aspect.png'));
    await clickButton(ui, '保存模板'); await ui.waitFor(()=>!document.querySelector('.template-editor'));
    let list=await ui.evaluate(()=>window.studio.libraryList()),first=list.templates.find(item=>item.name==='日常整套');
    assert.ok(first); assert.equal(first.revision,1); assert.equal(first.settings.videoAspect,'16:9');
    assert.equal(first.settings.voice.rate,1.05); assert.equal(first.settings.subtitle.color,'yellow'); assert.equal(first.settings.music.enabled,true); assert.equal(first.settings.cover.titleWeight,'bold');
    const persistedConfigs=items=>items.map(({previewUrl,...item})=>item);
    assert.deepEqual(persistedConfigs(list.configs),persistedConfigs(base.configs),'编辑模板不能修改来源预设');
    await cardAction(ui,'日常整套','设为默认'); await ui.waitFor(()=>document.querySelector('.default-mark')?.getAttribute('aria-pressed')==='true');
    report.screenshots.push(await ui.screenshot('template-list-default.png'));
    await backCreate(ui); assert.ok((await aspect(ui)).includes('9:16'),'设默认/返回创建页不能覆盖当前草稿');
    await clickButton(ui, '新建空白任务'); await ui.waitFor(()=>document.querySelector('.template-draft-notice')?.textContent.includes('日常整套'));
    assert.ok((await aspect(ui)).includes('16:9'));
    await ui.setInput('.materials textarea','这份稿件必须保留');
    await ui.queueOpenDialog(ui.fixtures.source); await ui.click('.source-upload');
    await ui.waitFor(()=>!!document.querySelector('.source-file')&&document.body.innerText.includes('示例视频'));
    report.checks.push('五项完整保存、真实DOM分别试听、设默认不覆盖、显式新空白应用');
    report.screenshots.push(await ui.screenshot('template-applied-create.png'));
    report.createLayout=await creationLayout(ui);
    await clickButton(ui, '素材库',{selector:'aside button'}); await clickButton(ui, '成套模板',{selector:'.library-tabs button'});
    await cardAction(ui,'日常整套','编辑'); await clickButton(ui, '视频比例',{selector:'.template-sections button'}); await selectOption(ui,'.aspect-fields .el-select','1:1');
    await clickButton(ui, '保存模板'); await ui.waitFor(()=>!document.querySelector('.template-editor'));
    list=await ui.evaluate(()=>window.studio.libraryList()); first=list.templates.find(item=>item.id===first.id); assert.equal(first.revision,2);
    await backCreate(ui); assert.ok((await aspect(ui)).includes('16:9')); assert.equal(await ui.evaluate(()=>document.querySelector('.materials textarea').value),'这份稿件必须保留');
    report.checks.push('模板更新到r2不重套当前已复制的r1草稿');
    await clickButton(ui, '素材库',{selector:'aside button'}); await clickButton(ui, '成套模板',{selector:'.library-tabs button'}); await cardAction(ui,'日常整套','编辑');
    await clickButton(ui, '视频比例',{selector:'.template-sections button'}); await selectOption(ui,'.aspect-fields .el-select','4:3');
    await clickButton(ui, '另存为新模板'); await ui.waitFor(()=>!!document.querySelector('.el-message-box input'));
    await ui.setInput('.el-message-box input','另存整套'); await clickButton(ui, '另存',{selector:'.el-message-box button'});
    await ui.waitFor(()=>!document.querySelector('.template-editor'));
    list=await ui.evaluate(()=>window.studio.libraryList()); const other=list.templates.find(item=>item.name==='另存整套');
    assert.ok(other&&other.id!==first.id&&other.revision===1); assert.equal(other.settings.videoAspect,'4:3'); assert.equal(list.templates.find(item=>item.id===first.id).settings.videoAspect,'1:1');
    await cardAction(ui,'另存整套','设为默认'); await ui.waitFor(()=>[...document.querySelectorAll('.template-card')].some(node=>node.textContent.includes('另存整套')&&node.querySelector('.default-mark')));
    await backCreate(ui); assert.ok((await aspect(ui)).includes('16:9'));
    await clickButton(ui, '新建空白任务'); await ui.waitFor(()=>!!document.querySelector('.el-message-box'));
    await clickButton(ui, '保留当前内容',{selector:'.el-message-box button'}); assert.equal(await ui.evaluate(()=>document.querySelector('.materials textarea').value),'这份稿件必须保留');
    await selectOption(ui,'.template-picker-row .el-select','日常整套');
    await ui.waitFor(()=>document.querySelector('.template-draft-notice')?.textContent.includes('r2'));
    assert.ok((await aspect(ui)).includes('1:1')); assert.equal(await ui.evaluate(()=>document.querySelector('.materials textarea').value),'这份稿件必须保留');
    assert.ok(await ui.evaluate(()=>document.body.innerText.includes('示例视频')),'手动套用保留原片');
    report.checks.push('另存完整五项、修订独立、创建页一键套用保留稿件与原片、取消新建保留内容');
    await ui.resize(840,650); report.createSmallLayout=await creationLayout(ui); report.screenshots.push(await ui.screenshot('template-create-small.png'));
    await clickButton(ui, '素材库',{selector:'aside button'}); await clickButton(ui, '成套模板',{selector:'.library-tabs button'}); await cardAction(ui,'另存整套','编辑');
    await clickButton(ui, '字幕',{selector:'.template-sections button'});
    report.screenshots.push(await ui.screenshot('template-editor-small.png'));
    report.smallLayout=await ui.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,body:document.body.scrollWidth,save:[...document.querySelectorAll('.library-heading button')].find(n=>n.textContent.trim()==='保存模板')?.getBoundingClientRect().toJSON()}));
    assert.ok(report.smallLayout.scroll<=report.smallLayout.width+1,'840宽不应页面水平溢出');
    report.audit=await ui.assertIsolation(); assert.deepEqual(report.audit.errors,[]);
    const root=ui.root; report.exit=await ui.close(); assert.equal(report.exit.code,0);
    ui=await startElectronUiHarness({root}); await ready(ui);
    assert.ok((await aspect(ui)).includes('4:3'),'重开仅新空白自动使用持久默认');
    await ui.reload(); await ready(ui); assert.ok((await aspect(ui)).includes('4:3'),'真实renderer刷新后仍可初始化默认');
    await selectOption(ui,'.template-picker-row .el-select','日常整套'); await ui.waitFor(()=>document.querySelector('.template-draft-notice')?.textContent.includes('r2')); assert.ok((await aspect(ui)).includes('1:1'));
    await clickButton(ui,'新建空白任务'); await ui.waitFor(()=>document.querySelector('.template-draft-notice')?.textContent.includes('另存整套')); assert.ok((await aspect(ui)).includes('4:3'));
    report.reopened=await ui.assertIsolation(); report.checks.push('最小宽度与隐藏窗口隔离、重开默认持久化、真实刷新后新建与套用');
  } catch (error) {
    report.error=error.stack; report.failureAudit=await ui.audit();
    report.failureDom=await ui.evaluate(()=>document.body.innerText.slice(0,5000));
    console.error(JSON.stringify({screenshots:report.screenshots.map(item=>item.file),errors:report.failureAudit.errors,body:report.failureDom}));
    throw error;
  } finally {
    report.lastExit=await ui.close(); report.logs=ui.logs();
    await fs.writeFile(path.join(report.root,'templates-ui-report.json'),JSON.stringify(report,null,2));
  }
  console.log(JSON.stringify({root:report.root,checks:report.checks,screenshots:report.screenshots.map(item=>item.file),exit:report.lastExit}));
}
if(require.main===module)main().catch(error=>{console.error(error.stack||error);process.exitCode=1});
module.exports={main,clickButton,selectOption,cardAction,ready,backCreate};
