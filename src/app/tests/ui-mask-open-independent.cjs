'use strict';
// Independent hidden Electron exercise: production UI, own data, offline speech fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { startElectronUiHarness, appRoot } = require('./helpers/electron-ui-harness.cjs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function main() {
  const resumeRoot = process.argv.includes('--resume') ? process.argv[process.argv.indexOf('--resume')+1] : null;
  const ui = await startElectronUiHarness({ width: 1300, height: 900, ...(resumeRoot ? {root:resumeRoot} : {}) });
  const report = { root: ui.root, fixtureSpeech: true, checks: [], screenshots: [], started: new Date().toISOString() };
  const reportFile = path.join(ui.root,'ui-mask-open-independent-report.json');
  const pass = (name, detail) => { report.checks.push({ name, detail }); console.log('PASS', name); };
  const frames = () => ui.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const click = async (text, selector = 'button') => {
    await ui.waitFor(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(n=>n.getClientRects().length&&!n.disabled&&(n.textContent.trim()===${JSON.stringify(text)}||n.getAttribute('aria-label')===${JSON.stringify(text)}))`);
    await ui.evaluate((text, selector) => { const n = [...document.querySelectorAll(selector)].find(n => n.getClientRects().length && !n.disabled && (n.textContent.trim() === text || n.getAttribute('aria-label') === text)); n.scrollIntoView({block:'nearest'}); n.click(); }, text, selector);
    await frames();
  };
  async function capture(name) { const shot = await ui.screenshot(name); report.screenshots.push(shot); await fs.writeFile(reportFile,JSON.stringify(report,null,2)); return shot; }
  async function overlay(name, selector = '.el-select-dropdown__item') {
    await ui.waitFor(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(n=>n.getClientRects().length)`);
    await capture(name + '.png');
    await ui.waitFor(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).filter(n=>n.getClientRects().length).some(n=>n.getBoundingClientRect().height>20)`);
    const state = await ui.evaluate(selector => {
      const options = [...document.querySelectorAll(selector)].filter(n => n.getClientRects().length);
      return options.map(n => {
        const r = n.getBoundingClientRect(), y = Math.max(1, Math.min(innerHeight - 2, r.y + r.height / 2)), pop = n.closest('.el-popper');
        const inViewport = r.y >= 0 && r.bottom <= innerHeight && r.x >= 0 && r.right <= innerWidth;
        const hits = inViewport ? document.elementsFromPoint(r.x + r.width / 2, y) : [];
        return { text: n.textContent.trim(), inViewport, unobscured: inViewport ? n.contains(hits[0]) : null, rect: r.toJSON(), hit: hits[0]?.className, z: pop && getComputedStyle(pop).zIndex, teleported: !!pop && !pop.closest('#app') };
      });
    }, selector);
    assert.ok(state.length > 0); assert.ok(state.some(x => x.inViewport));
    assert.ok(state.filter(x => x.inViewport).every(x => x.unobscured && x.teleported), JSON.stringify(state));
    return state;
  }
  async function choose(selector, text, name) {
    await ui.click(selector); const state = await overlay(name); await click(text, '.el-select-dropdown__item'); return state;
  }
  async function setSlider(label, target) {
    const result = await ui.evaluate(async (label, target) => {
      const slider = document.querySelector(`[role="slider"][aria-label="${label}"]`) || [...document.querySelectorAll('[role="slider"]')].find(n => n.getAttribute('aria-label') === label || n.closest('.config-row')?.textContent.includes(label));
      if (!slider) throw Error('No slider ' + label);
      const current = Number(slider.getAttribute('aria-valuenow')), step = label === '配音语速' ? .05 : 1;
      const count = Math.round(Math.abs(target-current)/step), key = target < current ? 'ArrowLeft' : 'ArrowRight', keyCode = target < current ? 37 : 39;
      for(let i=0;i<count;i++) { slider.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,keyCode,which:keyCode,bubbles:true})); await new Promise(resolve=>requestAnimationFrame(resolve)); }
      return {before:current,count};
    }, label, target); await frames(); return result;
  }
  async function acceptOpenPrompt() {
    await ui.waitFor(()=>!!document.querySelector('.el-message-box') || !document.querySelector('.stage3-read-only'));
    const prompted=await ui.evaluate(()=>!!document.querySelector('.el-message-box'));
    if(resumeRoot) assert.equal(prompted,false,'final build clean restore must not ask to discard untouched stage edits');
    if(prompted) await click('打开任务','.el-message-box button');
  }
  try {
    await ui.waitFor(() => !!document.querySelector('.home-primary-button:not(:disabled)'));
    const distHtml=await fs.readFile(path.join(appRoot,'dist/index.html'));
    report.dist = { sha256: hash(distHtml), html:distHtml.toString() };
    const goldenFile = path.join(appRoot, 'tests/.cache/stage2/ui/99e11935-6016-4501-bb40-63a7c19b25a5/stage3-legacy-golden.json');
    const golden = JSON.parse(await fs.readFile(goldenFile, 'utf8'));
    const id = '2026-12-02T11-12-13-000Z-abcdef90';
    const folder = path.join(ui.root,'documents','短视频工作台','任务',id);
    if(!resumeRoot) await fs.cp(golden.result.folder, folder, { recursive:true });
    const record = structuredClone(golden.record); record.id = id; record.name = '独立操作验收任务';
    record.ownerPid = null; record.inputVideo = ui.fixtures.source; record.assets = {}; record.assetHashes = {};
    record.settings.subtitleMask = true; record.settings.subtitleMaskStyle = { mode:'color',color:'#000000',opacity:50 };
    if(!resumeRoot) await fs.writeFile(path.join(folder,'task.json'), JSON.stringify(record));
    const imagePath = path.join(ui.root,'fixtures','蒙版背景.jpg'); await fs.copyFile(path.join(folder,'平台素材','小红书','封面.jpg'),imagePath);
    const taskBefore = hash(await fs.readFile(path.join(folder,'task.json')));
    await click('刷新任务'); await ui.waitFor(() => document.querySelectorAll('.home-task-card').length === 1);
    await ui.waitFor(() => ![...document.querySelectorAll('.home-task-placeholder')].some(n => n.textContent.includes('读取')));
    const before = await ui.audit();
    await click('打开任务：独立操作验收任务');
    await ui.waitFor(() => !!document.querySelector('.stage3-read-only video')?.getAttribute('src'));
    await capture('independent-fast-inspect.png');
    const inspected = await ui.audit(), calls = inspected.taskIpc.slice(before.taskIpc.length);
    assert.deepEqual(calls.map(c=>c.channel), ['inspect-task']);
    assert.equal(calls[0].hasBinary,false); assert.equal(calls[0].hasDataUrl,false);
    assert.deepEqual(inspected.toolCalls,before.toolCalls); assert.deepEqual(inspected.backendCalls,before.backendCalls);
    assert.equal(hash(await fs.readFile(path.join(folder,'task.json'))),taskBefore);
    pass('eye only inspects and preserves task', calls);

    await click('继续编辑','.stage3-read-only button');
    await ui.waitFor(() => !!document.querySelector('.stage3-page:not(.stage3-read-only) .stage3-saved-cover'));
    const activated = await ui.audit();
    assert.ok(activated.taskIpc.slice(inspected.taskIpc.length).some(c=>c.channel==='load-task'));
    assert.ok(activated.taskIpc.slice(inspected.taskIpc.length).some(c=>c.channel==='load-platforms'));
    await capture('independent-explicit-continue.png');
    pass('explicit continue restores editable task',activated.taskIpc.slice(inspected.taskIpc.length));
    await click('首页','.stage1-navigation button'); await click('打开任务：独立操作验收任务');
    await ui.waitFor(() => [...document.querySelectorAll('.stage3-read-only button')].some(n=>n.textContent.trim()==='编辑封面'&&!n.disabled));
    await click('编辑封面','.stage3-read-only button');
    await acceptOpenPrompt();
    await ui.waitFor(() => !!document.querySelector('.stage3-live-cover'));
    await capture('independent-explicit-cover.png');
    pass('explicit cover edit restores assets and preview',await ui.evaluate(()=>({preview:!!document.querySelector('.stage3-live-cover'),buttons:[...document.querySelectorAll('.stage3-toolbar button')].map(n=>n.textContent.trim())})));
    await click('取消','.stage3-toolbar button');
    await ui.waitFor(()=>!!document.querySelector('.el-message-box') || !document.querySelector('.stage3-live-cover'));
    const coverCancelPrompt=await ui.evaluate(()=>!!document.querySelector('.el-message-box'));
    if(resumeRoot)assert.equal(coverCancelPrompt,false,'final build untouched legacy cover cancels without dirty prompt');
    if(coverCancelPrompt) await click('放弃修改','.el-message-box button');
    await ui.waitFor(()=>!document.querySelector('.stage3-live-cover'));
    if(resumeRoot)pass('final build untouched restore and cover cancel remain clean',{stagePrompt:false,coverCancelPrompt});
    await click('素材库','.stage1-navigation button'); await click('封面','.library-tabs button');
    const name = '独立蒙版配置';
    if(resumeRoot)await click('编辑：'+name);else{await click('新建封面样式'); await ui.setInput('#config-name',name);}
    await click('蒙版与 IP','.editor-tabs button');
    const masks = (resumeRoot ? [] : [['none','无蒙版'],['bottom-gradient','底部深色渐变（推荐）'],['vignette','居中 / 四周暗角']]).concat([['color','全屏纯色'],['image','背景图片']]);
    report.maskSaves = [];
    for (let index=0;index<masks.length;index++) {
      const [mode,label] = masks[index];
      if(index){ await click('编辑：'+name); await click('蒙版与 IP','.editor-tabs button'); }
      const menu = await choose('#cover-mask-mode',label,'independent-mask-menu-'+mode);
      if(mode==='color') {
        await ui.click('.el-color-picker[aria-label="封面蒙版颜色"] .el-color-picker__trigger');
        await ui.waitFor(()=>!![...document.querySelectorAll('.el-color-picker__panel input')].find(n=>n.getClientRects().length));
        await ui.setInput('.el-color-picker__panel input','#336699');
        await click('OK','.el-color-picker__panel button'); await frames();
      }
      if(mode==='image') {
        await ui.queueOpenDialog(imagePath); await click('上传背景图');
        await ui.waitFor(()=>document.querySelector('#cover-mask-image')?.closest('.el-select')?.textContent.includes('蒙版背景'));
      }
      if(mode!=='none') await setSlider('封面蒙版不透明度',64);
      await ui.waitFor(()=>{const n=document.querySelector('.rendered-cover');return n?.complete&&n.naturalWidth>0;},{timeoutMs:45000,message:'real FFmpeg library cover preview'});
      const preview=await ui.evaluate(()=>{const n=document.querySelector('.rendered-cover');return {scheme:n.src.split(':')[0],encodedBytes:n.src.length,width:n.naturalWidth,height:n.naturalHeight};});
      await capture('independent-preview-'+mode+'.png');
      await click('保存配置'); await ui.waitFor(()=>!!document.querySelector('.library-tabs'));
      const list = await ui.evaluate(()=>window.studio.libraryList());
      const saved = list.configs.find(c=>c.name===name); assert.ok(saved); assert.equal(saved.settings.maskMode,mode);
      if(mode==='color')assert.equal(saved.settings.maskColor.toLowerCase(),'#336699');
      if(mode==='image')assert.ok(saved.settings.maskImageId);
      if(mode!=='none')assert.equal(saved.settings.maskOpacity,64);
      await click('编辑：'+name); await click('蒙版与 IP','.editor-tabs button');
      const reopened = await ui.evaluate(()=>({label:document.querySelector('#cover-mask-mode')?.closest('.el-select')?.textContent.trim(),color:[...document.querySelectorAll('.color-value')].map(n=>n.textContent.trim())}));
      assert.ok(reopened.label.includes(label)); if(mode==='color')assert.ok(reopened.color.includes('#336699'));
      await click('取消','.library-heading button');
      report.maskSaves.push({mode,settings:saved.settings,preview,reopened,menu});
      pass('cover '+mode+' saves and reopens with real preview',{settings:saved.settings,preview,reopened});
    }

    if(!resumeRoot){
    await click('配音','.library-tabs button'); await click('新建配音配置'); await ui.setInput('#config-name','独立配音配置');
    await ui.click('#tts-voice-id'); const voiceMenu=await overlay('independent-library-voice-menu');
    assert.ok(voiceMenu.length>=5); await click(voiceMenu[1].text,'.el-select-dropdown__item');
    await setSlider('配音语速',1.25);
    await capture('independent-library-voice-rate.png');
    await click('保存配置'); await ui.waitFor(()=>!!document.querySelector('.library-tabs'));
    const voiceList=await ui.evaluate(()=>window.studio.libraryList()),voiceConfig=voiceList.configs.find(c=>c.name==='独立配音配置');
    assert.equal(voiceConfig.settings.rate,1.25); assert.notEqual(voiceConfig.settings.voice,'zh-CN-XiaoxiaoNeural');
    pass('library voice dropdown clears rate slider and selection saves',{menu:voiceMenu,settings:voiceConfig.settings});
    await click('首页','.stage1-navigation button'); await click('打开任务：独立操作验收任务'); await click('继续编辑','.stage3-read-only button');
    await acceptOpenPrompt();
    await ui.waitFor(()=>!!document.querySelector('.stage3-page:not(.stage3-read-only)'));
    await click('继续编辑','.stage3-toolbar button'); await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
    if(await ui.evaluate(()=>document.querySelector('[role="switch"][aria-label="显示阶段标签"]')?.getAttribute('aria-checked')==='false')) await click('显示阶段标签','[role="switch"]');
    const stageFields=await ui.evaluate(()=>[...document.querySelectorAll('.stage5-field')].map(n=>({text:n.querySelector('span')?.textContent,sel:!!n.querySelector('.el-select')})));
    report.stageFields=stageFields;
    for(const field of ['音色','语速','字体','字号','位置','标签','画幅']){
      await ui.evaluate(field=>{const row=[...document.querySelectorAll('.stage5-field')].find(n=>n.querySelector('span')?.textContent===field);if(!row)throw Error('No stage field '+field);row.querySelector('.el-select').click();},field);
      const menu=await overlay('independent-stage-menu-'+({'音色':'voice','语速':'rate','字体':'font','字号':'size','位置':'position','标签':'tag','画幅':'aspect'}[field]));
      await click(menu.find(x=>x.inViewport)?.text,'.el-select-dropdown__item'); pass('stage '+field+' dropdown unobscured',menu);
    }
    await click('阶段1视频操作'); const stageMore=await overlay('independent-stage-video-menu','.el-dropdown-menu__item');
    assert.ok(stageMore.some(x=>x.text==='替换本地视频')); await capture('independent-stage-final.png'); pass('stage clip menu unobscured',stageMore);
    }
    const audit=await ui.assertIsolation(); assert.deepEqual(audit.errors,[]); assert.equal(audit.menuRemoved,true); assert.ok(audit.windows.every(w=>!w.menuVisible)); assert.ok(audit.windowOptions.every(w=>w.icon.endsWith('video-studio.ico')));
    report.audit=audit; pass('hidden muted isolated windows with null menus and ICO',{windows:audit.windows,options:audit.windowOptions});
  } catch(error) { report.failure=error.stack; console.error(error); try{await capture('independent-failure.png');report.failureDom=await ui.evaluate(()=>document.body.innerText);report.audit=await ui.audit();}catch{} process.exitCode=1;
  } finally { report.exit=await ui.close(); await fs.writeFile(reportFile,JSON.stringify(report,null,2)); console.log('REPORT',reportFile); }
  assert.ok(!report.exit?.forced,'owned hidden window exits normally');
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={main};
