'use strict';
const test = require('node:test');
const { after } = test;
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { mkdtemp } = require('node:fs/promises');
const { spawnSync } = require('node:child_process');
const { labelKey, normalizeLabelRequest, createLabelService } = require('../desktop/core/label-service.cjs');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const appRoot = path.resolve(__dirname, '..');
const cacheParent = path.join(__dirname, '.cache', 'stage7');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IHDR_CHUNK = Buffer.from([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);

function pngHeader(width, height) {
  const buffer = Buffer.alloc(24);
  PNG_SIGNATURE.copy(buffer, 0); IHDR_CHUNK.copy(buffer, 8);
  buffer.writeUInt32BE(width, 16); buffer.writeUInt32BE(height, 20);
  return buffer;
}
const createdDirs = [];
after(() => Promise.all(createdDirs.map(dir => fs.rm(dir, { recursive: true, force: true }).catch(() => {}))));
async function tempDir(label) {
  await fs.mkdir(cacheParent, { recursive: true });
  const dir = await mkdtemp(path.join(cacheParent, `label-${label}-`));
  createdDirs.push(dir);
  return dir;
}
function fakeRuntime() { return { backend: (kind, args) => ({ kind, args }) }; }
function fakeRunner(calls) {
  return async spec => {
    calls.push(spec.args);
    const planPath = spec.args[spec.args.indexOf('--label-plan') + 1];
    const outputPath = spec.args[spec.args.indexOf('--output') + 1];
    const plan = JSON.parse(await fs.readFile(planPath, 'utf8'));
    await fs.writeFile(outputPath, pngHeader(plan.width, plan.height));
  };
}

test('阶段标签哈希在 Node、Python 与前端保持一致', async () => {
  const { labelContentKey } = await import('../src/stages/label-key.mjs');
  const cases = [
    { text: '阶段1', width: 1080, height: 1920, sourceWidth: 320, sourceHeight: 480 },
    { text: '  阶段 1 👨‍👩‍👧‍👦  ', width: 1920, height: 1080, sourceWidth: 1920.0004, sourceHeight: 1079.9996 },
    { text: '第一行\n第二行', width: 1440, height: 1080 },
    { text: '🎬 A/B', width: 2160, height: 3840, sourceWidth: null, sourceHeight: null },
  ];
  const runtime = createRuntimeLocator({ appRoot }).backend('stage-media');
  const code = 'import json,sys\nfrom multistage_media import label_key\ndata=json.load(sys.stdin)\nprint(json.dumps([label_key(x["text"],x["width"],x["height"],(x.get("sourceWidth"),x.get("sourceHeight"))) for x in data]))';
  const output = spawnSync(runtime.command, ['-c', code], { cwd: appRoot, env: runtime.env, input: JSON.stringify(cases), encoding: 'utf8', windowsHide: true });
  assert.equal(output.status, 0, output.stderr);
  const pythonKeys = JSON.parse(output.stdout);
  for (const [index, input] of cases.entries()) {
    const nodeKey = labelKey(input), frontendKey = await labelContentKey(input);
    assert.equal(nodeKey, pythonKeys[index], input.text);
    assert.equal(frontendKey, nodeKey, input.text);
  }
  assert.equal(labelKey(cases[0]), '89efbd2728b2a4698241951411b51f3259439b87833ea9477284a150581b0cf7');
});

test('标签请求校验拒绝非法尺寸、文本与过期稿件', () => {
  const base = { draftEpoch: 7, text: ' 阶段1 ', width: 1080, height: 1920, sourceWidth: 320, sourceHeight: 480 };
  assert.deepEqual(normalizeLabelRequest(base, () => 7), {
    text: ' 阶段1 ', normalized: '阶段1', width: 1080, height: 1920, sourceWidth: 320, sourceHeight: 480,
  });
  assert.equal(normalizeLabelRequest({ ...base, sourceWidth: null, sourceHeight: null }, () => 7).sourceWidth, null);
  const invalid = [
    null, [], { ...base, text: '' }, { ...base, text: '   ' }, { ...base, text: 'x'.repeat(31) },
    { ...base, text: 42 }, { ...base, width: 1000, height: 1920 }, { ...base, width: 1080, height: 1000 },
    { ...base, sourceWidth: 320, sourceHeight: null }, { ...base, sourceWidth: 0, sourceHeight: 480 },
    { ...base, sourceWidth: true, sourceHeight: 480 }, { ...base, sourceWidth: Infinity, sourceHeight: 480 },
  ];
  for (const [index, request] of invalid.entries()) {
    assert.throws(() => normalizeLabelRequest(request, () => 7), error => error.code === 'INVALID_STAGE_LABEL', `invalid case ${index}`);
  }
  assert.throws(() => normalizeLabelRequest({ ...base, draftEpoch: 6 }, () => 7), error => error.code === 'STALE_DRAFT');
});

test('标签服务去重生成、磁盘命中、引用计数回收与关闭', async () => {
  const dir = await tempDir('service');
  const userDataDir = path.join(dir, 'userData');
  const calls = [], revoked = [];
  const service = createLabelService({
    userDataDir, runtime: fakeRuntime(), runner: fakeRunner(calls),
    mediaUrl: file => `media://cache/${path.basename(file)}`, revokeUrl: url => revoked.push(url),
    getEpoch: () => 7,
  });
  const request = { draftEpoch: 7, text: '阶段1', width: 1080, height: 1920, sourceWidth: 320, sourceHeight: 480 };
  const [first, second] = await Promise.all([service.prepare(request, 'window-1'), service.prepare(request, 'window-1')]);
  assert.equal(calls.length, 1);
  assert.equal(first.key, second.key);
  assert.equal(first.key, labelKey(request));
  assert.equal(first.url, `media://cache/${first.key}.png`);
  assert.equal(first.cacheHit, false);
  assert.equal(first.width, 1080);
  assert.equal(first.height, 1920);
  const hit = await service.prepare({ ...request, text: ' 阶段1 ' }, 'window-1');
  assert.equal(calls.length, 1);
  assert.equal(hit.cacheHit, true);
  assert.equal(hit.url, first.url);
  assert.deepEqual(await fs.readdir(path.join(userDataDir, 'label-cache')), [`${first.key}.png`]);
  await service.prepare(request, 'window-2');
  service.retire('window-1');
  assert.deepEqual(revoked, []);
  service.retire('window-2');
  assert.deepEqual(revoked, [first.url]);
  service.close();
  await assert.rejects(service.prepare(request, 'window-1'), error => error.code === 'LABEL_CLOSED');
});

test('标签缓存裁剪在忙碌时跳过，并清理过期临时文件与超限旧图', async () => {
  const dir = await tempDir('prune');
  const root = path.join(dir, 'userData', 'label-cache');
  await fs.mkdir(root, { recursive: true });
  let busy = true;
  const service = createLabelService({
    userDataDir: path.join(dir, 'userData'), runtime: fakeRuntime(), runner: fakeRunner([]),
    mediaUrl: file => `media://cache/${path.basename(file)}`, isBusy: () => busy,
  });
  const now = Date.now();
  const staleKey = 'a'.repeat(64), currentKey = 'b'.repeat(64), oldTempKey = 'c'.repeat(64);
  const files = {
    stale: path.join(root, `${staleKey}.png`), current: path.join(root, `${currentKey}.png`),
    oldTemp: path.join(root, `.tmp-${oldTempKey}-old.png`), oldPlan: path.join(root, '.plan-old.json'),
    oldRender: path.join(root, '.render-old.ffconcat'),
    recentTemp: path.join(root, '.tmp-recent-new.png'), ignored: path.join(root, 'not-a-cache.txt'),
  };
  for (const [name, file] of Object.entries(files)) await fs.writeFile(file, pngHeader(1080, 1920));
  await fs.utimes(files.stale, new Date(now - 15 * 86400000), new Date(now - 15 * 86400000));
  await fs.utimes(files.oldTemp, new Date(now - 2 * 3600000), new Date(now - 2 * 3600000));
  await fs.utimes(files.oldPlan, new Date(now - 2 * 3600000), new Date(now - 2 * 3600000));
  await fs.utimes(files.oldRender, new Date(now - 2 * 3600000), new Date(now - 2 * 3600000));
  await service.prune();
  for (const file of Object.values(files)) await fs.access(file);
  busy = false;
  await service.prune();
  await assert.rejects(fs.access(files.stale));
  await assert.rejects(fs.access(files.oldTemp));
  await assert.rejects(fs.access(files.oldPlan));
  await assert.rejects(fs.access(files.oldRender));
  for (const file of [files.current, files.recentTemp, files.ignored]) await fs.access(file);
  const capacityRoot = path.join(dir, 'capacity', 'userData', 'label-cache');
  await fs.mkdir(capacityRoot, { recursive: true });
  const kept = [];
  for (let index = 0; index < 66; index++) {
    const file = path.join(capacityRoot, `${index.toString(16).padStart(64, '0')}.png`);
    await fs.writeFile(file, 'x');
    const time = new Date(now - 20 * 60000 - index * 1000);
    await fs.utimes(file, time, time);
    kept.push(file);
  }
  const capacity = createLabelService({
    userDataDir: path.join(dir, 'capacity', 'userData'), runtime: fakeRuntime(), runner: fakeRunner([]),
    mediaUrl: file => `media://cache/${path.basename(file)}`, isBusy: () => false,
  });
  await capacity.prune();
  const remaining = (await fs.readdir(capacityRoot)).filter(name => /^[a-f0-9]{64}\.png$/.test(name));
  assert.equal(remaining.length, 64);
  await assert.rejects(fs.access(kept[65]));
  await assert.rejects(fs.access(kept[64]));
  await fs.access(kept[0]);
});

test('标签服务通过真实 Python 后台生成并复用统一 PNG', async () => {
  const dir = await tempDir('real');
  const userDataDir = path.join(dir, 'userData');
  const runtime = createRuntimeLocator({ appRoot });
  const runner = async spec => {
    const result = spawnSync(spec.command, spec.args, { cwd: appRoot, env: spec.env, encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) throw new Error(result.stderr || `stage-media exit ${result.status}`);
  };
  const service = createLabelService({
    userDataDir, runtime, runner, mediaUrl: file => `media://cache/${path.basename(file)}`,
    getEpoch: () => 3,
  });
  const request = { draftEpoch: 3, text: '阶段1', width: 1080, height: 1920, sourceWidth: 320, sourceHeight: 480 };
  const generated = await service.prepare(request, 'window');
  assert.equal(generated.cacheHit, false);
  assert.equal(generated.key, labelKey(request));
  const file = path.join(userDataDir, 'label-cache', `${generated.key}.png`);
  const png = await fs.readFile(file);
  assert.ok(png.length > 24);
  assert.deepEqual(png.subarray(0, 16), Buffer.concat([PNG_SIGNATURE, IHDR_CHUNK]));
  assert.equal(png.readUInt32BE(16), 1080);
  assert.equal(png.readUInt32BE(20), 1920);
  const reused = await service.prepare(request, 'window');
  assert.equal(reused.cacheHit, true);
  assert.equal(reused.key, generated.key);
  const entries = await fs.readdir(path.join(userDataDir, 'label-cache'));
  assert.deepEqual(entries, [`${generated.key}.png`]);
  service.close();
});
