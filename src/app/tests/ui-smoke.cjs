'use strict';

// Run explicitly: node tests/ui-smoke.cjs. This is not a node:test entry.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { startElectronUiHarness } = require('./helpers/electron-ui-harness.cjs');

async function main() {
  const ui = await startElectronUiHarness();
  const report = { root: ui.root, pid: ui.pid, screenshots: [], checks: [] };
  try {
    await ui.waitFor(()=>!!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));
    await ui.click('.task-home-actions .home-primary-button');
    await ui.waitFor(() => !!document.querySelector('.app.creation-mode') && !!window.studio, { message: '真实创建页与 preload IPC' });
    const taskList = await ui.evaluate(() => window.studio.listTasks());
    assert.deepEqual(taskList.items, []); assert.ok(Array.isArray(taskList.warnings));
    const voices = await ui.evaluate(() => window.studio.listVoices());
    assert.equal(voices.live, true);
    assert.equal(voices.voices[0].id, 'zh-CN-XiaoxiaoNeural');
    report.checks.push('空白隔离任务目录；受控中文配音列表经过真实 IPC');
    report.createLayout = await ui.evaluate(() => ({
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      document: { width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth },
      controls: [...document.querySelectorAll('aside button')].map(node => { const box = node.getBoundingClientRect(); return { text: node.innerText.trim(), x: box.x, y: box.y, width: box.width, height: box.height }; }),
    }));
    assert.ok(report.createLayout.document.scrollWidth <= report.createLayout.document.width + 1, '创建页不应水平溢出');
    report.screenshots.push(await ui.screenshot('baseline-create.png'));
    await ui.clickByText('素材库', { selector: 'aside button' });
    await ui.waitFor(() => !!document.querySelector('.library-tabs') && !document.body.innerText.includes('正在读取素材库…'), { message: '真实素材库' });
    for (const label of ['字幕', '背景音乐', '封面', '图片素材', '配音']) {
      await ui.clickByText(label, { selector: '.library-tabs button' });
      await ui.waitFor(`document.querySelector('.library-tabs button.active')?.innerText.trim() === ${JSON.stringify(label)}`);
    }
    report.checks.push('素材库五类分区通过 DOM 控件切换');
    report.screenshots.push(await ui.screenshot('baseline-library.png'));
    await ui.clickByText('新建配音配置');
    await ui.setInput('.editor-fields input', '隔离 UI 试听');
    await ui.clickByText('试听音色');
    await ui.waitFor(() => { const player = document.querySelector('.sound-preview audio'); return player?.readyState >= 2 && player.duration > 0 && !player.paused; }, { timeoutMs: 20000, message: '受控音频真实 DOM 加载和静音播放' });
    report.checks.push('配音编辑、输入与受控试听真实 DOM 播放；窗口音频静音');
    report.audit = await ui.assertIsolation();
    assert.equal(report.audit.outsideWrites.length, 0);
    assert.equal(report.audit.windows.length, 1);
    assert.equal(report.audit.blockedNetwork.length, 0, '基线不应发起外部网络请求');
    assert.ok(report.audit.writes.length > 0, '真实素材库应在隔离目录产生写入');
    assert.deepEqual(report.audit.errors, []);
    for (const screenshot of report.screenshots) {
      assert.ok(screenshot.bytes > 10000, '截图应包含页面内容');
      assert.ok(screenshot.width >= 800 && screenshot.height >= 600);
    }
    report.checks.push('应用目录、写入及窗口隐藏/静音断言通过；页面截图非空');
  } finally {
    report.exit = await ui.close();
    report.logs = ui.logs();
    await fs.writeFile(path.join(ui.root, 'smoke-report.json'), JSON.stringify(report, null, 2));
  }
  assert.equal(report.exit.code, 0);
  assert.ok(!report.exit.forced, '测试 Electron 应正常退出');
  console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
module.exports = { main };
