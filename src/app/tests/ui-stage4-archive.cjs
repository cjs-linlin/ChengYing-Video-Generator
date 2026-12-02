'use strict';
// Production IPC + production Vue in a hidden, muted, test-owned desktop app.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { startElectronUiHarness } = require('./helpers/electron-ui-harness.cjs');
const { clickButton } = require('./ui-templates.cjs');
const sha = async file => {
  const hash = crypto.createHash('sha256'), handle = await fs.open(file, 'r'), buffer = Buffer.alloc(512 * 1024);
  try { for (;;) { const { bytesRead } = await handle.read(buffer, 0, buffer.length, null); if (!bytesRead) break; hash.update(buffer.subarray(0, bytesRead)); } }
  finally { await handle.close(); }
  return hash.digest('hex');
};
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
async function files(root, base = root) {
  const out = [];
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) out.push(...await files(file, base));
    else out.push({ relative: path.relative(base, file).replaceAll('\\', '/'), bytes: (await fs.stat(file)).size, sha256: await sha(file) });
  }
  return out;
}
async function main() {
  const goldenPath = process.env.STUDIO_STAGE3_GOLDEN;
  if (!goldenPath) throw new Error('请通过 STUDIO_STAGE3_GOLDEN 指定真实阶段3兼容基线清单；测试只读原样本并使用隔离副本。');
  const golden = await readJson(goldenPath);
  let ui = await startElectronUiHarness({ width: 1536, height: 900, trashMode: 'relocate' });
  const report = { started: new Date().toISOString(), root: ui.root, checks: [], screenshots: [], layouts: [] };
  const pass = (name, detail) => { report.checks.push({ name, detail }); console.log('PASS ' + name); };
  const click = (text, selector = 'button') => clickButton(ui, text, { selector });
  const home = async () => { await click('首页', 'aside button'); await ui.waitFor(() => !!document.querySelector('.task-home')); };
  const settled = () => ui.waitFor(() => !document.querySelector('.archive-feedback [role=progressbar]') && !document.querySelector('.archive-feedback .archive-feedback-row strong'), { timeoutMs: 180000, message: '任务及清理结束' });
  const shot = async name => { const s = await ui.screenshot(name); report.screenshots.push({ ...s, sha256: await sha(s.file) }); };
  const settings = async () => { await click('设置', 'aside button'); await ui.waitFor(() => !!document.querySelector('.storage-settings') && !document.querySelector('.storage-toolbar .primary:disabled')); };
  const choose = async (field, folder) => { await ui.queueOpenDialog(folder); await click('选择' + (field === 'archiveRoot' ? '任务归档目录' : '默认导出目录')); await ui.waitFor(() => !document.querySelector('.storage-toolbar .primary:disabled')); };
  const save = async () => { await click('保存设置', '.storage-toolbar button'); await ui.waitFor(() => document.querySelector('.studio-toast')?.textContent.includes('已保存') && !document.querySelector('.storage-toolbar .primary:disabled')); };
  const list = async () => (await ui.evaluate(() => window.studio.listTasks())).items;
  const open = async id => { await ui.waitFor('Array.from(document.querySelectorAll(".home-task-card")).some(n => n.dataset.taskId === ' + JSON.stringify(id) + ' && n.querySelector("button:not(:disabled)"))'); await ui.evaluate(id => { const card = [...document.querySelectorAll('.home-task-card')].find(n => n.dataset.taskId === id); card.querySelector('button').click(); }, id); };
  const make = async (source, title) => {
    await home(); await click('新增视频', '.task-home-actions button');
    const opening = await ui.waitFor(() => {
      if (document.querySelector('.source-upload:not(:disabled)')) return 'creation';
      if ([...document.querySelectorAll('.el-overlay-message-box')].some(n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden')) return 'confirm';
      return false;
    });
    if (opening === 'confirm') {
      await ui.evaluate(() => {
        const overlay = [...document.querySelectorAll('.el-overlay-message-box')].find(n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
        const confirm = [...overlay.querySelectorAll('button')].find(n => n.textContent.trim() === '新建');
        if (!confirm) throw Error('New draft confirmation missing');
        confirm.click();
      });
    }
    await ui.waitFor(() => !!document.querySelector('.source-upload:not(:disabled)'));
    await ui.setInput('#creation-script', title + '。验证本地原片副本、稿件与配置快照。');
    await ui.queueOpenDialog(source); await ui.click('.source-upload'); await ui.waitFor(() => !!document.querySelector('.source-file'));
    await ui.setInput('#creation-cover', title); await ui.click('.generate-button');
    await ui.waitFor(() => !!document.querySelector('.stage3-publish'));
    await click('开始生成', '.stage3-footer button');
  };
  const layout = async label => {
    const geometry = await ui.evaluate(() => {
      const visible = n => !!n.getClientRects().length;
      const rect = n => n.getBoundingClientRect().toJSON();
      return { width: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth,
        panel: document.querySelector('.storage-panel') ? rect(document.querySelector('.storage-panel')) : null,
        actions: [...document.querySelectorAll('.storage-toolbar button')].filter(visible).map(n => ({ name: n.innerText, ...rect(n) })) };
    });
    assert.ok(geometry.scrollWidth <= geometry.width + 1, label + ': horizontal overflow');
    assert.ok(geometry.panel.bottom <= geometry.height + 1 && geometry.height - geometry.panel.bottom <= 25);
    for (const a of geometry.actions) assert.ok(a.x >= 0 && a.right <= geometry.width + 1 && a.bottom <= geometry.height + 1);
    report.layouts.push({ label, ...geometry });
  };
  try {
    await ui.waitFor(() => !!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));
    const audit = await ui.audit(), defaultRoot = path.join(audit.paths.documents, '短视频工作台', '任务');
    const legacyId = golden.result.id, legacyFolder = path.join(defaultRoot, legacyId);
    await fs.mkdir(defaultRoot, { recursive: true }); await fs.cp(golden.result.folder, legacyFolder, { recursive: true });
    const legacyRecord = await readJson(path.join(legacyFolder, 'task.json')); legacyRecord.inputVideo = ui.fixtures.source;
    await fs.writeFile(path.join(legacyFolder, 'task.json'), JSON.stringify(legacyRecord, null, 2));
    const legacyBefore = await files(legacyFolder);
    const futureId = '2026-12-01T01-00-00-000Z-11111111', futureFolder = path.join(defaultRoot, futureId);
    await fs.cp(legacyFolder, futureFolder, { recursive: true });
    await fs.writeFile(path.join(futureFolder, 'task.json'), JSON.stringify({ ...legacyRecord, id: futureId, version: 2, name: '未来版本只读样本' }, null, 2));
    const futureBefore = await files(futureFolder);
    const archiveA = path.join(ui.root, 'archive-A'), archiveB = path.join(ui.root, 'archive-B'), archiveC = path.join(ui.root, 'archive-C'), exported = path.join(ui.root, 'exports');
    for (const folder of [archiveA, archiveB, archiveC, exported]) await fs.mkdir(folder);
    await settings(); await choose('archiveRoot', archiveA); await choose('exportDirectory', exported); await save();
    assert.equal((await ui.evaluate(() => window.studio.getWorkspaceSettings())).archiveRoot, archiveA);
    await layout('settings-standard'); await shot('stage4-settings.png');
    pass('真实设置选择、保存，两类目录分离', { archiveA, exported });

    await make(ui.fixtures.source, '阶段四归档验证');
    await ui.waitFor(() => !!document.querySelector('.stage3-result'), { timeoutMs: 180000 });
    const created = (await list()).find(t => t.kind === 'current');
    assert.ok(created, 'committed new task');
    const newFolder = path.join(archiveA, created.id), meta = await readJson(path.join(newFolder, 'meta.json'));
    assert.equal(meta.schemaVersion, 1); assert.equal(meta.status, 'completed');
    const sourceCopy = path.join(newFolder, ...meta.source.relative.split('/'));
    assert.equal(await sha(sourceCopy), await sha(ui.fixtures.source)); assert.equal(meta.source.sha256, await sha(sourceCopy));
    assert.ok(!Object.hasOwn(meta, 'inputVideo')); assert.ok(!JSON.stringify(meta).includes(ui.fixtures.source));
    assert.ok(!/"(?:apiKey|api_key|authorization|image_token)"/i.test(JSON.stringify(meta)));
    report.archive = { folder: newFolder, record: meta, files: await files(newFolder) };
    assert.ok(report.archive.files.some(f => f.relative === '成片/final.mp4'));
    pass('真实生成归档：原片、成片、口播稿、meta 及三平台封面', report.archive.files);

    await settings(); await choose('archiveRoot', archiveB); await save();
    await home(); await click('刷新任务'); await open(created.id); await ui.waitFor(() => !!document.querySelector('.stage3-result'));
    const exportedResponse = await ui.evaluate(id => window.studio.exportDeliverables({ taskId: id }), created.id);
    assert.ok(exportedResponse.ok, exportedResponse.error); assert.ok(await fs.stat(newFolder));
    assert.equal(await sha(path.join(exportedResponse.folder, '成片.mp4')), await sha(path.join(newFolder, '成片/final.mp4')));
    pass('变更归档根不迁移旧档，旧根任务可重开和导出', { archiveA, archiveB, exported: exportedResponse.folder });

    await home(); await open(futureId); await ui.waitFor(() => !!document.querySelector('.stage3-read-only') && document.body.innerText.includes('当前只读'));
    assert.ok(await ui.evaluate(() => document.body.innerText.includes('当前只读')));
    assert.ok(!await ui.evaluate(() => [...document.querySelectorAll('.stage3-read-only button')].some(n => /继续编辑|继续制作/.test(n.innerText))));
    assert.ok((await ui.evaluate(id => window.studio.exportDeliverables({ taskId: id }), futureId)).ok);
    assert.ok((await ui.evaluate(id => window.studio.deleteTask(id), futureId)).error);
    pass('未来版本只读查看/导出，阻止编辑和删除');

    // A real valid MP4 followed by a valid ISO-BMFF free box; 64 MiB payload.
    const large = path.join(ui.root, 'fixtures', '大原片.mp4');
    await fs.copyFile(ui.fixtures.source, large);
    const out = await fs.open(large, 'a'), header = Buffer.alloc(8), block = Buffer.alloc(512 * 1024, 73);
    header.writeUInt32BE(64 * 1024 * 1024 + 8); header.write('free', 4);
    try { await out.write(header); for (let i = 0; i < 128; i++) await out.write(block); } finally { await out.close(); }
    const originalHash = await sha(large);
    await ui.archiveControl({ delayMs: 50 });
    await make(large, '切页归档验证');
    await ui.waitFor(() => !!document.querySelector('.archive-feedback [role=progressbar]'));
    await home(); await open(legacyId); await ui.waitFor(() => !!document.querySelector('.stage3-read-only h1')?.innerText.includes('阶段四旧任务'));
    assert.ok(await ui.evaluate(() => document.querySelector('.stage3-read-only h1').innerText.includes('阶段四旧任务')));
    assert.ok((await ui.evaluate(id => window.studio.exportDeliverables({ taskId: id }), legacyId)).ok);
    await settings(); await choose('archiveRoot', archiveC);
    await shot('stage4-copy-progress.png');
    await settled();
    assert.ok(await ui.evaluate(dir => document.querySelector('.storage-settings')?.textContent.includes(dir), archiveC));
    assert.equal((await ui.evaluate(() => window.studio.getWorkspaceSettings())).archiveRoot, archiveB);
    const backgroundTask = (await list()).find(t => t.name?.includes('切页归档验证'));
    assert.ok(backgroundTask); assert.ok(await fs.stat(path.join(archiveB, backgroundTask.id)));
    report.retainedArchive = { folder: path.join(archiveB, backgroundTask.id), files: await files(path.join(archiveB, backgroundTask.id)) };
    assert.ok(!await fs.readdir(archiveC).then(rows => rows.length));
    pass('复制中查看/导出旧B任务、切设置；完成不覆盖未保存目录，A仍按启动时根落盘');
    await click('取消', '.storage-toolbar button'); await home();

    await ui.archiveControl({ delayMs: 50 });
    const countBefore = (await list()).length;
    await make(large, '取消原片复制验证');
    await ui.waitFor(() => !!document.querySelector('.archive-feedback [role=progressbar]'));
    await click('取消归档', '.archive-feedback button'); await settled();
    assert.equal((await list()).length, countBefore);
    assert.equal((await fs.readdir(archiveB)).filter(n => n.startsWith('.studio-stage-')).length, 0);
    assert.equal(await sha(large), originalHash);
    pass('复制中取消：等待清理完成，不留坏任务和暂存副本，原片 hash 不变');

    await ui.archiveControl({ failAfterBytes: 512 * 1024, failCleanupOnce: true });
    // Retry the intact cancelled draft through the real publish control.
    await click('开始生成', '.stage3-footer button');
    await ui.waitFor(() => [...document.querySelectorAll('.archive-feedback button')].some(n => n.innerText === '重试清理'), { timeoutMs: 30000 });
    assert.equal((await list()).length, countBefore);
    assert.equal((await fs.readdir(archiveB)).filter(n => n.startsWith('.studio-stage-')).length, 1);
    await shot('stage4-cleanup-retry.png');
    await click('重试清理', '.archive-feedback button');
    await ui.waitFor(() => Array.from(document.querySelectorAll('.studio-toast')).some(n=>n.textContent.includes('未完成的归档已清理')));
    assert.equal((await fs.readdir(archiveB)).filter(n => n.startsWith('.studio-stage-')).length, 0);
    assert.equal(await sha(large), originalHash);
    pass('真实写入后 ENOSPC + 首次清理失败：明确提示，安全重试清理，首页不落坏卡片');
    await ui.archiveControl({});

    await home(); await click('刷新任务');
    await ui.waitFor('Array.from(document.querySelectorAll(".home-task-card")).some(n => n.dataset.taskId === ' + JSON.stringify(created.id) + ' && !n.querySelectorAll("button")[1].disabled)');
    await ui.evaluate(id => [...document.querySelectorAll('.home-task-card')].find(n => n.dataset.taskId === id).querySelectorAll('button')[1].click(), created.id);
    await ui.waitFor(() => document.querySelector('.el-message-box')?.getClientRects().length);
    assert.ok(await ui.evaluate(() => document.querySelector('.el-message-box').innerText.includes('任务归档移入回收站，并保留原视频与已导出文件')));
    await shot('stage4-delete-confirm.png');
    await click('移入回收站', '.el-message-box button');
    await ui.waitFor(() => ![...document.querySelectorAll('.home-task-card')].some(n => n.dataset.taskId === document.body.dataset.deletedTaskId) || !document.querySelector('.el-message-box')?.getClientRects().length);
    await ui.waitFor(async () => !(await window.studio.listTasks()).items.some(t => t.name?.includes('阶段四归档验证')));
    await assert.rejects(fs.stat(newFolder), { code: 'ENOENT' });
    assert.ok(await fs.stat(ui.fixtures.source)); assert.ok(await fs.stat(exportedResponse.folder));
    assert.deepEqual(await files(legacyFolder), legacyBefore);
    assert.deepEqual(await files(futureFolder), futureBefore);
    pass('删除只回收目标归档副本，原片/已导出文件保留；旧/未来样本所有字节不变');

    await settings(); await layout('settings-after-jobs');
    await shot('stage4-settings-final.png');
    await ui.zoom(1.25); await ui.waitFor(() => innerWidth < 1400); await layout('settings-125'); await shot('stage4-settings-125.png');
    await ui.zoom(1.5); await ui.waitFor(() => innerWidth < 1100); await layout('settings-150'); await shot('stage4-settings-150.png');
    await ui.zoom(1); await ui.resize(840, 650); await ui.waitFor(() => innerWidth < 900); await layout('settings-minimum'); await shot('stage4-settings-minimum.png');
    report.audit = await ui.assertIsolation(); assert.deepEqual(report.audit.errors, []);
    report.exit = await ui.close();
    ui = await startElectronUiHarness({ root: report.root, trashMode: 'relocate' });
    await ui.waitFor(() => !!document.querySelector('.home-primary-button:not(:disabled)'));
    const reloaded = await ui.evaluate(() => window.studio.getWorkspaceSettings());
    assert.equal(reloaded.archiveRoot, archiveB); assert.equal(reloaded.exportDirectory, exported);
    assert.ok((await list()).some(t => t.id === legacyId));
    pass('退出重启后，目录设置与跨根历史列表保留');
    report.restartAudit = await ui.assertIsolation(); assert.deepEqual(report.restartAudit.errors, []);
  } catch (error) {
    report.error = error.stack;
    try { report.failureBody = await ui.evaluate(() => document.body.innerText); await shot('stage4-failure.png'); report.failureAudit = await ui.audit(); } catch {}
    throw error;
  } finally {
    report.lastExit = await ui.close();
    report.finished = new Date().toISOString();
    await fs.writeFile(path.join(report.root, 'ui-stage4-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ report: path.join(report.root, 'ui-stage4-report.json'), checks: report.checks.length, error: report.error }));
  }
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { main, files };
