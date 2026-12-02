'use strict';
// Checks only the isolated design simulation. It does not test archive business.
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { startElectronUiHarness } = require('../src/app/tests/helpers/electron-ui-harness.cjs');

async function main() {
  const ui = await startElectronUiHarness({ width: 1552, height: 939 });
  const report = { version: 'stage4-draft1', kind: '设计交互模拟，非业务实施验证', root: ui.root, checks: [], screenshots: [], layouts: [] };
  const state = () => ui.evaluate(() => window.__studioStage4Preview.getState());
  const click = action => ui.click('[data-action="' + action + '"]');
  const choose = async (kind, valid = true) => {
    await ui.click('[data-action="choose"][data-kind="' + kind + '"]');
    await click(valid ? 'directory-valid' : 'directory-invalid');
  };
  const shot = async name => {
    await ui.waitFor(() => !document.querySelector('.toast'));
    report.screenshots.push(await ui.screenshot(name));
  };
  const layout = () => ui.evaluate(() => {
    const rect = n => n.getBoundingClientRect().toJSON();
    return {
      width: innerWidth, height: innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      main: rect(document.querySelector('.main')),
      panel: document.querySelector('.panel') ? rect(document.querySelector('.panel')) : null,
      directories: [...document.querySelectorAll('.directory')].map(rect),
      controls: [...document.querySelectorAll('.toolbar button')].map(n => ({ label: n.innerText, rect: rect(n) })),
      settingsScroll: document.querySelector('.settings-scroll') ? {
        height: document.querySelector('.settings-scroll').clientHeight,
        scrollHeight: document.querySelector('.settings-scroll').scrollHeight,
      } : null,
    };
  });
  function assertLayout(m) {
    assert.ok(m.scrollWidth <= m.width, '页面不应横向溢出');
    assert.ok(m.scrollHeight <= m.height, '页面外壳不应纵向溢出');
    if (m.panel) {
      const padding = m.width <= 1100 || m.height <= 720 ? 16 : 24;
      assert.ok(Math.abs(m.panel.bottom - (m.height - padding)) < 2, '工作区应占满底部空间');
    }
    if (m.directories.length === 2) {
      assert.ok(Math.abs(m.directories[0].left - m.directories[1].left) < 1);
      assert.ok(Math.abs(m.directories[0].right - m.directories[1].right) < 1);
      assert.ok(m.directories.every(r => Math.abs(r.height - 44) < 1));
    }
    assert.ok(m.controls.every(c => c.rect.right <= m.width && c.rect.left >= 0 && c.rect.top >= 32 && c.rect.bottom <= m.height), '业务按钮须与窗口控制分层且可操作');
  }
  try {
    await ui.waitFor(() => !!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));
    await ui.evaluate(url => { location.href = url; return true; }, pathToFileURL(path.join(__dirname, 'ui-stage4-preview.html')).href).catch(() => {});
    await ui.waitFor(() => !!window.__studioStage4Preview);
    await ui.resize(1536, 900);
    await ui.waitFor(() => innerWidth === 1536 && innerHeight === 900);
    await ui.evaluate(() => document.fonts.ready);
    const baseline = await ui.audit();
    await shot('stage4-settings.png');
    const initial = await state();
    await ui.click('[data-action="choose"][data-kind="archive"]');
    await ui.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })));
    assert.equal(await ui.evaluate(() => document.activeElement === document.querySelector('.dialog [data-action="modal-cancel"]')), true);
    await click('modal-cancel');
    assert.equal((await state()).draft.archive, initial.saved.archive);
    await choose('archive', false);
    await click('save-settings');
    assert.equal((await state()).saved.archive, initial.saved.archive);
    assert.ok((await state()).settingsError);
    await shot('stage4-settings-invalid.png');
    await choose('archive');
    assert.equal((await state()).saved.archive, initial.saved.archive);
    await ui.click('[data-action="nav"][data-view="tasks"]');
    assert.equal((await state()).modal.type, 'leave');
    await click('modal-cancel');
    assert.notEqual((await state()).draft.archive, initial.saved.archive);
    await click('save-settings');
    const saved = await state();
    assert.notEqual(saved.saved.archive, initial.saved.archive);
    assert.ok(saved.roots.includes(initial.saved.archive) && saved.roots.includes('文档\\短视频工作台\\任务'));
    assert.equal(saved.tasks.find(t => t.id === 'new-task').archiveRoot, initial.saved.archive, '切根只作用于新任务');
    await click('clear-export'); await click('save-settings');
    assert.equal((await state()).saved.export, '');
    await choose('export'); await click('cancel-settings');
    assert.equal((await state()).draft.export, '');
    await choose('archive', false);
    await ui.click('[data-action="nav"][data-view="tasks"]');
    await click('leave-confirm');
    assert.equal((await state()).view, 'tasks');
    assert.equal((await state()).draft.archive, saved.saved.archive);
    report.checks.push('目录选择、取消、校验失败和未保存离开均可操作；保存后保留旧位置，既有任务路径不变，导出目录可留空');

    await click('start-copy'); await click('demo-copy');
    await ui.evaluate(() => window.__studioStage4Preview.freezeCopy());
    assert.equal(await ui.evaluate(() => document.querySelector('[data-action="delete-task"][data-id="new-task"]').disabled), true);
    await shot('stage4-copy-progress.png');
    await ui.click('[data-action="nav"][data-view="settings"]');
    assert.equal((await state()).copy.status, 'copying');
    assert.ok(await ui.evaluate(() => !!document.querySelector('[data-action="save-settings"]')));
    await ui.click('[data-action="nav"][data-view="tasks"]');
    await click('cancel-copy');
    await ui.waitFor(() => window.__studioStage4Preview.getState().copy.status === 'cancelled');
    await shot('stage4-copy-cancelled.png');
    await ui.evaluate(() => window.__studioStage4Preview.failCopy());
    assert.ok((await state()).copyError);
    await shot('stage4-copy-failed.png');
    const attempts = (await state()).copy.attempt;
    await click('retry-copy');
    assert.equal((await state()).copy.attempt, attempts + 1);
    await click('cancel-copy');
    await ui.waitFor(() => window.__studioStage4Preview.getState().copy.status === 'cancelled');
    report.checks.push('复制反馈为非模态，模拟进度时可切设置；复制中禁止删除当前任务；取消/失败/重试状态明确且不标假完成');

    const count = (await state()).tasks.length;
    await ui.click('[data-action="delete-task"][data-id="new-task"]');
    await shot('stage4-delete-confirm.png');
    assert.ok(await ui.evaluate(() => document.querySelector('.dialog').innerText.includes('外部原片和已导出文件保留')));
    await click('modal-cancel');
    assert.equal((await state()).tasks.length, count);
    await ui.evaluate(() => window.__studioStage4Preview.failNextDelete());
    await ui.click('[data-action="delete-task"][data-id="new-task"]');
    await click('delete-confirm');
    assert.equal((await state()).tasks.length, count);
    assert.equal((await state()).modal.type, 'delete-failed');
    await shot('stage4-delete-failed.png');
    await click('delete-retry');
    assert.equal((await state()).tasks.length, count - 1);
    assert.equal((await state()).deleted[0].archive, '已一并回收');
    assert.equal((await state()).externalOriginal, '保留');
    assert.equal((await state()).externalExport, '保留');
    report.checks.push('删除确认列出归档内容；取消保留任务，回收失败保留卡片可重试；成功模拟为任务与归档一起回收，外部源/导出保留');

    await ui.click('[data-action="view-task"][data-id="old-task"]');
    assert.ok(await ui.evaluate(() => document.querySelector('.tree-row.root').innerText.includes('操作流程演示')));
    assert.ok(await ui.evaluate(() => document.querySelector('.task-view').innerText.includes('task.json')));
    assert.ok(await ui.evaluate(() => document.querySelector('.task-view').innerText.includes('文档\\短视频工作台\\任务')));
    await shot('stage4-legacy-task.png');
    await click('open-archive');
    assert.ok(await ui.evaluate(() => document.querySelector('.dialog').innerText.includes('文档\\短视频工作台\\任务\\old-task')));
    await ui.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    assert.equal((await state()).modal, null);
    await click('back');
    assert.equal(await ui.evaluate(() => document.querySelector('[data-action="delete-task"][data-id="future-task"]').disabled), true);
    await ui.click('[data-action="view-task"][data-id="future-task"]');
    assert.ok(await ui.evaluate(() => document.querySelector('.read-only').innerText.includes('只读')));
    await shot('stage4-future-task.png');
    report.checks.push('旧任务视图与原位置入口可操作；较新版本显示只读且禁止删除；此项仅验证设计状态，不代表真实旧数据兼容实现');

    await ui.evaluate(() => window.__studioStage4Preview.reset());
    for (const [name, width, height, zoom] of [
      ['standard', 1536, 900, 1], ['minimum', 818, 594, 1],
      ['125', 1536, 900, 1.25], ['150', 1536, 900, 1.5],
    ]) {
      await ui.zoom(1); await ui.resize(width, height);
      if (name === 'minimum') await ui.waitFor(() => innerWidth < 1000);
      else await ui.waitFor(() => innerWidth === 1536 && innerHeight === 900);
      if (zoom !== 1) {
        await ui.zoom(zoom);
        await ui.waitFor('innerWidth===' + Math.round(width / zoom) + ' && innerHeight===' + Math.round(height / zoom));
      }
      await ui.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const m = await layout(); assertLayout(m); report.layouts.push({ name, zoom, ...m });
      await shot('stage4-settings-' + name + '.png');
    }
    await ui.zoom(1);
    report.audit = await ui.assertIsolation();
    assert.deepEqual(report.audit.errors, []);
    assert.equal(report.audit.blockedNetwork.length, 0);
    assert.equal(report.audit.backendCalls.length, baseline.backendCalls.length, '设计交互不得调用业务后台');
    report.checks.push('设置标准/最小/稳定125%/150%无外壳溢出、44px单列表单右边对齐、操作栏分层；无新增业务调用、网络或越界写入');
  } catch (error) {
    report.error = error.stack;
    report.failureDom = await ui.evaluate(() => document.body.innerText.slice(0, 4500)).catch(() => null);
    report.failureAudit = await ui.audit().catch(() => null);
    await shot('stage4-design-failure.png').catch(() => {});
    throw error;
  } finally {
    report.exit = await ui.close();
    await fs.writeFile(path.join(ui.root, 'stage4-design-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ root: ui.root, checks: report.checks, error: report.error, exit: report.exit, screenshots: report.screenshots.map(s => s.file) }));
  }
  assert.equal(report.exit.code, 0);
  assert.ok(!report.exit.forced);
}
if (require.main === module) main().catch(error => { console.error(error.stack); process.exitCode = 1; });
