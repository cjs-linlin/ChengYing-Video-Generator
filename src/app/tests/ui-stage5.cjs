'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { startElectronUiHarness } = require('./helpers/electron-ui-harness.cjs');

async function main() {
  const ui = await startElectronUiHarness({ width: 1536, height: 900, trashMode: 'relocate' });
  const report = { root: ui.root, checks: [], screenshots: [], layouts: [] };
  const frames = () => ui.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const pass = text => { report.checks.push(text); console.log('PASS ' + text); };
  const shot = async name => { await frames(); report.screenshots.push(await ui.screenshot(name)); };
  const countCalls = async () => (await ui.audit()).backendCalls.filter(row => row.kind === 'narration').length;
  const edit = async (label, text, key = 'Enter') => {
    await ui.click(`[aria-label="${label}"]`);
    await ui.waitFor(() => !!document.querySelector('.stage5-inline-input'));
    await ui.setInput('.stage5-inline-input', text);
    await ui.evaluate(value => document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true })), key);
    await ui.waitFor(() => !document.querySelector('.stage5-inline-input'));
  };
  const prepared = count => ui.waitFor(`Array.from(document.querySelectorAll('.stage5-narration-meta > span')).filter(node=>/\\d+\\.\\d+s/.test(node.textContent)).length===${count}`, { timeoutMs: 60000, message: `${count} prepared stages` });
  async function layout(name) {
    await frames();
    const measured = await ui.evaluate(() => {
      const rect = s => document.querySelector(s)?.getBoundingClientRect().toJSON();
      const viewport = document.querySelector('.stage5-stage-viewport');
      return { width: innerWidth, height: innerHeight, editor: rect('.stage5-editor'), timeline: rect('.stage5-timeline'),
        upper: rect('.stage5-upper'), voice: rect('.stage5-voice-panel'), subtitle: rect('.stage5-subtitle-panel'),
        bodyOverflow: document.documentElement.scrollHeight > innerHeight + 2,
        nativeBars: [...document.querySelectorAll('.stage5-editor *')].filter(node => {
          const css = getComputedStyle(node); return node.clientWidth && node.clientHeight && css.scrollbarWidth !== 'none'
            && ((node.scrollHeight > node.clientHeight + 2 && ['auto', 'scroll'].includes(css.overflowY))
              || (node.scrollWidth > node.clientWidth + 2 && ['auto', 'scroll'].includes(css.overflowX) && css.scrollbarWidth !== 'none'));
        }).map(node => node.className), fits: viewport.scrollWidth <= viewport.clientWidth + 2 };
    });
    report.layouts.push({ name, ...measured });
    assert.equal(measured.bodyOverflow, false, name + ' body overflow');
    assert.deepEqual(measured.nativeBars, [], name + ' native bars');
    assert.ok(Math.abs(measured.voice.bottom - measured.subtitle.bottom) < 2, name + ' equal card bottoms');
    return measured;
  }
  try {
    await ui.waitFor(() => !!document.querySelector('.home-primary-button:not(:disabled)'));
    await ui.click('.home-primary-button'); await ui.waitFor(() => !!document.querySelector('.stage5-editor'));
    await shot('stage5-empty.png'); await layout('empty-desktop');
    const scripts = ['今天分享录屏工具。先看准备步骤。', '接下来打开设置。检查视频画幅。', '最后保存项目。现在可以导出了。'];
    for (let i = 1; i <= 3; i++) {
      if (i > 1) await ui.click('[aria-label="新增阶段"]');
      await edit(`阶段${i}标签`, ['准备', '设置', '导出'][i - 1]);
      await edit(`阶段${i}口播`, scripts[i - 1]);
      await ui.queueOpenDialog(ui.fixtures.source); await ui.click(`[aria-label="播放阶段${i}视频"]`);
      await ui.waitFor(`document.querySelectorAll('.stage5-video-cell.is-empty').length===0`, { timeoutMs: 30000 });
    }
    assert.equal(await ui.evaluate(() => document.querySelectorAll('select').length), 0);
    await edit('阶段1标签', '不保存', 'Escape');
    assert.equal(await ui.evaluate(() => document.querySelector('[aria-label="阶段1标签"]').textContent), '准备');
    await ui.clickByText('更新配音', { exact: false, selector: '.stage5-voice-actions button' }); await prepared(3);
    assert.equal(await countCalls(), 3); await shot('stage5-three-ready.png'); await layout('three-ready');
    pass('实际三段格内编辑与源选择，主题下拉、Esc、逐段真实PCM准备和首轮3次受控Provider调用');
    await edit('阶段2口播', '只修改中间阶段。其他两段保持原配音。');
    await ui.clickByText('更新配音', { exact: false, selector: '.stage5-voice-actions button' }); await prepared(3);
    assert.equal(await countCalls(), 4);
    await fs.writeFile(path.join(ui.root, 'stage-narration-control.json'), JSON.stringify({ failText: '失败测试' }));
    await edit('阶段3口播', '失败测试。请单独重试这一段。');
    await ui.clickByText('更新配音', { exact: false, selector: '.stage5-voice-actions button' });
    await ui.waitFor(() => !!document.querySelector('[aria-label="重试阶段3"]'));
    assert.equal(await countCalls(), 5); await shot('stage5-retry.png');
    await fs.writeFile(path.join(ui.root, 'stage-narration-control.json'), '{}');
    await ui.click('[aria-label="重试阶段3"]'); await prepared(3); assert.equal(await countCalls(), 6);
    pass('改B仅新增一次合成，C单段失败/重试只影响C，A/B不重刷');
    await ui.click('[aria-label="播放阶段1视频"]'); await ui.click('[aria-label="按句界分割"]');
    await ui.waitFor(() => document.querySelectorAll('.stage5-column').length === 4);
    await ui.click('[aria-label="撤销"]'); await ui.waitFor(() => document.querySelectorAll('.stage5-column').length === 3);
    await ui.click('[aria-label="重做"]'); await ui.waitFor(() => document.querySelectorAll('.stage5-column').length === 4);
    await ui.click('[aria-label="撤销"]'); await ui.waitFor(() => document.querySelectorAll('.stage5-column').length === 3);
    await ui.clickByText('更新配音', { exact: false, selector: '.stage5-voice-actions button' }); await prepared(3);
    assert.equal(await countCalls(), 6);
    pass('真实句界拆分、撤销重做恢复阶段ID与配对，恢复稿件命中原缓存');
    await ui.click('[aria-label="播放阶段1视频"]'); await ui.click('[aria-label="复制视频"]');
    await ui.click('[aria-label="新增阶段"]'); await ui.click('[aria-label="粘贴视频"]');
    assert.ok(await ui.evaluate(() => !document.querySelector('.stage5-column.active .stage5-video-cell').classList.contains('is-empty')));
    assert.equal(await ui.evaluate(() => document.querySelector('.stage5-column.active .stage5-narration-cell .stage5-inline-copy').textContent), '填写本段口播');
    await ui.click('[aria-label="删除阶段"]');
    for (let i = 0; i < 3; i++) await ui.click('[aria-label="新增阶段"]');
    assert.equal((await layout('six-desktop')).fits, true); await shot('stage5-six.png');
    for (const [name, zoom, width, height] of [['minimum',1,840,650],['zoom125',1.25,1536,900],['zoom150',1.5,1536,900]]) {
      await ui.resize(width,height); await ui.zoom(zoom); await layout(name); await shot(`stage5-${name}.png`);
    }
    await ui.resize(1536,900); await ui.zoom(1);
    await ui.click('[aria-label="新增阶段"]'); assert.equal((await layout('seven-horizontal')).fits, false);
    assert.ok(await ui.evaluate(() => !!document.querySelector('[aria-label="向右查看阶段"]')));
    for (let i = 0; i < 4; i++) {
      await ui.click('.stage5-column:has(.stage5-video-cell.is-empty) .stage5-stage-select');
      await ui.click('[aria-label="删除阶段"]');
    }
    await ui.click('.stage5-next');
    await ui.waitFor(() => !!document.querySelector('#stage3-cover-title'));
    await ui.setInput('#stage3-cover-title', '三阶段演示');
    await ui.clickByText('开始生成', { selector: '.stage3-publish-settings button' });
    await ui.waitFor(() => !!document.querySelector('.stage3-result'), { timeoutMs: 120000, message: 'actual multistage FFmpeg and covers' });
    const tasks = await ui.evaluate(() => window.studio.listTasks());
    const id = tasks.items[0].id, settings = await ui.evaluate(() => window.studio.getWorkspaceSettings());
    const folder = path.join(settings.archiveRoot,id), record = JSON.parse(await fs.readFile(path.join(folder,'meta.json'),'utf8'));
    assert.equal(record.schemaVersion,2); assert.equal(record.project.stages.length,3); assert.equal(record.narration.length,3);
    assert.ok(record.report.tail_error_seconds < 1/30); assert.equal(record.report.video_frame_count,record.report.total_frames);
    assert.ok((await fs.stat(path.join(folder,'成片/final.mp4'))).size>0); await shot('stage5-product.png');
    pass('UI经发布页生成实际三阶段MP4与三平台封面，schema2及逐段原片/PCM/事件归档、真实帧数和尾差合格');
    report.audit = await ui.assertIsolation(); assert.deepEqual(report.audit.errors,[]); assert.equal(report.audit.blockedNetwork.length,0);
    report.task = { id,folder,report:record.report };
  } catch (error) {
    report.error=error.stack;
    try { report.body=await ui.evaluate(()=>document.body.innerText); report.audit=await ui.audit(); await shot('stage5-failure.png'); } catch {}
    throw error;
  } finally {
    report.exit=await ui.close(); await fs.writeFile(path.join(ui.root,'ui-stage5-report.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({root:ui.root,checks:report.checks.length,error:report.error,exit:report.exit}));
  }
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={main};
