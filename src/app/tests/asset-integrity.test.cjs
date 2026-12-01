const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { hashFile, copyVerified } = require('../desktop/core/asset-integrity.cjs');
const { createTaskService } = require('../desktop/core/task-service.cjs');
async function fixture(t) { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-integrity-test-')); t.after(() => fs.rm(root, { recursive: true, force: true })); return root; }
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
const baseSettings = () => ({ voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: false, subtitleMask: false, music: false, volume: .1, musicSpeed: 1, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', videoAspect: '9:16', coverTitle: '隔离测试', platforms: ['xiaohongshu'], coverStyle: {} });
async function taskFixture(t, hook = async () => {}) {
  const root = await fixture(t), sourceVideo = path.join(root, 'video.mp4'), logo = path.join(root, 'logo.png'); await fs.writeFile(sourceVideo, 'video'); await fs.writeFile(logo, 'logo');
  const calls = [], runtime = { backend: (command, args) => ({ command, args }) };
  const service = createTaskService({ taskRoot: path.join(root, 'tasks'), userDataDir: path.join(root, 'user'), runtime, runner: async (spec, options) => {
    calls.push(spec.command); await hook(spec, options);
    const value = name => spec.args[spec.args.indexOf(name) + 1];
    if (spec.command === 'media') { await fs.mkdir(value('--output'), { recursive: true }); await fs.writeFile(path.join(value('--output'), 'final.mp4'), 'product'); return JSON.stringify({ output_seconds: 1 }); }
    const dir = path.join(value('--folder'), '平台素材', '小红书'); await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, '封面.jpg'), 'cover'); await fs.writeFile(path.join(dir, '编辑数据.json'), JSON.stringify(options.input.data)); return '{}';
  } });
  return { root, service, calls, logo, request: { sourceVideo, script: '测试', settings: baseSettings(), assets: { logo } } };
}
for (const where of ['source', 'target']) test(`任务 ${where} hash 失败前不启动任何 runner 且记录 failed`, async t => {
  const f = await taskFixture(t); f.request.expectedAssetHashes = { logo: await hashFile(f.logo) };
  if (where === 'source') await fs.writeFile(f.logo, 'changed');
  else { const original = fs.copyFile; t.mock.method(fs, 'copyFile', async (from, to, flags) => { await original(from, to, flags); if (String(to).includes('任务素材')) await fs.writeFile(to, 'changed'); }); }
  await assert.rejects(f.service.runTask(f.request), { code: 'ASSET_UNAVAILABLE' }); assert.deepEqual(f.calls, []);
  const [id] = await fs.readdir(path.join(f.root, 'tasks')); const data = JSON.parse(await fs.readFile(path.join(f.root, 'tasks', id, 'task.json'), 'utf8')); assert.equal(data.status, 'failed');
});
test('任务冻结白名单 templateRef/hash，未使用项 hash=null；平台素材核验失败保留 completed', async t => {
  let altered = false;
  const f = await taskFixture(t, async spec => { if (spec.command === 'media') { const output = spec.args[spec.args.indexOf('--output') + 1]; await fs.writeFile(path.join(path.dirname(output), '任务素材', 'logo.png'), 'after-media-tamper'); altered = true; } });
  const ref = { id: randomUUID(), revision: 3, name: '来源', secret: 'do-not-store' }; f.request.templateRef = ref; f.request.expectedAssetHashes = { logo: await hashFile(f.logo), music: '0'.repeat(64), secret: 'no' };
  const running = f.service.runTask(f.request); ref.name = 'changed'; f.request.expectedAssetHashes.logo = '0'.repeat(64);
  const result = await running, data = JSON.parse(await fs.readFile(path.join(result.folder, 'task.json'), 'utf8'));
  assert.equal(altered, true); assert.deepEqual(f.calls, ['media']); assert.equal(data.status, 'completed'); assert.match(result.coverWarnings.join(), /hash|哈希|改写|一致/i);
  assert.deepEqual(data.templateRef, { id: ref.id, revision: 3, name: '来源' }); assert.equal(data.assetHashes.music, null); assert.equal(data.assetHashes.logo, await hashFile(f.logo)); assert.deepEqual(result.assetHashes, data.assetHashes);
  // Subsequent explicit edits establish a fresh source baseline instead of locking to template hashes.
  await f.service.savePlatform({ taskId: result.id, platform: 'xiaohongshu', row: { cover_text: '手动' }, assets: { logo: f.logo } }); assert.deepEqual(f.calls, ['media', 'platform']);
});

test('五类任务副本均记录实际 hash，禁用角色不被陈旧 expected hash 误锁定', async t => {
  const f = await taskFixture(t), mask = path.join(f.root, 'mask.png'), font = path.join(f.root, 'font.ttf'), music = path.join(f.root, 'music.wav');
  await fs.writeFile(mask, 'mask'); await fs.writeFile(font, 'font'); await fs.writeFile(music, 'music');
  f.request.assets = { logo: f.logo, mask, font, subtitleMask: mask }; f.request.sourceMusic = music;
  Object.assign(f.request.settings, { subtitle: true, subtitleMask: true, subtitleMaskStyle: { mode: 'image', color: '#000000', opacity: 50 }, music: true, coverStyle: { mask_mode: 'custom', title_font: 'custom' } });
  f.request.expectedAssetHashes = {};
  for (const [role, source] of Object.entries({ ...f.request.assets, music })) f.request.expectedAssetHashes[role] = await hashFile(source);
  const result = await f.service.runTask(f.request), data = JSON.parse(await fs.readFile(path.join(result.folder, 'task.json'), 'utf8'));
  assert.deepEqual(result.assetHashes, f.request.expectedAssetHashes); assert.deepEqual(data.assetHashes, result.assetHashes); assert.deepEqual(f.calls, ['media', 'platform']);
  for (const [role, relative] of Object.entries(result.assets)) assert.equal(await hashFile(path.join(result.folder, relative)), result.assetHashes[role]);
  f.request.settings.platforms = []; f.request.settings.subtitle = false; f.request.settings.music = false;
  for (const role of Object.keys(f.request.expectedAssetHashes)) f.request.expectedAssetHashes[role] = '0'.repeat(64);
  const disabled = await f.service.runTask(f.request); assert.deepEqual(disabled.assetHashes, { logo: null, mask: null, font: null, music: null, subtitleMask: null });
});
