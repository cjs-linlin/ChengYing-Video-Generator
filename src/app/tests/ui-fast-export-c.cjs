'use strict';
// Stage C headless Electron acceptance: shared PNG stage labels, 300ms live
// preview, publish A2 preview reuse/audio, export/cache cleanliness.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const { startElectronUiHarness, appRoot } = require('./helpers/electron-ui-harness.cjs');
const { installProbe } = require('./a2-frontend-benchmark.cjs');
const { labelKey } = require('../desktop/core/label-service.cjs');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha = async file => createHash('sha256').update(await fs.readFile(file)).digest('hex');
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));

async function waitForCondition(predicate, { timeoutMs = 30000, intervalMs = 75, message = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  do {
    try { const value = await predicate(); if (value) return value; } catch (error) { last = error; }
    await sleep(intervalMs);
  } while (Date.now() < deadline);
  throw new Error(`Timed out waiting for ${message}${last ? ': ' + last.message : ''}`);
}
async function listFilesRecursive(root) {
  const result = [];
  async function visit(folder) {
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) await visit(file);
      else result.push({ name: entry.name, relative: path.relative(root, file), file, size: (await fs.stat(file)).size });
    }
  }
  await visit(root);
  return result;
}
function validPngHeader(buffer) {
  return buffer.length >= 24
    && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    && buffer.subarray(8, 16).equals(Buffer.from([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]))
    && buffer.readUInt32BE(16) > 0 && buffer.readUInt32BE(20) > 0;
}
function labelCacheDirOf(root) {
  return path.join(root, 'app-data', 'short-video-desktop', 'label-cache');
}

