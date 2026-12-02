'use strict';
// Independent stage-3 acceptance. Uses only a test-owned hidden Electron and files.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { startElectronUiHarness } = require('./helpers/electron-ui-harness.cjs');
const { clickButton } = require('./ui-templates.cjs');
const sha256 = async file => crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');

async function main() {
  const ui = await startElectronUiHarness({ width: 1552, height: 939 });
  const report = { role: 'independent tester', started: new Date().toISOString(), root: ui.root, checks: [], screenshots: [], layouts: [], artifacts: [] };
  const click = (text, selector = 'button') => clickButton(ui, text, { selector });
  const ready = () => ui.waitFor(() => !!document.querySelector('.stage3-result') && !document.querySelector('.stage3-toolbar button:disabled'), { timeoutMs: 180000, message: '真实成品页就绪' });
  const shot = async name => { const result = await ui.screenshot(name); report.screenshots.push({ ...result, sha256: await sha256(result.file) }); };
  const pass = (name, detail) => { report.checks.push({ name, detail }); console.log('PASS ' + name); };
  const closed = () => ui.waitFor(() => [...document.querySelectorAll('.el-overlay')].every(n => !n.getClientRects().length));
  const reopen = async () => {
    await click('返回任务');
    await ui.waitFor(() => !!document.querySelector('.home-task-card button:not(:disabled)'));
    await ui.click('.home-task-card button');
    await ready();
  };
  const settings = async () => { await click('设置', 'aside button'); await ui.waitFor(() => !!document.querySelector('.storage-settings')?.getClientRects().length && document.querySelector('.storage-settings').getAttribute('aria-busy') === 'false'); };
  const leaveSettings = async () => { await click('返回', '.storage-toolbar .back'); await ui.waitFor(() => !!document.querySelector('.home-task-card button:not(:disabled)')); await ui.click('.home-task-card button'); await ready(); };
  const layout = async label => {
    const value = await ui.evaluate(() => {
      const visible = n => !!n.getClientRects().length;
      const rect = n => n?.getBoundingClientRect().toJSON();
      const panels = [...document.querySelectorAll('.stage3-workspace>.stage3-panel')].map(rect);
      const actions = [...document.querySelectorAll('.stage3-toolbar button,.stage3-footer button')].filter(visible).map(n => ({ text: n.innerText || n.getAttribute('aria-label'), rect: rect(n) }));
      return { width: innerWidth, height: innerHeight, scroll: document.documentElement.scrollWidth, panels, actions };
    });
    assert.ok(value.scroll <= value.width + 1, label + ': horizontal overflow');
    assert.equal(value.panels.length, 2);
    assert.ok(Math.abs(value.panels[0].top - value.panels[1].top) < 1);
    assert.ok(Math.abs(value.panels[0].bottom - value.panels[1].bottom) < 1);
    for (const a of value.actions) assert.ok(a.rect.x >= -1 && a.rect.right <= value.width + 1 && a.rect.top >= -1 && a.rect.bottom <= value.height + 1, label + ': action outside viewport ' + a.text);
    for (const p of value.panels) assert.ok(p.bottom <= value.height + 1);
    report.layouts.push({ label, ...value });
  };
  try {
    await ui.waitFor(() => !!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));
    await ui.resize(1536, 900);
    await ui.click('.task-home-actions .home-primary-button');
    await ui.waitFor(() => !!document.querySelector('.source-upload:not(:disabled)'));
    await ui.setInput('#creation-script', '独立测试上传图片生成任务，重开仍保存来源，局部封面重试保持其他文件。');
    await ui.queueOpenDialog(ui.fixtures.source); await ui.click('.source-upload');
    await ui.waitFor(() => !!document.querySelector('.source-file'));
    await ui.setInput('#creation-cover', '独立图片生成验证');
    await ui.click('.generate-button'); await ui.waitFor(() => !!document.querySelector('.stage3-publish'));
    const externalImage = path.join(ui.root, 'fixtures', 'independent-upload.png');
    await fs.copyFile(path.resolve(__dirname, '../../../design/assets/editor-reference-v2.png'), externalImage);
    await ui.queueOpenDialog(externalImage); await click('上传自定义图');
    await ui.waitFor(() => document.querySelector('.stage3-upload-peek img')?.naturalWidth > 0);
    await ui.click('.stage3-check input');
    assert.equal(await ui.evaluate(() => document.querySelector('.stage3-check input').checked), false);
    await layout('publish-standard'); await shot('independent-publish-image.png');
    await click('开始生成', '.stage3-footer button'); await ready();
    const { items: tasks } = await ui.evaluate(() => window.studio.listTasks()); assert.equal(tasks.length, 1);
    const audit = await ui.audit(); const folder = path.join(audit.paths.documents, '短视频工作台', '任务', tasks[0].id);
    report.taskId = tasks[0].id; report.taskFolder = folder;
    const recordFile = path.join(folder, 'meta.json');
    const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
    const jpg = platform => path.join(folder, '平台素材', platform, '封面.jpg');
    const meta = platform => path.join(folder, '平台素材', platform, '编辑数据.json');
    const record = await readJson(recordFile);
    assert.equal(record.schemaVersion, 1); assert.equal(await sha256(path.join(folder, record.source.relative)), record.source.sha256);
    assert.equal(record.settings.coverSource.kind, 'image'); assert.equal(record.settings.exportScript, false);
    const ownedImage = path.join(folder, ...record.settings.coverSource.image_ref.split('/'));
    const ownedHash = await sha256(ownedImage); assert.equal(ownedHash, record.settings.coverSource.snapshot.sha256);
    for (const p of ['小红书', '抖音', '视频号']) { assert.equal((await readJson(meta(p))).cover_source.kind, 'image'); assert.ok((await fs.stat(jpg(p))).size > 1000); }
    const finalFile = path.join(folder, '成片', 'final.mp4'); const finalHash = await sha256(finalFile);
    await fs.unlink(externalImage); await reopen();
    assert.ok(await ui.evaluate(() => document.querySelector('.stage3-cover-meta').innerText.includes('自定义图片')));
    await click('编辑封面'); await ui.waitFor(() => document.querySelector('.stage3-cover-background')?.naturalWidth > 0);
    await ui.setInput('#stage3-edit-title', '外图已删除后的再次保存'); await shot('independent-reopen-image-edit.png');
    await click('保存封面', '.stage3-toolbar button'); await ready();
    const saved = await readJson(meta('小红书'));
    assert.equal(saved.cover_source.kind, 'image'); assert.equal(saved.cover_text, '外图已删除后的再次保存'); assert.equal(saved.cover_source.snapshot.sha256, ownedHash);
    assert.equal(await sha256(ownedImage), ownedHash); assert.equal(await sha256(finalFile), finalHash);
    pass('新建任务以上传图生成，外图删除后重开且再次保存成功', { source: record.settings.coverSource, savedSource: saved.cover_source, ownedImage, ownedHash, finalHash });

    const protectedFiles = [finalFile, jpg('抖音'), meta('抖音'), jpg('视频号'), meta('视频号')];
    const before = await Promise.all(protectedFiles.map(async file => ({ file, sha256: await sha256(file) })));
    await fs.unlink(jpg('小红书')); await reopen();
    await ui.waitFor(() => !!document.querySelector('.stage3-empty-cover button:not(:disabled)'));
    await ui.waitFor(() => document.querySelector('.stage3-preview video')?.readyState >= 1);
    assert.ok(await ui.evaluate(() => document.body.innerText.includes('封面尚未生成') && document.body.innerText.includes('成片和其他平台封面已保留')));
    await shot('independent-partial-cover.png');
    const exportRoot = path.join(ui.root, 'independent-export'); await fs.mkdir(exportRoot);
    await ui.queueOpenDialog(exportRoot); await click('导出视频与已生成封面');
    await ui.waitFor(() => document.querySelector('.stage3-feedback')?.textContent.includes('已导出：'));
    const exportedFolders = await fs.readdir(exportRoot); assert.equal(exportedFolders.length, 1);
    const partialExport = path.join(exportRoot, exportedFolders[0]);
    assert.deepEqual((await fs.readdir(partialExport)).sort(), ['成片.mp4', '抖音-封面.jpg', '视频号-封面.jpg'].sort());
    for (const [source, name] of [[finalFile, '成片.mp4'], [jpg('抖音'), '抖音-封面.jpg'], [jpg('视频号'), '视频号-封面.jpg']]) assert.equal(await sha256(path.join(partialExport, name)), await sha256(source));
    const backendBefore = (await ui.audit()).backendCalls.length;
    await click('重试当前封面'); await ready();
    await ui.waitFor(() => document.querySelector('.stage3-saved-cover')?.naturalWidth > 0);
    assert.ok((await fs.stat(jpg('小红书'))).size > 1000);
    assert.equal((await readJson(meta('小红书'))).cover_source.kind, 'image');
    const after = await Promise.all(protectedFiles.map(async file => ({ file, sha256: await sha256(file) })));
    assert.deepEqual(after, before);
    const retryCalls = (await ui.audit()).backendCalls.slice(backendBefore); assert.equal(retryCalls.length, 1); assert.equal(retryCalls[0].kind, 'platform');
    await shot('independent-partial-repaired.png');
    pass('部分封面缺失仍可查看/真实导出，重试仅补当前平台且其他字节不变', { protected: before, retryCalls, partialExport, exportScript: false });

    const defaultDir = path.join(ui.root, 'independent-default'); const alternate = path.join(ui.root, 'independent-alternate');
    await fs.mkdir(defaultDir); await fs.mkdir(alternate);
    await settings(); await ui.queueOpenDialog(defaultDir); await ui.click('[aria-label="选择默认导出目录"]'); await click('保存设置', '.storage-toolbar button'); await ui.waitFor(() => document.querySelector('.storage-settings .storage-message[role=status]')?.textContent.includes('设置已保存。')); await leaveSettings();
    const configFile = path.join(audit.paths.userData, 'studio-settings.json'); const configHash = await sha256(configFile);
    await fs.rmdir(defaultDir);
    assert.equal((await ui.evaluate(() => window.studio.getExportDirectory())).invalid, true);
    const shellCount = (await ui.audit()).shell.length;
    await ui.queueOpenDialog(); await click('导出视频与全部封面'); await ready();
    assert.equal((await ui.audit()).shell.length, shellCount); assert.equal(await sha256(configFile), configHash);
    assert.equal(await ui.evaluate(() => document.querySelector('.stage3-feedback')?.textContent.includes('已导出：') || false), false);
    await ui.queueOpenDialog(alternate); await click('导出视频与全部封面');
    await ui.waitFor(() => document.querySelector('.stage3-feedback')?.textContent.includes('已导出：'));
    assert.equal(await sha256(configFile), configHash); assert.equal((await ui.evaluate(() => window.studio.getExportDirectory())).directory, defaultDir);
    const alternateFolders = await fs.readdir(alternate); assert.equal(alternateFolders.length, 1);
    const alternateFiles = (await fs.readdir(path.join(alternate, alternateFolders[0]))).sort();
    assert.deepEqual(alternateFiles, ['成片.mp4', '小红书-封面.jpg', '抖音-封面.jpg', '视频号-封面.jpg'].sort());
    pass('默认目录失效后取消无复制/打开/成功，重新选目录导出且默认不被污染', { configHash, defaultDir, alternate, alternateFiles });

    for (const [label, width, height, zoom] of [['result-standard',1536,900,1], ['result-minimum',818,594,1], ['result-125',1536,900,1.25], ['result-150',1536,900,1.5]]) {
      await ui.zoom(zoom); await ui.resize(width, height); await layout(label); await shot('independent-' + label + '.png');
    }
    await ui.zoom(1); await ui.resize(1536,900); await click('编辑封面'); await ui.waitFor(() => !!document.querySelector('.stage3-cover-edit'));
    await ui.waitFor(() => document.querySelector('.stage3-preview video')?.readyState >= 2 && document.querySelector('.stage3-cover-background')?.complete && document.querySelector('.stage3-cover-background')?.naturalWidth > 0, { message: '编辑页视频与任务内底图完成加载' });
    for (const [label, width, height, zoom] of [['editor-standard',1536,900,1], ['editor-minimum',818,594,1], ['editor-125',1536,900,1.25], ['editor-150',1536,900,1.5]]) {
      await ui.zoom(zoom); await ui.resize(width,height); await layout(label); await shot('independent-' + label + '.png');
    }
    await ui.zoom(1); await ui.resize(1536,900);
    report.contrast = await ui.evaluate(() => [...document.querySelectorAll('.stage3-button.primary,.stage3-cover-meta,.stage3-feedback,.stage3-pill')].filter(n => n.getClientRects().length).map(n => ({ text:n.innerText, color:getComputedStyle(n).color, background:getComputedStyle(n).backgroundColor })));
    for (const file of [recordFile, finalFile, ownedImage, ...['小红书','抖音','视频号'].flatMap(p => [jpg(p),meta(p)])]) report.artifacts.push({file,bytes:(await fs.stat(file)).size,sha256:await sha256(file)});
    report.audit = await ui.assertIsolation(); assert.deepEqual(report.audit.errors, []); assert.equal(report.audit.blockedNetwork.length, 0);
    pass('标准/最小/125%/150%成品与编辑页分栏等高、动作可达、无横溢', { layouts:report.layouts.length, screenshots:report.screenshots.length });
  } catch (error) {
    report.error = error.stack; report.failureDom = await ui.evaluate(() => document.body.innerText).catch(() => null); report.failureAudit = await ui.audit().catch(() => null);
    await shot('independent-failure.png').catch(() => {}); throw error;
  } finally {
    report.exit = await ui.close(); report.logs = ui.logs(); report.finished = new Date().toISOString();
    await fs.writeFile(path.join(ui.root, 'stage3-independent-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({root:ui.root,checks:report.checks.map(x=>x.name),error:report.error,exit:report.exit}));
  }
  assert.equal(report.exit.code, 0); assert.ok(!report.exit.forced);
}
async function inspectExisting(root) {
  const ui = await startElectronUiHarness({ root, width:1552, height:939 });
  const report = { role:'independent final UI regression', started:new Date().toISOString(), root, checks:[], screenshots:[], layouts:[] };
  const click = (text, selector='button') => clickButton(ui,text,{selector});
  const ready = () => ui.waitFor(() => !!document.querySelector('.stage3-result') && !document.querySelector('.stage3-toolbar button:disabled'));
  const shot = async name => { const result=await ui.screenshot(name); report.screenshots.push({...result,sha256:await sha256(result.file)}); };
  const pass = text => {report.checks.push(text);console.log('PASS '+text);};
  const viewport = async (width,height,zoom) => {
    await ui.zoom(zoom);await ui.resize(width,height);
    await ui.waitFor(width<1000?'innerWidth<1000&&innerHeight<700':`innerWidth===${Math.round(width/zoom)}&&innerHeight===${Math.round(height/zoom)}`,{message:'缩放后的实际renderer viewport'});
    assert.equal((await ui.audit()).windows[0].zoom,zoom);
  };
  const stableFrame = async () => {
    await ui.waitFor(() => document.querySelector('.stage3-preview video')?.readyState>=2);
    await ui.evaluate(async () => {
      const media=document.querySelector('.stage3-preview video');
      await media.play(); await new Promise(resolve=>media.requestVideoFrameCallback(()=>resolve())); media.pause();
      return {time:media.currentTime,readyState:media.readyState};
    });
  };
  const layout = async label => {
    const value=await ui.evaluate(()=>({width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,panels:[...document.querySelectorAll('.stage3-workspace>.stage3-panel')].map(n=>n.getBoundingClientRect().toJSON()),actions:[...document.querySelectorAll('.stage3-toolbar button,.stage3-footer button,.stage3-source-picker button')].filter(n=>n.getClientRects().length).map(n=>({text:n.innerText,rect:n.getBoundingClientRect().toJSON()}))}));
    assert.ok(value.scroll<=value.width+1);assert.equal(value.panels.length,2);
    assert.ok(Math.abs(value.panels[0].bottom-value.panels[1].bottom)<1&&Math.abs(value.panels[0].top-value.panels[1].top)<1);
    for(const a of value.actions)assert.ok(a.rect.x>=-1&&a.rect.right<=value.width+1&&a.rect.top>=-1&&a.rect.bottom<=value.height+1,label+': '+a.text);
    report.layouts.push({label,zoom:(await ui.audit()).windows[0].zoom,...value});await shot('final-'+label+'.png');
  };
  try {
    await ui.resize(1536,900);await ui.waitFor(()=>!!document.querySelector('.home-task-card button:not(:disabled)'));await ui.click('.home-task-card button');await ready();await stableFrame();
    const prior=JSON.parse(await fs.readFile(path.join(root,'stage3-independent-report.json'),'utf8'));report.taskFolder=prior.taskFolder;
    const before=await Promise.all(prior.artifacts.map(async a=>({file:a.file,sha256:await sha256(a.file)})));
    const failExport=async()=>{await ui.queueOpenDialog(prior.taskFolder);await click('导出视频与全部封面');await ui.waitFor(()=>document.querySelector('.stage3-feedback.error')?.innerText.includes('任务文件夹'));};
    await failExport();await shot('final-export-error.png');await click('编辑封面');await ui.waitFor(()=>!!document.querySelector('.stage3-cover-edit'));
    assert.equal(await ui.evaluate(()=>!!document.querySelector('.stage3-feedback.error')),false);
    await click('取消','.stage3-toolbar button');await ready();
    await failExport();await click('抖音','.stage3-tabs button');await ui.waitFor(()=>document.querySelector('.stage3-tabs button.selected')?.innerText.includes('抖音'));
    assert.equal(await ui.evaluate(()=>!!document.querySelector('.stage3-feedback.error')),false);await click('小红书','.stage3-tabs button');
    await failExport();await click('返回任务');await ui.waitFor(()=>!!document.querySelector('.home-task-card button:not(:disabled)'));await ui.click('.home-task-card button');await ready();
    assert.equal(await ui.evaluate(()=>!!document.querySelector('.stage3-feedback.error')),false);
    pass('最终版本真实导出失败后，进入编辑/切平台/重开任务均清除旧目录错误');
    await stableFrame();
    for(const [label,width,height,zoom] of [['result-standard',1536,900,1],['result-minimum',818,594,1],['result-125',1536,900,1.25],['result-150',1536,900,1.5]]){await viewport(width,height,zoom);await layout(label);}
    await ui.zoom(1);await ui.resize(1536,900);await click('编辑封面');await ui.waitFor(()=>document.querySelector('.stage3-cover-background')?.complete&&document.querySelector('.stage3-cover-background')?.naturalWidth>0);await stableFrame();
    for(const [label,width,height,zoom] of [['editor-standard',1536,900,1],['editor-minimum',818,594,1],['editor-125',1536,900,1.25],['editor-150',1536,900,1.5]]){await viewport(width,height,zoom);await layout(label);}
    assert.deepEqual(await Promise.all(prior.artifacts.map(async a=>({file:a.file,sha256:await sha256(a.file)}))),before);
    report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);
    pass('最终版本重开任务与真实播放帧后8种布局截图通过；全部持久产物字节不变、隔离审计无误');
  }catch(error){report.error=error.stack;report.failureDom=await ui.evaluate(()=>document.body.innerText).catch(()=>null);await shot('final-failure.png').catch(()=>{});throw error;}
  finally{report.exit=await ui.close();report.logs=ui.logs();report.finished=new Date().toISOString();await fs.writeFile(path.join(root,'stage3-final-ui-inspection.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root,checks:report.checks,error:report.error,exit:report.exit}));}
  assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
if (require.main === module) (process.argv[2]==='--inspect-root'?inspectExisting(process.argv[3]):main()).catch(error => { console.error(error.stack); process.exitCode = 1; });
module.exports = { main, inspectExisting };
