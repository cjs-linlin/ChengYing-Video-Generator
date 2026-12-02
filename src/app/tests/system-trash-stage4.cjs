'use strict';
// Explicitly exercises the Windows recycle API on one test-owned fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { startElectronUiHarness } = require('./helpers/electron-ui-harness.cjs');
(async () => {
  const ui = await startElectronUiHarness({ trashMode: 'system' });
  const report = { root: ui.root, mode: 'real Electron shell.trashItem; owned fixture only' };
  try {
    await ui.waitFor(() => !!document.querySelector('.task-home'));
    const audit = await ui.audit(), id = '2026-12-01T01-00-00-000Z-98765432';
    const folder = path.join(audit.paths.documents, '短视频工作台/任务', id);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'task.json'), JSON.stringify({ id, status: 'completed', name: '阶段四系统回收夹具', created: new Date().toISOString(), settings: {} }));
    const source = path.join(ui.root, 'fixtures', '原位置保护.txt'), externalExport = path.join(ui.root, '独立导出.txt');
    await fs.writeFile(source, 'source must remain'); await fs.writeFile(externalExport, 'export must remain');
    report.deleted = await ui.evaluate(id => window.studio.deleteTask(id), id);
    assert.equal(report.deleted.ok, true, report.deleted.error);
    await assert.rejects(fs.stat(folder), { code: 'ENOENT' });
    assert.equal(await fs.readFile(source, 'utf8'), 'source must remain');
    assert.equal(await fs.readFile(externalExport, 'utf8'), 'export must remain');
    report.audit = await ui.assertIsolation();
    assert.equal(report.audit.shell.filter(x => x.method === 'trashItem').length, 1);
    assert.deepEqual(report.audit.errors, []);
    report.passed = true;
  } finally {
    report.exit = await ui.close(); await fs.writeFile(path.join(ui.root, 'system-trash-stage4.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ root: ui.root, passed: report.passed, exit: report.exit }));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
