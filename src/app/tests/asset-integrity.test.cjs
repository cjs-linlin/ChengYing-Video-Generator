const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { hashFile, copyVerified } = require('../desktop/core/asset-integrity.cjs');
const { createTaskService } = require('../desktop/core/task-service.cjs');
async function fixture(t) { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-integrity-test-')); t.after(() => removeTimedFixture(root, { recursive: true, force: true })); return root; }
test('verified copy hashes target and cannot overwrite/delete pre-existing files', async t => {
  const root = await fixture(t), source = path.join(root, 'source.png'), target = path.join(root, 'target.png'); await fs.writeFile(source, 'original');
  const hash = await hashFile(source); assert.match(hash, /^[a-f0-9]{64}$/);
  assert.equal(await copyVerified(source, target, hash), hash);
  await fs.writeFile(source, 'changed'); await assert.rejects(copyVerified(source, target));
  assert.equal(await fs.readFile(target, 'utf8'), 'original'); assert.equal(await fs.readFile(source, 'utf8'), 'changed');
  await assert.rejects(copyVerified(source, source)); assert.equal(await fs.readFile(source, 'utf8'), 'changed');
});
test('source mismatch and post-copy tampering fail; owned partial target is removed', async t => {
  const root = await fixture(t), source = path.join(root, 'source.png'), target = path.join(root, 'target.png'); await fs.writeFile(source, 'original');
  await assert.rejects(copyVerified(source, target, '0'.repeat(64)), { code: 'ASSET_UNAVAILABLE' });
  const original = fs.copyFile; t.mock.method(fs, 'copyFile', async (from, to, flags) => { await original(from, to, flags); await fs.writeFile(to, 'tampered target'); });
  await assert.rejects(copyVerified(source, target), { code: 'ASSET_UNAVAILABLE' });
  await assert.rejects(fs.stat(target), { code: 'ENOENT' }); assert.equal(await fs.readFile(source, 'utf8'), 'original');
});
const baseSettings = () => ({ voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: false, subtitleMask: false, music: false, volume: .1, musicSpeed: 1, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', videoAspect: '9:16', exportScript: true });
async function taskFixture(t, hook = async () => {}) {
  const root = await fixture(t), sourceVideo = path.join(root, 'video.mp4'), mask = path.join(root, 'mask.png'); await fs.writeFile(sourceVideo, 'video'); await fs.writeFile(mask, 'mask');
  const calls = [], runtime = { backend: (command, args) => ({ command, args }) };
  const service = createTaskService({ taskRoot: path.join(root, 'tasks'), userDataDir: path.join(root, 'user'), runtime, runner: async (spec, options) => {
    calls.push(spec.command); await hook(spec, options);
    const value = name => spec.args[spec.args.indexOf(name) + 1];
    if (spec.command === 'media') { await fs.mkdir(value('--output'), { recursive: true }); await fs.writeFile(path.join(value('--output'), 'final.mp4'), 'product'); return JSON.stringify({ output_seconds: 1 }); }
    throw new Error('unexpected backend: ' + spec.command);
  } });
  return { root, service, calls, mask, request: { sourceVideo, script: '测试', settings: baseSettings(), assets: { subtitleMask: mask } } };
}
for (const where of ['source', 'target']) test(`任务 ${where} hash 失败前不启动任何 runner 且清理未提交副本`, async t => {
  const f = await taskFixture(t);
  Object.assign(f.request.settings, { subtitle: true, subtitleMask: true, subtitleMaskStyle: { mode: 'image', color: '#000000', opacity: 50 } });
  f.request.expectedAssetHashes = { subtitleMask: await hashFile(f.mask) };
  if (where === 'source') await fs.writeFile(f.mask, 'changed');
  else { const original = fs.open; t.mock.method(fs, 'open', async (file, flags) => { if (flags === 'r' && file.includes('.studio-stage-') && file.endsWith('subtitle-mask.png')) await fs.writeFile(file, 'changed'); return original(file, flags); }); }
  await assert.rejects(f.service.runTask(f.request), { code: 'ASSET_UNAVAILABLE' }); assert.deepEqual(f.calls, []);
  assert.deepEqual(await fs.readdir(path.join(f.root, 'tasks')), []);
});
test('任务冻结白名单 templateRef/hash，未使用项 hash=null，新任务不生成平台素材', async t => {
  const f = await taskFixture(t);
  Object.assign(f.request.settings, { subtitle: true, subtitleMask: true, subtitleMaskStyle: { mode: 'image', color: '#000000', opacity: 50 } });
  const ref = { id: randomUUID(), revision: 3, name: '来源', secret: 'do-not-store' }; f.request.templateRef = ref; f.request.expectedAssetHashes = { subtitleMask: await hashFile(f.mask), music: '0'.repeat(64), secret: 'no' };
  const running = f.service.runTask(f.request); ref.name = 'changed'; f.request.expectedAssetHashes.subtitleMask = '0'.repeat(64);
  const result = await running, data = JSON.parse(await fs.readFile(path.join(result.folder, 'meta.json'), 'utf8'));
  assert.deepEqual(f.calls, ['media']); assert.equal(data.status, 'completed');
  assert.deepEqual(data.templateRef, { id: ref.id, revision: 3, name: '来源' }); assert.equal(data.assetHashes.music, null); assert.equal(data.assetHashes.subtitleMask, await hashFile(f.mask)); assert.deepEqual(result.assetHashes, data.assetHashes);
  assert.equal(data.assets.subtitleMask.startsWith('任务素材/'), true);
  assert.deepEqual((await fs.readdir(result.folder)).filter(name => name === '平台素材'), []);
  assert.equal(Object.hasOwn(data.settings, 'platforms'), false);
});
test('仅复制使用中的字幕蒙版和音乐，禁用角色不被陈旧 expected hash 误锁定', async t => {
  const f = await taskFixture(t), music = path.join(f.root, 'music.wav');
  await fs.writeFile(music, 'music');
  f.request.sourceMusic = music; f.request.assets.music = music;
  Object.assign(f.request.settings, { subtitle: true, subtitleMask: true, subtitleMaskStyle: { mode: 'image', color: '#000000', opacity: 50 }, music: true });
  f.request.expectedAssetHashes = { subtitleMask: await hashFile(f.mask), music: await hashFile(music) };
  const result = await f.service.runTask(f.request), data = JSON.parse(await fs.readFile(path.join(result.folder, 'meta.json'), 'utf8'));
  assert.deepEqual(f.calls, ['media']);
  assert.deepEqual(result.assetHashes, { logo: null, mask: null, font: null, music: await hashFile(music), subtitleMask: await hashFile(f.mask) });
  assert.deepEqual(data.assetHashes, result.assetHashes);
  for (const [role, relative] of Object.entries(result.assets)) if (relative) assert.equal(await hashFile(path.join(result.folder, relative)), result.assetHashes[role]);
  f.request.settings.subtitle = false; f.request.settings.music = false; f.request.sourceMusic = null;
  for (const role of Object.keys(f.request.expectedAssetHashes)) f.request.expectedAssetHashes[role] = '0'.repeat(64);
  const disabled = await f.service.runTask(f.request); assert.deepEqual(disabled.assetHashes, { logo: null, mask: null, font: null, music: null, subtitleMask: null });
});