async function main() {
  const root = path.join(__dirname, '.cache', 'stage7', `fast-export-c-${randomUUID()}`);
  const cacheDir = labelCacheDirOf(root);
  const report = {
    root, cacheDir, started: new Date().toISOString(), checks: [], screenshots: [], labelRequests: [],
    limitations: ['自有隐藏静音 Electron；离线配音 fixture 与真实 FFmpeg/Pillow；非人工扬声器听感或联网 TTS。'],
  };
  const ui = await startElectronUiHarness({ root, width: 1536, height: 900 });
  const runtime = createRuntimeLocator({ appRoot });
  const pythonBackend = runtime.backend('media');
  const frame = () => ui.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const shot = async name => { await frame(); const image = await ui.screenshot(name); report.screenshots.push(image); return image; };
  const labelImageInfo = () => ui.evaluate(() => {
    const img = document.querySelector('.stage5-media-canvas .stage5-label-image');
    return img ? {
      src: img.getAttribute('src') || '', complete: img.complete,
      width: img.naturalWidth, height: img.naturalHeight,
      domTagCount: document.querySelectorAll('.stage5-phone-tag').length,
    } : null;
  });
  const publishLabelInfo = () => ui.evaluate(() => {
    const img = document.querySelector('.stage3-preview .stage5-label-image');
    return img ? { src: img.getAttribute('src') || '', complete: img.complete, width: img.naturalWidth, height: img.naturalHeight } : null;
  });
  const waitEditorLabel = async previousSrc => {
    const info = await waitForCondition(async () => {
      const now = await labelImageInfo();
      return now && now.complete && now.width > 0 && now.height > 0 && (!previousSrc || now.src !== previousSrc) ? now : null;
    }, { timeoutMs: 30000, message: 'editor label PNG' });
    await frame();
    return info;
  };
  const auditSummary = async () => {
    const audit = await ui.audit();
    const labels = audit.taskIpc.filter(row => row.channel === 'prepare-stage-label');
    return {
      audit,
      labelIpc: labels.length,
      labelRequests: labels.map(row => row.facts),
      syncIpc: audit.taskIpc.filter(row => row.channel === 'sync-stage-draft').length,
      frontendIpc: audit.taskIpc.filter(row => row.channel === 'prepare-frontend-preview').length,
      labelBackend: audit.backendCalls.filter(row => row.kind === 'stage-media' && row.args.includes('--label-plan')).length,
      narrationBackend: audit.backendCalls.filter(row => row.kind === 'narration').length,
      stageMedia: audit.backendCalls.filter(row => row.kind === 'stage-media').map(row => row.args),
    };
  };
  const waitCount = (start, field, target, message) => waitForCondition(async () => {
    const now = await auditSummary();
    return now[field] >= target ? now : null;
  }, { timeoutMs: 30000, message });
  const alphaBbox = file => {
    const code = [
      'from PIL import Image',
      'import json,sys',
      'image=Image.open(sys.argv[1]).convert("RGBA")',
      'print(json.dumps({"width":image.width,"height":image.height,"bbox":image.getchannel("A").getbbox()}))',
    ].join('\n');
    const result = spawnSync(pythonBackend.command, ['-c', code, file], { cwd: appRoot, env: pythonBackend.env, encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) throw new Error(result.stderr || `Pillow bbox failed: ${file}`);
    return JSON.parse(result.stdout);
  };
  const geometry = alpha => ui.evaluate(labelBitmap => {
    const canvas = document.querySelector('.stage5-media-canvas').getBoundingClientRect();
    const img = document.querySelector('.stage5-label-image');
    const video = document.querySelector('.stage5-media-canvas video');
    if (!img || !img.complete || !img.naturalWidth) throw new Error('阶段标签 PNG 尚未加载');
    const rect = img.getBoundingClientRect();
    const mapX = x => rect.left - canvas.left + x * rect.width / labelBitmap.width;
    const mapY = y => rect.top - canvas.top + y * rect.height / labelBitmap.height;
    const [left, top, right, bottom] = labelBitmap.bbox;
    const tagLeft = mapX(left), tagRight = mapX(right - 1), tagTop = mapY(top), tagBottom = mapY(bottom - 1);
    const contentHeight = Math.min(canvas.height, canvas.width * video.videoHeight / video.videoWidth);
    return {
      width: canvas.width, height: canvas.height, imageWidth: labelBitmap.width, imageHeight: labelBitmap.height,
      tagCenter: (tagLeft + tagRight) / 2, tagTop, tagBottom, contentTop: (canvas.height - contentHeight) / 2,
      domTagCount: document.querySelectorAll('.stage5-phone-tag').length,
      zoom: Number(devicePixelRatio || 1), naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight,
    };
  }, alpha);
  const keyOfRequest = request => labelKey({
    text: request.text, width: request.width, height: request.height,
    sourceWidth: request.sourceWidth, sourceHeight: request.sourceHeight,
  });
  try {
    // Horizontal fixture proves the PNG badge sits above the actual main picture.
    const horizontal = path.join(root, 'fixtures', 'horizontal.mp4');
    await fs.mkdir(path.dirname(horizontal), { recursive: true });
    execFileSync(runtime.tool('ffmpeg'), ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
      'testsrc2=s=640x360:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', horizontal], { windowsHide: true });

    await ui.waitFor(() => !!document.querySelector('.home-primary-button:not(:disabled)'), { timeoutMs: 30000, message: 'home ready' });
    await ui.evaluate(installProbe);
    await ui.click('.task-home-actions .home-primary-button');
    await ui.waitFor(() => !!document.querySelector('.stage5-editor') && !!document.querySelector('.stage5-next:not(:disabled)'), { timeoutMs: 20000, message: 'stage editor' });
    await ui.queueOpenDialog(horizontal);
    await ui.click('[aria-label="播放阶段1视频"]');
    await ui.waitFor(() => {
      const video = document.querySelector('.stage5-media-canvas video');
      return video?.videoWidth === 640 && video.videoHeight === 360 && video.readyState >= 1;
    }, { timeoutMs: 20000, message: 'horizontal source preview' });

    // Initial label commit -> shared PNG preview.
    await ui.click('[aria-label="阶段1标签"]');
    await ui.setInput('.stage5-inline-input', 'C阶段初');
    await ui.evaluate(() => document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await ui.waitFor(() => !document.querySelector('.stage5-inline-input') && document.querySelector('[aria-label="阶段1标签"]')?.textContent.trim() === 'C阶段初');
    await ui.click('[aria-label="显示阶段标签"]');
    const initialLabel = await waitEditorLabel();
    const initialSummary = await auditSummary();
    const initialRequest = initialSummary.labelRequests.at(-1)?.request;
    assert.ok(initialRequest, 'initial label IPC request recorded');
    assert.equal(initialRequest.text, 'C阶段初');
    assert.equal(initialRequest.width, 1080);
    assert.equal(initialRequest.height, 1920);
    assert.equal(initialRequest.sourceWidth, 640);
    assert.equal(initialRequest.sourceHeight, 360);
    const initialKey = keyOfRequest(initialRequest);
    assert.equal(initialSummary.labelRequests.at(-1).result.key, initialKey);
    assert.equal(initialLabel.src, initialSummary.labelRequests.at(-1).result.url);
    assert.equal(initialLabel.width, 1080);
    assert.equal(initialLabel.height, 1920);
    assert.equal(initialLabel.domTagCount, 0);
    const initialCacheFile = path.join(cacheDir, `${initialKey}.png`);
    assert.ok(validPngHeader(await fs.readFile(initialCacheFile)));
    const bounds = await geometry(alphaBbox(initialCacheFile));
    assert.equal(bounds.domTagCount, 0);
    assert.equal(bounds.imageWidth, 1080);
    assert.equal(bounds.imageHeight, 1920);
    assert.ok(Math.abs(bounds.tagCenter - bounds.width / 2) < 1, 'PNG label horizontally centered');
    assert.ok(bounds.tagTop >= bounds.height * .14 - 1, 'PNG label respects 14% top safe zone');
    assert.ok(bounds.tagBottom < bounds.contentTop, 'landscape PNG label stays above decoded main picture');
    report.previewGeometry = bounds;
    await shot('c-label-png-preview.png');
    report.checks.push('编辑器预览使用共享透明 PNG（无旧 DOM 标签）：1080×1920 原尺寸、居中、14% 安全区、横向画面位于主画面上方');

    // showTags off hides preview; re-enable reuses renderer cache without IPC/backend.
    const beforeHide = await auditSummary();
    await ui.click('[aria-label="显示阶段标签"]');
    await ui.waitFor(() => !document.querySelector('.stage5-label-image'), { timeoutMs: 5000, message: 'label hidden when showTags off' });
    await ui.click('[aria-label="显示阶段标签"]');
    const reshown = await waitEditorLabel();
    const afterShow = await auditSummary();
    assert.equal(reshown.src, initialLabel.src);
    assert.equal(afterShow.labelIpc, beforeHide.labelIpc, 'renderer cache reuse avoids another IPC');
    assert.equal(afterShow.labelBackend, beforeHide.labelBackend, 'renderer cache reuse avoids another Python render');
    report.checks.push('关闭阶段标签立即隐藏 PNG；重新开启复用 renderer 内存缓存，无新增 IPC/后台渲染');

    // 300ms live debounce + burst cancellation + Esc cancel.
    await ui.evaluate(() => { window.__cLabelVideo = document.querySelector('.stage5-media-canvas video'); });
    const beforeBurst = await auditSummary();
    await ui.click('[aria-label="阶段1标签"]');
    await ui.waitFor(() => !!document.querySelector('.stage5-inline-input'));
    await ui.setInput('.stage5-inline-input', 'C阶段一');
    await sleep(120);
    await ui.setInput('.stage5-inline-input', 'C阶段二');
    await sleep(120);
    await ui.setInput('.stage5-inline-input', 'C阶段三');
    await sleep(140);
    const duringBurst = await auditSummary();
    assert.equal(duringBurst.labelIpc, beforeBurst.labelIpc, 'no label request during 300ms burst');
    assert.equal(duringBurst.labelBackend, beforeBurst.labelBackend);
    assert.equal(duringBurst.syncIpc, beforeBurst.syncIpc, 'live draft is not committed');
    assert.equal((await labelImageInfo()).src, initialLabel.src, 'previous PNG stays visible while debounce pending');
    const afterBurst = await waitCount(beforeBurst, 'labelIpc', beforeBurst.labelIpc + 1, 'single debounced live label IPC');
    assert.equal(afterBurst.labelIpc, beforeBurst.labelIpc + 1);
    assert.equal(afterBurst.labelRequests.at(-1).request.text, 'C阶段三');
    assert.equal(afterBurst.syncIpc, beforeBurst.syncIpc, 'live preview does not commit history');
    assert.equal(afterBurst.narrationBackend, beforeBurst.narrationBackend, 'label live preview never re-runs TTS');
    assert.equal(afterBurst.frontendIpc, beforeBurst.frontendIpc, 'label live preview never rebuilds frontend player');
    const liveLabel = await waitEditorLabel(initialLabel.src);
    const liveKey = afterBurst.labelRequests.at(-1).result.key;
    assert.equal(liveLabel.src, afterBurst.labelRequests.at(-1).result.url);
    assert.equal(await ui.evaluate(() => !!document.querySelector('.stage5-inline-input')), true, 'still editing before blur');
    assert.equal(await ui.evaluate(() => document.querySelector('.stage5-inline-input') === document.activeElement), true, 'live input keeps focus');
    assert.equal(await ui.evaluate(() => document.querySelector('.stage5-media-canvas video') === window.__cLabelVideo), true, 'label live preview does not rebuild source video');
    await sleep(150);
    assert.equal((await auditSummary()).labelIpc, beforeBurst.labelIpc + 1, 'burst emits exactly one IPC');
    await shot('c-label-live-preview.png');
    await ui.evaluate(() => document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await ui.waitFor(() => !document.querySelector('.stage5-inline-input') && document.querySelector('[aria-label="阶段1标签"]')?.textContent.trim() === 'C阶段初');
    const restored = await waitForCondition(async () => {
      const info = await labelImageInfo();
      return info?.complete && info.src === initialLabel.src ? info : null;
    }, { timeoutMs: 10000, message: 'Esc restores committed PNG' });
    assert.equal(restored.src, initialLabel.src);
    assert.equal((await auditSummary()).labelIpc, beforeBurst.labelIpc + 1, 'Esc cancel reuses old renderer cache');
    assert.equal((await auditSummary()).syncIpc, beforeBurst.syncIpc, 'Esc cancel adds no history commit');
    report.liveBurst = { ipcDelta: 1, requestText: afterBurst.labelRequests.at(-1).request.text, liveKey };
    report.checks.push('标签 300ms 防抖：连续输入只发 1 次 IPC，草稿实时显示且不提交历史/不重跑配音/不重建播放器；Esc 取消恢复旧 PNG');

    // IME composition guard + compositionend debounce + Enter single commit.
    const beforeIme = await auditSummary();
    await ui.click('[aria-label="阶段1标签"]');
    await ui.waitFor(() => !!document.querySelector('.stage5-inline-input'));
    await ui.evaluate(() => document.querySelector('.stage5-inline-input').dispatchEvent(new Event('compositionstart', { bubbles: true })));
    await ui.setInput('.stage5-inline-input', 'C阶段中文');
    await sleep(400);
    const duringIme = await auditSummary();
    assert.equal(duringIme.labelIpc, beforeIme.labelIpc, 'IME composition does not emit live request');
    assert.equal(duringIme.labelBackend, beforeIme.labelBackend);
    assert.equal(duringIme.syncIpc, beforeIme.syncIpc);
    assert.equal((await labelImageInfo()).src, initialLabel.src);
    await ui.evaluate(() => document.querySelector('.stage5-inline-input').dispatchEvent(new Event('compositionend', { bubbles: true })));
    const afterIme = await waitCount(beforeIme, 'labelIpc', beforeIme.labelIpc + 1, 'compositionend live label IPC');
    assert.equal(afterIme.labelRequests.at(-1).request.text, 'C阶段中文');
    const imeLabel = await waitEditorLabel(initialLabel.src);
    const imeKey = afterIme.labelRequests.at(-1).result.key;
    assert.equal(imeLabel.src, afterIme.labelRequests.at(-1).result.url);
    assert.equal(afterIme.syncIpc, beforeIme.syncIpc, 'IME live preview remains draft');
    await ui.evaluate(() => document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await ui.waitFor(() => !document.querySelector('.stage5-inline-input') && document.querySelector('[aria-label="阶段1标签"]')?.textContent.trim() === 'C阶段中文');
    const afterEnter = await waitCount(beforeIme, 'syncIpc', beforeIme.syncIpc + 1, 'Enter single draft sync');
    await sleep(180);
    assert.equal((await auditSummary()).syncIpc, beforeIme.syncIpc + 1, 'Enter commits label exactly once');
    assert.equal((await auditSummary()).labelIpc, afterIme.labelIpc, 'Enter commit reuses live cached PNG');
    await shot('c-label-ime-committed.png');
    report.checks.push('IME 合成期不触发 live 请求；compositionend 后 300ms 渲染一次；Enter 仅提交一次历史且复用刚生成的 PNG');

    // Blur commit exactly once, and cancels pending live debounce.
    const beforeBlur = await auditSummary();
    await ui.click('[aria-label="阶段1标签"]');
    await ui.waitFor(() => !!document.querySelector('.stage5-inline-input'));
    await ui.setInput('.stage5-inline-input', 'C阶段终稿');
    await sleep(80);
    await ui.evaluate(() => {
      const input = document.querySelector('.stage5-inline-input');
      input.blur();
      input.dispatchEvent(new FocusEvent('blur'));
    });
    await ui.waitFor(() => !document.querySelector('.stage5-inline-input') && document.querySelector('[aria-label="阶段1标签"]')?.textContent.trim() === 'C阶段终稿');
    const afterBlur = await waitCount(beforeBlur, 'syncIpc', beforeBlur.syncIpc + 1, 'blur single draft sync');
    const afterBlurLabel = await waitCount(beforeBlur, 'labelIpc', beforeBlur.labelIpc + 1, 'blur label IPC');
    await sleep(420);
    const settledBlur = await auditSummary();
    assert.equal(settledBlur.syncIpc, beforeBlur.syncIpc + 1, 'blur commits exactly once');
    assert.equal(settledBlur.labelIpc, beforeBlur.labelIpc + 1, 'blur requests label exactly once with debounce cancelled');
    assert.equal(afterBlurLabel.labelRequests.at(-1).request.text, 'C阶段终稿');
    assert.equal(settledBlur.labelRequests.at(-1).request.text, 'C阶段终稿');
    const finalKey = settledBlur.labelRequests.at(-1).result.key;
    const finalLabel = await waitEditorLabel(initialLabel.src);
    assert.equal(finalLabel.src, settledBlur.labelRequests.at(-1).result.url);
    const finalCacheFile = path.join(cacheDir, `${finalKey}.png`);
    assert.ok(validPngHeader(await fs.readFile(finalCacheFile)));
    assert.ok(settledBlur);
    report.checks.push('标签失焦与 Enter 一样只提交一次，取消尚未触发的 live 防抖；最终标签命中同一内容哈希 PNG');

    // Narration text edit never emits label live events.
    const beforeNarrationEdit = await auditSummary();
    const labelBeforeNarration = await labelImageInfo();
    await ui.click('[aria-label="阶段1口播"]');
    await ui.waitFor(() => !!document.querySelector('textarea.stage5-inline-input'));
    await ui.setInput('textarea.stage5-inline-input', '阶段C共享标签导出验收口播。');
    await sleep(360);
    const duringNarrationEdit = await auditSummary();
    assert.equal(duringNarrationEdit.labelIpc, beforeNarrationEdit.labelIpc, 'narration input has no label live event');
    assert.equal(duringNarrationEdit.labelBackend, beforeNarrationEdit.labelBackend);
    assert.equal((await labelImageInfo()).src, labelBeforeNarration.src);
    await ui.evaluate(() => document.querySelector('textarea.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await ui.waitFor(() => !document.querySelector('textarea.stage5-inline-input'));
    report.checks.push('口播输入不启用 live 标签事件，不触发任何标签 IPC 或缓存渲染');

    // Publish page A2 frontend preview: same cached PNG, audio plays, no extra video render.
    const beforePublish = await auditSummary();
    const finalCacheSha = await sha(finalCacheFile);
    await ui.click('.stage5-next');
    await ui.waitFor(() => !!document.querySelector('.stage3-publish-settings'), { timeoutMs: 30000, message: 'publish page' });
    await ui.waitFor(() => ['ready', 'paused', 'playing'].includes(document.querySelector('.stage3-preview .frontend-playback-view')?.dataset.status), { timeoutMs: 120000, message: 'publish A2 preview ready' });
    const publishLabel = await waitForCondition(async () => {
      const info = await publishLabelInfo();
      return info?.complete && info.width === 1080 && info.height === 1920 ? info : null;
    }, { timeoutMs: 30000, message: 'publish label PNG' });
    assert.equal(publishLabel.src, finalLabel.src);
    const afterPublishReady = await auditSummary();
    const newLabelRequests = afterPublishReady.labelRequests.slice(beforePublish.labelRequests.length);
    const publishRequest = newLabelRequests.find(row => row.request.text === 'C阶段终稿');
    assert.ok(publishRequest && publishRequest.result.key === finalKey && publishRequest.result.cacheHit === true,
      'publish preview hits disk cache for identical content hash');
    assert.equal(publishRequest.result.url, publishLabel.src);
    assert.equal(afterPublishReady.labelBackend, beforePublish.labelBackend, 'publish preview must not re-render Python label');
    const newStageMedia = afterPublishReady.stageMedia.slice(beforePublish.stageMedia.length);
    assert.equal(newStageMedia.filter(args => args.includes('--publish-plan') || args.includes('--boundary-plan') || args.includes('--plan') || args.includes('--label-plan')).length, 0,
      'publish A2 preview adds no video render or label process');
    assert.equal(await sha(finalCacheFile), finalCacheSha);
    const publishFrontendBeforePlay = afterPublishReady.frontendIpc;
    await ui.evaluate(() => window.__audioProbe.arm('publish.label-ready'));
    await ui.click('[aria-label="播放工程试听"]');
    await ui.waitFor(() => window.__audioProbe.first, { timeoutMs: 20000, message: 'publish audio first signal' });
    const firstSignal = await ui.evaluate(() => ({ ...window.__audioProbe.first, status: document.querySelector('.frontend-playback-view')?.dataset.status }));
    assert.ok(firstSignal.firstGraphSignalMs < 5000, `publish first audio signal delayed: ${firstSignal.firstGraphSignalMs}`);
    await ui.waitFor(() => Number(document.querySelector('.frontend-playback-view')?.dataset.sample) > 12000, { timeoutMs: 10000, message: 'publish audio clock advances' });
    const afterPlay = await auditSummary();
    assert.equal(afterPlay.frontendIpc, publishFrontendBeforePlay, 'label preview/play does not rebuild A2 preview');
    assert.equal((await publishLabelInfo()).src, publishLabel.src);
    if (await ui.evaluate(() => !!document.querySelector('[aria-label="暂停工程试听"]'))) await ui.click('[aria-label="暂停工程试听"]');
    report.publishPreview = { finalKey, publishLabel, firstSignal, cacheHit: true };
    await shot('c-publish-a2-preview.png');
    report.checks.push('发布页 A2 预览复用同一哈希 PNG（无额外标签/视频渲染），首音正常且播放位置前进，未重建预览播放器');

    // Export: archive clean, cache reused/clean, final frame pixels come from cached PNG.
    const cacheBeforeExport = new Map();
    for (const name of await fs.readdir(cacheDir)) {
      const file = path.join(cacheDir, name);
      cacheBeforeExport.set(name, { sha256: await sha(file), mtimeMs: (await fs.stat(file)).mtimeMs });
    }
    const beforeExport = await auditSummary();
    await ui.clickByText('确认并生成', { selector: '.stage3-publish-settings button' });
    await ui.waitFor(() => !!document.querySelector('.stage3-result'), { timeoutMs: 180000, message: 'generated result page' });
    await ui.waitFor(() => document.querySelector('.stage3-preview video')?.readyState >= 1, { timeoutMs: 30000, message: 'result video loaded' });
    const afterExport = await auditSummary();
    const exportPlanCalls = afterExport.stageMedia.slice(beforeExport.stageMedia.length)
      .filter(args => args.includes('--plan'));
    assert.equal(exportPlanCalls.length, 1, 'one production stage-media plan render');
    const cacheIndex = exportPlanCalls[0].indexOf('--label-cache');
    assert.ok(cacheIndex >= 0, 'production render passes --label-cache');
    assert.equal(path.resolve(exportPlanCalls[0][cacheIndex + 1]).toLowerCase(), path.resolve(cacheDir).toLowerCase());
    const workspace = await ui.evaluate(() => window.studio.getWorkspaceSettings());
    const tasks = await ui.evaluate(() => window.studio.listTasks());
    const generated = tasks.items.find(item => item.status === 'completed');
    assert.ok(generated, 'generated task listed');
    const folder = path.join(workspace.archiveRoot, generated.id);
    const meta = await readJson(path.join(folder, 'meta.json'));
    assert.equal(meta.project.showTags, true);
    assert.equal(meta.project.stages[0].label, 'C阶段终稿');
    const archiveFiles = await listFilesRecursive(folder);
    const labelLeaks = archiveFiles.filter(file => /^label-\d+\.png$/.test(file.name) || file.name === 'labels.ffconcat'
      || /^\.render-[a-f0-9]+\.ffconcat$/.test(file.name));
    assert.deepEqual(labelLeaks.map(file => file.relative), [], 'archive has zero temporary label PNG/ffconcat');
    assert.ok(archiveFiles.some(file => file.relative === path.join('成片', 'final.mp4')));
    assert.equal((await fs.stat(finalCacheFile)).mtimeMs, cacheBeforeExport.get(`${finalKey}.png`).mtimeMs, 'export reused cached PNG without rewrite');
    assert.equal(await sha(finalCacheFile), cacheBeforeExport.get(`${finalKey}.png`).sha256);
    const cacheNamesAfter = (await fs.readdir(cacheDir)).sort();
    assert.ok(cacheNamesAfter.every(name => /^[a-f0-9]{64}\.png$/.test(name)), `cache contains only keyed PNGs: ${cacheNamesAfter.join(', ')}`);
    for (const name of cacheNamesAfter) {
      const bytes = await fs.readFile(path.join(cacheDir, name));
      assert.ok(validPngHeader(bytes), name);
      assert.equal(bytes.readUInt32BE(16), 1080);
      assert.equal(bytes.readUInt32BE(20), 1920);
      if (cacheBeforeExport.has(name)) assert.equal(await sha(path.join(cacheDir, name)), cacheBeforeExport.get(name).sha256, name);
    }
    for (const name of cacheBeforeExport.keys()) assert.ok(cacheNamesAfter.includes(name), `export preserved ${name}`);
    const extractedFrame = path.join(folder, 'final-label-check.png');
    execFileSync(runtime.tool('ffmpeg'), ['-nostdin', '-v', 'error', '-ss', '0.3', '-i', path.join(folder, '成片', 'final.mp4'),
      '-frames:v', '1', '-y', extractedFrame], { windowsHide: true });
    const pixelCode = [
      'import json,sys',
      'from PIL import Image',
      'frame=Image.open(sys.argv[1]).convert("RGB"); label=Image.open(sys.argv[2]).convert("RGBA")',
      'assert frame.size==label.size, (frame.size,label.size)',
      'fp=frame.load(); lp=label.load(); bbox=label.getchannel("A").getbbox()',
      'glyph=[]; bg=[]',
      'for y in range(bbox[1],bbox[3]):',
      '    for x in range(bbox[0],bbox[2]):',
      '        r,g,b,a=lp[x,y]',
      '        if a<200: continue',
      '        if max(r,g,b)<120: glyph.append((x,y))',
      '        elif r>245 and g>235 and b>215: bg.append((x,y))',
      'def hits(points, check): return sum(1 for x,y in points if check(*fp[x,y]))',
      'print(json.dumps({"size":frame.size,"bbox":bbox,"glyph":len(glyph),"glyphHit":hits(glyph,lambda r,g,b:max(r,g,b)<150),"bg":len(bg),"bgHit":hits(bg,lambda r,g,b:r>190 and g>185 and b>165 and r-b<80)}))',
    ].join('\n');
    const pixelResult = spawnSync(pythonBackend.command, ['-c', pixelCode, extractedFrame, finalCacheFile], {
      cwd: appRoot, env: pythonBackend.env, encoding: 'utf8', windowsHide: true,
    });
    assert.equal(pixelResult.status, 0, pixelResult.stderr);
    const pixels = JSON.parse(pixelResult.stdout);
    assert.equal(pixels.size[0], 1080);
    assert.equal(pixels.size[1], 1920);
    assert.ok(pixels.glyph > 100 && pixels.glyphHit / pixels.glyph > .9, `label glyph pixels mismatch: ${JSON.stringify(pixels)}`);
    assert.ok(pixels.bg > 100 && pixels.bgHit / pixels.bg > .85, `label badge pixels mismatch: ${JSON.stringify(pixels)}`);
    await fs.rm(extractedFrame, { force: true });
    report.export = {
      taskId: generated.id, folder, archiveFileCount: archiveFiles.length,
      labelLeaks: labelLeaks.length, cacheFiles: cacheNamesAfter.length,
      finalCacheKey: finalKey, finalCacheSha256: finalCacheSha, pixels,
    };
    await shot('c-result.png');
    report.checks.push('成片导出仅 1 次生产渲染并显式 --label-cache；归档零 label-*.png/labels.ffconcat 残留；缓存复用未改写；成片首段标签字形/底色像素与缓存 PNG 一致；缓存目录仅合法哈希 PNG 无临时文件');

    report.audit = await ui.assertIsolation();
    assert.deepEqual(report.audit.errors, []);
    assert.equal(report.audit.windows.length, 1);
    assert.ok(report.audit.windows.every(win => !win.visible && win.audioMuted));
    assert.ok(report.screenshots.every(image => image.bytes > 10000 && image.width >= 800 && image.height >= 600));
    assert.ok(report.audit.backendCalls.some(call => call.kind === 'stage-media' && call.args.includes('--label-plan')));
    assert.ok(report.audit.backendCalls.some(call => call.kind === 'stage-media' && call.args.includes('--plan')));
    report.checks.push('隔离隐藏静音窗口、无 console error、无越界写入；真实 IPC/FFmpeg/Pillow 与截图均有效');
    report.passed = true;
  } catch (error) {
    report.error = error.stack;
    try { report.body = await ui.evaluate(() => document.body.innerText); report.failureAudit = await ui.audit(); await shot('c-failure.png'); } catch {}
    throw error;
  } finally {
    report.exit = await ui.close();
    report.finished = new Date().toISOString();
    await fs.writeFile(path.join(root, 'fast-export-c-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ root, passed: !!report.passed, checks: report.checks.length, error: report.error, exit: report.exit }));
  }
  assert.equal(report.exit.code, 0);
  assert.ok(!report.exit.forced);
}

if (require.main === module) main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
module.exports = { main };
