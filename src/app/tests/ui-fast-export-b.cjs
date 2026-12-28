'use strict';
// Stage B headless Electron acceptance: lightweight export confirmation,
// single-column result, library cleanup, old-task missing/corrupt cover compat.
// Owned hidden Electron only; isolated profile; never touches user data.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { startElectronUiHarness, appRoot } = require('./helpers/electron-ui-harness.cjs');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha = async file => createHash('sha256').update(await fs.readFile(file)).digest('hex');
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));

async function waitForFile(predicate, { timeoutMs = 30000, intervalMs = 100, message = 'file condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  do {
    try { const value = await predicate(); if (value) return value; } catch (error) { last = error; }
    await sleep(intervalMs);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${message}${last ? ': ' + last.message : ''}`);
}

async function main() {
  const root = path.join(appRoot, 'tests/.cache/stage7', randomUUID());
  const report = {
    root, started: new Date().toISOString(), checks: [], screenshots: [],
    limitations: ['自有隐藏静音 Electron 窗口；离线配音 fixture 与真实 FFmpeg；非人工扬声器听感或真实联网 TTS。'],
  };
  const ui = await startElectronUiHarness({ root, width: 1536, height: 900 });
  const frame = () => ui.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const homeReady = () => ui.waitFor(() => !!document.querySelector('.task-home') && document.querySelector('.task-home').getAttribute('aria-busy') === 'false' && !!document.querySelector('.home-primary-button:not(:disabled)'), { timeoutMs: 20000, message: 'home ready' });
  const shot = async name => {
    await frame();
    const image = await ui.screenshot(name);
    report.screenshots.push(image);
    return image;
  };
  const editInline = async (field, text, index = 1) => {
    await ui.click(`[aria-label="阶段${index}${field}"]`);
    await ui.setInput('.stage5-inline-input', text);
    await ui.evaluate(() => document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await frame();
  };
  try {
    await homeReady();
    await ui.resize(1536, 900);
    await frame();
    assert.deepEqual(await ui.evaluate(() => [...document.querySelectorAll('aside button')].map(node => node.innerText.trim())), ['首页', '素材库', '设置']);

    // 1. Material library: cover/IP entries are gone from tabs, filters and template sections.
    await ui.clickByText('素材库', { selector: 'aside button' });
    await ui.waitFor(() => !!document.querySelector('.library-tabs') && !document.body.innerText.includes('正在读取素材库…'), { timeoutMs: 20000, message: 'material library ready' });
    const tabs = await ui.evaluate(() => [...document.querySelectorAll('.library-tabs button')].map(node => node.innerText.trim()));
    assert.deepEqual(tabs, ['成套模板', '配音', '字幕', '背景音乐', '图片素材']);
    await ui.clickByText('图片素材', { selector: '.library-tabs button' });
    await ui.waitFor(() => document.querySelector('.library-tabs button.active')?.innerText.trim() === '图片素材');
    const imageFilters = await ui.evaluate(() => [...document.querySelectorAll('.image-filters button')].map(node => node.innerText.trim()));
    assert.deepEqual(imageFilters, ['全部', '背景图']);
    assert.equal(await ui.evaluate(() => [...document.querySelectorAll('.heading-actions button')].some(node => node.innerText.trim() === '上传背景图')), true);
    await shot('library-images.png');
    await ui.clickByText('成套模板', { selector: '.library-tabs button' });
    await ui.waitFor(() => document.querySelector('.library-tabs button.active')?.innerText.trim() === '成套模板');
    await ui.clickByText('新建成套模板');
    await ui.waitFor(() => !!document.querySelector('.template-sections'));
    const templateSections = await ui.evaluate(() => [...document.querySelectorAll('.template-sections button')].map(node => node.innerText.trim()));
    assert.deepEqual(templateSections, ['配音', '字幕', '背景音乐', '视频比例']);
    await shot('template-sections.png');
    await ui.click('.library-back');
    await ui.waitFor(() => !!document.querySelector('.library-tabs'));
    report.checks.push('素材库标签仅保留成套模板/配音/字幕/背景音乐/图片素材；图片仅上传背景图与全部/背景图筛选；模板分组无封面');
    await ui.clickByText('首页', { selector: 'aside button' });
    await homeReady();

    // 2. New task: create -> publish lightweight confirmation -> generate -> single-column result.
    const script = '阶段B测试：确认导出只保留成片与口播稿。';
    await ui.click('.task-home-actions .home-primary-button');
    await ui.waitFor(() => !!document.querySelector('.stage5-editor') && !!document.querySelector('.stage5-next:not(:disabled)'), { timeoutMs: 20000, message: 'stage editor ready' });
    await editInline('标签', '确认导出', 1);
    await editInline('口播', script, 1);
    await ui.queueOpenDialog(ui.fixtures.source);
    await ui.click('[aria-label="播放阶段1视频"]');
    await ui.waitFor(() => !document.querySelector('.stage5-column.active .stage5-video-cell.is-empty'), { timeoutMs: 20000, message: 'stage video attached' });
    await ui.click('.stage5-next');
    await ui.waitFor(() => !!document.querySelector('.stage3-publish-settings'), { timeoutMs: 30000, message: 'publish export confirmation page' });
    await ui.waitFor(() => document.querySelector('.stage3-preview video')?.readyState >= 2, { timeoutMs: 120000, message: 'publish A2 preview' });

    const publish = await ui.evaluate(() => {
      const panel = document.querySelector('.stage3-publish-settings');
      const page = document.querySelector('.stage3-page');
      const checkbox = panel.querySelector('input[type="checkbox"]');
      return {
        panelLabel: panel.getAttribute('aria-label'),
        groupHeadings: [...panel.querySelectorAll('.stage3-group h2')].map(node => node.innerText.trim()),
        selectIds: [...panel.querySelectorAll('.el-select')].map(node => node.id || node.querySelector('input')?.id || ''),
        checkboxText: panel.querySelector('.stage3-check')?.innerText.trim(),
        checkboxChecked: checkbox?.checked,
        confirmText: panel.querySelector('.stage3-footer button')?.innerText.trim(),
        previewVideo: !!document.querySelector('.stage3-preview video'),
        previewPanel: !!document.querySelector('.stage3-preview'),
        oldCoverNodes: page.querySelectorAll('.cover-studio, .platform-tabs, .platform-pills, #stage3-cover-title, .cover-options, .cover-live').length,
        text: panel.innerText,
        pageText: page.innerText,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });
    assert.equal(publish.panelLabel, '导出确认');
    assert.deepEqual(publish.groupHeadings, ['视频参数', '导出选项']);
    assert.deepEqual(publish.selectIds, ['stage3-aspect', 'stage6-resolution', 'stage6-fps']);
    assert.equal(publish.checkboxText, '同时导出口播稿');
    assert.equal(publish.checkboxChecked, true);
    assert.equal(publish.confirmText, '确认并生成');
    assert.equal(publish.previewVideo, true);
    assert.equal(publish.previewPanel, true);
    assert.equal(publish.oldCoverNodes, 0);
    for (const forbidden of ['封面', '平台素材', '小红书', '抖音', '视频号']) {
      assert.equal(publish.text.includes(forbidden), false, `publish right panel must not contain ${forbidden}`);
      assert.equal(publish.pageText.includes(forbidden), false, `publish page must not contain ${forbidden}`);
    }
    assert.ok(publish.scrollWidth <= publish.clientWidth + 1, 'publish page must not overflow horizontally');
    // Export-script checkbox remains live and returns to the desired enabled state.
    await ui.click('.stage3-publish-settings .stage3-check input');
    await ui.waitFor(() => document.querySelector('.stage3-publish-settings input[type="checkbox"]')?.checked === false);
    await ui.click('.stage3-publish-settings .stage3-check input');
    await ui.waitFor(() => document.querySelector('.stage3-publish-settings input[type="checkbox"]')?.checked === true);
    await shot('publish-export-confirm.png');
    report.publish = publish;
    report.checks.push('发布页保留左侧 A2 预览；右侧仅画幅/分辨率/帧率、同时导出口播稿与确认并生成；无封面/平台节点与文字');

    await ui.clickByText('确认并生成', { selector: '.stage3-publish-settings button' });
    await ui.waitFor(() => !!document.querySelector('.stage3-result'), { timeoutMs: 180000, message: 'generated result page' });
    await ui.waitFor(() => document.querySelector('.stage3-preview video')?.readyState >= 1, { timeoutMs: 30000, message: 'result video loaded' });
    const result = await ui.evaluate(() => {
      const page = document.querySelector('.stage3-result');
      const workspace = page.querySelector('.stage3-workspace');
      const video = page.querySelector('.stage3-preview video');
      return {
        workspaceClasses: [...workspace.classList],
        workspaceChildren: workspace.children.length,
        panelCount: page.querySelectorAll('.stage3-panel').length,
        publishPanel: !!page.querySelector('.stage3-publish-settings'),
        oldCoverNodes: page.querySelectorAll('.cover-studio, .platform-tabs, #stage3-cover-title, .cover-live, .platform-layout').length,
        buttons: [...page.querySelectorAll('.stage3-actions button')].map(node => ({ text: node.innerText.trim(), label: node.getAttribute('aria-label') || '', disabled: node.disabled })),
        text: page.innerText,
        videoReadyState: video?.readyState,
        videoWidth: video?.videoWidth,
        videoHeight: video?.videoHeight,
        videoSrc: video?.src || '',
      };
    });
    assert.ok(result.workspaceClasses.includes('stage3-workspace-single'));
    assert.equal(result.workspaceChildren, 1);
    assert.equal(result.panelCount, 1);
    assert.equal(result.publishPanel, false);
    assert.equal(result.oldCoverNodes, 0);
    assert.deepEqual(result.buttons.map(item => item.text), ['继续编辑', '导出成片', '返回任务']);
    assert.ok(result.buttons.every(item => !item.disabled));
    assert.equal(result.buttons[0].label, '继续编辑');
    assert.equal(result.buttons[2].label, '返回任务');
    assert.ok(result.videoReadyState >= 1 && result.videoWidth > 0 && result.videoHeight > 0);
    assert.match(result.videoSrc, /^studio-media:/);
    for (const forbidden of ['封面', '平台素材', '小红书', '抖音', '视频号']) {
      assert.equal(result.text.includes(forbidden), false, `result page must not contain ${forbidden}`);
    }
    await shot('result-single-column.png');
    report.result = result;

    // New task archive: original copied, final.mp4/meta/script present, no platform assets.
    const workspaceSettings = await ui.evaluate(() => window.studio.getWorkspaceSettings());
    report.workspaceSettings = workspaceSettings;
    const tasks = await ui.evaluate(() => window.studio.listTasks());
    const generated = tasks.items.find(item => item.status === 'completed');
    assert.ok(generated, 'generated task should be listed');
    const generatedId = generated.id;
    const generatedFolder = path.join(workspaceSettings.archiveRoot, generatedId);
    report.generated = { id: generatedId, folder: generatedFolder };
    const meta = await readJson(path.join(generatedFolder, 'meta.json'));
    assert.equal(meta.status, 'completed');
    assert.equal(meta.settings.exportScript, true);
    for (const key of ['coverTitle', 'coverStyle', 'platforms', 'coverSource']) assert.equal(Object.hasOwn(meta.settings, key), false, key);
    assert.equal(await fs.stat(path.join(generatedFolder, '平台素材')).then(() => true, () => false), false);
    assert.ok((await fs.stat(path.join(generatedFolder, '成片', 'final.mp4'))).size > 0);
    assert.equal(await fs.readFile(path.join(generatedFolder, '口播稿.txt'), 'utf8'), script);
    const archivedSource = path.join(generatedFolder, ...meta.sources[0].relative.split('/'));
    assert.equal(await sha(archivedSource), await sha(ui.fixtures.source), '原片必须仅复制且归档字节一致');
    assert.ok((await fs.stat(path.join(generatedFolder, 'meta.json'))).size > 0);
    report.checks.push('新任务原片按字节复制归档；成片/final.mp4、口播稿.txt、meta.json 齐全；settings 无封面/平台字段且无平台素材目录');

    // 3. Result export: bundle only, with script, no platform cover files.
    const exportRoot = path.join(ui.root, 'exports');
    await fs.mkdir(exportRoot, { recursive: true });
    await ui.queueOpenDialog(exportRoot);
    await ui.clickByText('导出成片', { selector: '.stage3-actions button' });
    await ui.waitFor(() => [...document.querySelectorAll('.studio-toast')].some(node => node.innerText.includes('已导出')), { timeoutMs: 30000, message: 'export success toast' });
    const exported = await waitForFile(async () => {
      const rows = await fs.readdir(exportRoot);
      return rows.length === 1 ? path.join(exportRoot, rows[0]) : null;
    }, { message: 'new export directory' });
    const exportedNames = (await fs.readdir(exported)).sort();
    assert.deepEqual(exportedNames, ['口播稿.txt', '成片.mp4']);
    assert.equal(await sha(path.join(exported, '成片.mp4')), await sha(path.join(generatedFolder, '成片', 'final.mp4')));
    assert.equal(await fs.readFile(path.join(exported, '口播稿.txt'), 'utf8'), script);
    report.generated.exported = { folder: exported, files: exportedNames };
    await shot('result-exported.png');
    report.checks.push('结果页导出成片仅生成 成片.mp4 + 口播稿.txt；字节与归档一致且无平台封面文件');

    // 4. Result toolbar actions: 继续编辑 / 返回任务.
    await ui.clickByText('继续编辑', { selector: '.stage3-actions button' });
    await ui.waitFor(() => !!document.querySelector('.app.stage5-mode') && !!document.querySelector('.stage5-editor'), { timeoutMs: 20000, message: 'continue editing' });
    assert.equal(await ui.evaluate(script => {
      const editor = document.querySelector('.stage5-editor');
      return [...document.querySelectorAll('textarea')].some(node => node.value.includes(script)) || editor.innerText.includes(script);
    }, script), true, 'continue editing should restore current script');
    await ui.clickByText('首页', { selector: 'aside button' });
    await homeReady();
    await ui.click(`[data-task-id="${generatedId}"] [aria-label^="打开任务："]`);
    await ui.waitFor(() => !!document.querySelector('.stage3-read-only'), { timeoutMs: 30000, message: 'reopen saved task preview' });
    await ui.waitFor(() => document.querySelector('.stage3-read-only .stage3-workspace-single video')?.readyState >= 1, { timeoutMs: 20000, message: 'saved task preview video' });
    await ui.clickByText('继续编辑', { selector: '.stage3-actions button' });
    await ui.waitFor(() => !!document.querySelector('.stage3-result'), { timeoutMs: 30000, message: 'continue editing opens result page' });
    await ui.clickByText('返回任务', { selector: '.stage3-actions button' });
    await homeReady();
    report.checks.push('结果页「继续编辑」恢复当前稿件；首页重开进入单栏只读预览，继续编辑回到结果页，「返回任务」回到首页');

    // 5. Old tasks: missing or corrupt covers never block opening; export attaches archived legacy JPG only.
    const oldRoot = workspaceSettings.archiveRoot;
    await fs.mkdir(oldRoot, { recursive: true });
    const oldBase = async ({ id, name, inputVideo, settings, assets, coverFolder }) => {
      const folder = path.join(oldRoot, id);
      await fs.mkdir(path.join(folder, '成片'), { recursive: true });
      await fs.copyFile(ui.fixtures.source, path.join(folder, '成片', 'final.mp4'));
      await fs.writeFile(path.join(folder, '口播稿.txt'), `旧任务口播稿：${name}`);
      if (coverFolder) await fs.mkdir(coverFolder, { recursive: true });
      const record = {
        id, created: '2026-12-01T00:00:00.000Z', name, status: 'completed',
        inputVideo, inputMusic: null, settings, assets,
        report: { source_seconds: 1.5, voice_seconds: 1.3, output_seconds: 1.5, speed: 1, width: 320, height: 480, aspect: '9:16' },
      };
      await fs.writeFile(path.join(folder, 'task.json'), JSON.stringify(record, null, 2));
      return folder;
    };
    const legacyId = `2026-12-01T00-00-00-000Z-${randomUUID().slice(0, 8)}`;
    const legacyMissing = await oldBase({
      id: legacyId, name: '旧任务缺图兼容', inputVideo: ui.fixtures.source,
      settings: {
        voice: 'zh-CN-XiaoxiaoNeural', rate: 1, tts: { provider: 'edge' }, subtitle: false, subtitleMask: false,
        videoAspect: '9:16', music: false, volume: .1, musicSpeed: 1, exportScript: false,
        coverTitle: '旧标题', coverStyle: 'vignette', platforms: ['xiaohongshu'],
        coverSource: { version: 1, kind: 'image', source_id: 'single-source', original_seconds: 0, final_seconds: 0,
          image_ref: '任务素材/cover-image-11111111-1111-4111-8111-111111111111.png', snapshot: { name: '缺失旧图' } },
      },
      assets: { logo: '任务素材/logo-missing.png', mask: '任务素材/mask-missing.png', coverFont: 'missing.ttf' },
    });
    const legacyMissingBytes = await fs.readFile(path.join(legacyMissing, 'task.json'));

    const archivedCover = Buffer.from('legacy-corrupt-cover-bytes-not-a-jpeg');
    const legacyCoverId = `2026-12-01T00-00-01-000Z-${randomUUID().slice(0, 8)}`;
    const legacyWithCover = await oldBase({
      id: legacyCoverId, name: '旧任务旧归档', inputVideo: ui.fixtures.source,
      settings: {
        voice: 'zh-CN-XiaoxiaoNeural', rate: 1, tts: { provider: 'edge' }, subtitle: false, subtitleMask: false,
        videoAspect: '9:16', music: false, volume: .1, musicSpeed: 1, exportScript: true,
        coverTitle: '旧标题', coverStyle: 'color', platforms: ['xiaohongshu', 'douyin'],
        coverSource: { version: 1, kind: 'original', source_id: 'single-source', original_seconds: 0, final_seconds: 0,
          image_ref: null, snapshot: {} },
      },
      assets: { mask: '任务素材/mask-corrupt.png', coverFont: 'missing.ttf' },
      coverFolder: path.join(oldRoot, legacyCoverId, '平台素材', '小红书'),
    });
    const legacyCoverFile = path.join(legacyWithCover, '平台素材', '小红书', '封面.jpg');
    await fs.writeFile(legacyCoverFile, archivedCover);
    await fs.writeFile(path.join(legacyWithCover, '平台素材', '小红书', '编辑数据.json'), '{"cover_text":"旧封面"}');
    const legacyCoverRecordBytes = await fs.readFile(path.join(legacyWithCover, 'task.json'));
    const legacyMask = path.join(legacyWithCover, '任务素材', 'mask-corrupt.png');
    await fs.mkdir(path.dirname(legacyMask), { recursive: true });
    await fs.writeFile(legacyMask, Buffer.from('corrupt-mask-bytes'));

    await ui.click('[aria-label="刷新任务"]');
    await homeReady();
    await ui.waitFor(() => document.querySelectorAll('.home-task-card').length >= 3, { timeoutMs: 15000, message: 'old tasks visible' });

    await ui.click(`[data-task-id="${legacyId}"] [aria-label^="打开任务："]`);
    await ui.waitFor(() => !!document.querySelector('.stage3-read-only'), { timeoutMs: 30000, message: 'old task with missing cover opens preview' });
    await ui.waitFor(() => document.querySelector('.stage3-read-only video')?.readyState >= 1, { timeoutMs: 20000, message: 'old missing-cover preview video loaded' });
    const oldMissingState = await ui.evaluate(() => ({
      readOnly: !!document.querySelector('.stage3-read-only'),
      single: document.querySelector('.stage3-workspace')?.classList.contains('stage3-workspace-single'),
      videoReady: document.querySelector('.stage3-preview video')?.readyState,
      oldCoverNodes: document.querySelectorAll('.cover-studio, .platform-tabs, .stage3-saved-cover, #stage3-cover-title').length,
      errorToast: [...document.querySelectorAll('.studio-toast.el-message--error')].map(node => node.innerText).join(' '),
      bodyHasOpenError: document.body.innerText.includes('无法打开任务'),
      actions: [...document.querySelectorAll('.stage3-actions button')].map(node => node.innerText.trim()).filter(Boolean),
    }));
    assert.equal(oldMissingState.readOnly, true);
    assert.equal(oldMissingState.single, true);
    assert.ok(oldMissingState.videoReady >= 1);
    assert.equal(oldMissingState.oldCoverNodes, 0);
    assert.equal(oldMissingState.errorToast, '');
    assert.equal(oldMissingState.bodyHasOpenError, false);
    assert.ok(oldMissingState.actions.includes('继续编辑') && oldMissingState.actions.includes('导出成片'));
    // load-task must also ignore the missing legacy cover assets and still restore the result page.
    await ui.clickByText('继续编辑', { selector: '.stage3-actions button' });
    await ui.waitFor(() => !!document.querySelector('.stage3-result'), { timeoutMs: 30000, message: 'old task load-task opens result' });
    await ui.waitFor(() => document.querySelector('.stage3-preview video')?.readyState >= 1, { timeoutMs: 20000, message: 'old missing-cover result loaded' });
    assert.equal(await ui.evaluate(() => document.body.innerText.includes('无法打开任务') || [...document.querySelectorAll('.studio-toast.el-message--error')].some(node => node.innerText.includes('封面'))), false);
    assert.deepEqual(await fs.readFile(path.join(legacyMissing, 'task.json')), legacyMissingBytes, '旧任务 task.json 字节不得改写');
    await shot('old-task-missing-cover.png');
    await ui.clickByText('返回任务', { selector: '.stage3-actions button' });
    await homeReady();

    await ui.click(`[data-task-id="${legacyCoverId}"] [aria-label^="打开任务："]`);
    await ui.waitFor(() => !!document.querySelector('.stage3-read-only'), { timeoutMs: 30000, message: 'old task with corrupt archived cover opens preview' });
    await ui.waitFor(() => document.querySelector('.stage3-read-only video')?.readyState >= 1, { timeoutMs: 20000, message: 'old corrupt-cover preview loaded' });
    await ui.clickByText('继续编辑', { selector: '.stage3-actions button' });
    await ui.waitFor(() => !!document.querySelector('.stage3-result'), { timeoutMs: 30000, message: 'old corrupt-cover load-task result' });
    await ui.waitFor(() => document.querySelector('.stage3-preview video')?.readyState >= 1, { timeoutMs: 20000, message: 'old task preview loaded' });
    const oldCoverExportRoot = path.join(ui.root, 'old-exports');
    await fs.mkdir(oldCoverExportRoot, { recursive: true });
    await ui.queueOpenDialog(oldCoverExportRoot);
    await ui.clickByText('导出成片', { selector: '.stage3-actions button' });
    const oldExported = await waitForFile(async () => {
      const rows = await fs.readdir(oldCoverExportRoot);
      if (rows.length !== 1) return null;
      const folder = path.join(oldCoverExportRoot, rows[0]);
      const names = await fs.readdir(folder);
      if (!['口播稿.txt', '小红书-封面.jpg', '成片.mp4'].every(name => names.includes(name))) return null;
      const cover = await fs.readFile(path.join(folder, '小红书-封面.jpg')).catch(() => null);
      const script = await fs.readFile(path.join(folder, '口播稿.txt'), 'utf8').catch(() => '');
      const final = await fs.stat(path.join(folder, '成片.mp4')).then(stat => stat.size).catch(() => 0);
      return cover?.equals(archivedCover) && script === '旧任务口播稿：旧任务旧归档' && final > 0 ? folder : null;
    }, { timeoutMs: 30000, message: 'old task export complete' });
    const oldExportedNames = (await fs.readdir(oldExported)).sort();
    assert.deepEqual(oldExportedNames, ['口播稿.txt', '小红书-封面.jpg', '成片.mp4']);
    assert.deepEqual(await fs.readFile(path.join(oldExported, '小红书-封面.jpg')), archivedCover, '旧归档封面按字节继续附带复制');
    assert.deepEqual(await fs.readFile(legacyCoverFile), archivedCover, '旧归档封面原字节不得被改写');
    assert.deepEqual(await fs.readFile(path.join(legacyWithCover, 'task.json')), legacyCoverRecordBytes, '旧任务 task.json 字节不得改写');
    assert.equal(await fs.stat(path.join(oldExported, '抖音-封面.jpg')).then(() => true, () => false), false);
    await shot('old-task-legacy-cover-export.png');
    report.oldTasks = {
      missing: { id: legacyId, opened: true },
      archivedCover: { id: legacyCoverId, exported: oldExported, files: oldExportedNames, coverSha256: await sha(path.join(oldExported, '小红书-封面.jpg')) },
    };
    report.checks.push('旧任务封面缺失或损坏归档均不阻断打开，task.json 字节不变；旧任务 bundle 导出附带已有旧封面 JPG 且不改写归档');

    report.audit = await ui.assertIsolation();
    assert.deepEqual(report.audit.errors, []);
    assert.equal(report.audit.windows.length, 1);
    assert.equal(report.audit.menuRemoved, true);
    assert.ok(report.audit.backendCalls.some(call => call.kind === 'stage-media'), 'real media render should run in acceptance');
    assert.ok(report.screenshots.every(image => image.bytes > 10000 && image.width >= 800 && image.height >= 600));
    report.checks.push('真实隔离隐藏静音 Electron 窗口、真实 IPC/FFmpeg、无 console error 或越界写入；截图均非空');
    report.passed = true;
  } catch (error) {
    report.error = error.stack;
    report.body = await ui.evaluate(() => document.body.innerText).catch(() => null);
    throw error;
  } finally {
    report.exit = await ui.close();
    report.finished = new Date().toISOString();
    await fs.writeFile(path.join(root, 'fast-export-b-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ root, passed: !!report.passed, error: report.error, exit: report.exit, checks: report.checks.length }));
  }
  assert.equal(report.exit.code, 0);
  assert.ok(!report.exit.forced);
}

if (require.main === module) main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
module.exports = { main };
