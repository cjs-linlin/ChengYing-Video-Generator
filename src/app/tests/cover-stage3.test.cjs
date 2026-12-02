const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createTaskService } = require('../desktop/core/task-service.cjs');
const { normalizeCoverSource, canonicalPlatform, resolveCoverImage } = require('../desktop/core/cover-source.cjs');
const { hashFile } = require('../desktop/core/asset-integrity.cjs');
const source = (kind = 'original', extra = {}) => ({ version: 1, kind, source_id: 'single-source', original_seconds: .7, final_seconds: .3, image_ref: null, snapshot: { ignored: 'renderer' }, ...extra });
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-stage3-cover-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const input = path.join(root, 'original.mp4'); await fs.writeFile(input, 'original');
  const calls = []; let failure = false;
  const runner = async (spec, options) => {
    const arg = name => spec.args[spec.args.indexOf(name) + 1]; calls.push({ spec, input: options.input });
    if (spec.command === 'media') { await fs.mkdir(arg('--output')); await fs.writeFile(path.join(arg('--output'), 'final.mp4'), 'final'); return JSON.stringify({ output_seconds: 2, source_seconds: 1, voice_seconds: 2 }); }
    if (failure) throw new Error('受控封面失败');
    const dir = path.join(arg('--folder'), '平台素材', '小红书'); await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, '封面.jpg'), 'cover:' + options.input.data.cover_text);
    await fs.writeFile(path.join(dir, '编辑数据.json'), JSON.stringify(options.input.data)); return '{}';
  };
  const service = createTaskService({ taskRoot: path.join(root, 'tasks'), userDataDir: path.join(root, 'user'), runtime: { backend: (command, args) => ({ command, args }) }, runner });
  const request = { sourceVideo: input, script: '隔离来源测试', assets: {}, settings: { voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: false, subtitleMask: false, music: false, volume: .1, musicSpeed: 1, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', videoAspect: '9:16', coverTitle: '测试', platforms: ['xiaohongshu'], coverStyle: {}, coverSource: source() } };
  return { root, input, calls, service, request, set fail(value) { failure = value; } };
}
test('原片/成片坐标独立，缺原片仍保存final，规范snapshot与frame语义准确', async t => {
  const f = await fixture(t), result = await f.service.runTask(f.request);
  assert.equal(result.coverSource.original_seconds, .7); assert.equal(result.coverSource.final_seconds, .3);
  assert.deepEqual(Object.keys(result.coverSource.snapshot).sort(), ['name', 'size', 'mtimeMs'].sort());
  await fs.rm(f.input);
  const saved = await f.service.savePlatform({ taskId: result.id, platform: 'xiaohongshu', row: { cover_text: '成片', cover_source: source('final') } });
  assert.equal(saved.row.frame_seconds, .7); assert.equal(saved.row.cover_source.final_seconds, .3);
  assert.equal(saved.row.cover_source.snapshot.task_id, result.id);
  const last = f.calls.at(-1).spec; assert.equal(last.args[last.args.indexOf('--video') + 1], path.join(result.folder, '成片', 'final.mp4'));
  assert.equal(f.calls.filter(x => x.spec.command === 'media').length, 1);
});
test('生成前非法/未来来源和final均在建立任务目录前拒绝，旧frame读取不写回', async t => {
  const f = await fixture(t);
  for (const invalid of [source('final'), source('original', { version: 2 }), null, source('original', { original_seconds: -1 })]) {
    const request = structuredClone(f.request); request.settings.coverSource = invalid; await assert.rejects(f.service.runTask(request));
  }
  await assert.rejects(fs.stat(path.join(f.root, 'tasks')), { code: 'ENOENT' });
  const legacy = { cover_text: '旧标题', frame_seconds: 1.25, unknown: { keep: true } }, bytes = JSON.stringify(legacy);
  const row = canonicalPlatform(legacy); assert.equal(row.cover_source.original_seconds, 1.25); assert.equal(row.cover_source.final_seconds, 0); assert.equal(JSON.stringify(legacy), bytes);
  for (const bad of [null, source('original', { version: 2 }), source('wrong')]) assert.throws(() => canonicalPlatform({ ...legacy, cover_source: bad }));
  assert.throws(() => normalizeCoverSource(source('image', { image_ref: '../escape.png' })));
});
test('新图片为每任务独立副本，外图删除可保存；封面失败清理新图/配置而保留旧引用', async t => {
  const f = await fixture(t), image = path.join(f.root, 'image.png'); await fs.writeFile(image, 'controlled png bytes');
  f.request.assets.coverImage = image; f.request.settings.coverSource = source('image', { image_token: 'authorized' });
  const result = await f.service.runTask(f.request), ref = result.coverSource.image_ref;
  assert.match(ref, /^任务素材\/cover-image-.*\.png$/); assert.ok(!Object.hasOwn(result.coverSource, 'image_token'));
  await fs.rm(image);
  const imageFile = await resolveCoverImage(result.folder, ref), prior = await fs.readFile(imageFile);
  const saved = await f.service.savePlatform({ taskId: result.id, platform: 'xiaohongshu', row: { cover_text: '复用', cover_source: result.coverSource } });
  assert.equal(saved.row.cover_source.image_ref, ref); assert.ok(f.calls.at(-1).spec.args.includes('--image'));
  const beforeAssets = (await fs.readdir(path.dirname(imageFile))).sort(), beforeConfig = (await fs.readdir(path.join(result.folder, '平台素材', '小红书', '配置素材'))).sort();
  const beforeMeta = await fs.readFile(path.join(result.folder, '平台素材', '小红书', '编辑数据.json'));
  f.fail = true;
  await assert.rejects(f.service.savePlatform({ taskId: result.id, platform: 'xiaohongshu', row: { cover_text: '失败', cover_source: source('image', { image_token: 'new-authorized' }) }, assets: { coverImage: imageFile, logo: imageFile } }), /受控封面失败/);
  assert.deepEqual((await fs.readdir(path.dirname(imageFile))).sort(), beforeAssets); assert.deepEqual(await fs.readFile(imageFile), prior);
  assert.deepEqual((await fs.readdir(path.join(result.folder, '平台素材', '小红书', '配置素材'))).sort(), beforeConfig);
  assert.deepEqual(await fs.readFile(path.join(result.folder, '平台素材', '小红书', '编辑数据.json')), beforeMeta);
  f.fail = false;
  const next = structuredClone(f.request); next.assets.coverImage = imageFile; next.settings.coverSource = { ...result.coverSource, image_token: 'authorized-again' };
  const second = await f.service.runTask(next); assert.notEqual(second.coverSource.image_ref, ref);
  assert.deepEqual(await fs.readFile(await resolveCoverImage(second.folder, second.coverSource.image_ref)), prior);
});
test('磁盘未来/坏来源不能用合法请求覆盖，JPG/JSON保持字节不变', async t => {
  const f = await fixture(t), result = await f.service.runTask(f.request), dir = path.join(result.folder, '平台素材', '小红书'), meta = path.join(dir, '编辑数据.json'), jpg = path.join(dir, '封面.jpg');
  const oldJpg = await fs.readFile(jpg), valid = JSON.parse(await fs.readFile(meta, 'utf8'));
  for (const content of [JSON.stringify({ ...valid, cover_source: source('original', { version: 2 }) }), JSON.stringify({ ...valid, cover_source: null }), '{bad json']) {
    await fs.writeFile(meta, content);
    await assert.rejects(f.service.savePlatform({ taskId: result.id, platform: 'xiaohongshu', row: { cover_text: '不能覆盖', cover_source: source() } }));
    assert.equal(await fs.readFile(meta, 'utf8'), content); assert.deepEqual(await fs.readFile(jpg), oldJpg);
  }
});
for (const failure of ['source-hash', 'copied-image']) test(`图片冻结${failure}失败不持久化临时授权或未冻结来源，失败记录可兼容读取`, async t => {
  const f = await fixture(t), image = path.join(f.root, 'pending.png'); await fs.writeFile(image, 'owned image fixture');
  f.request.settings.coverSource = source('image', { image_token: 'must-never-be-persisted' });
  f.request.assets = { coverImage: image, coverImageHash: failure === 'source-hash' ? '0'.repeat(64) : await hashFile(image) };
  if (failure === 'copied-image') {
    const original = fs.copyFile;
    t.mock.method(fs, 'copyFile', async (from, to, flags) => { await original(from, to, flags); if (String(to).includes('cover-image-')) await fs.writeFile(to, 'tampered target'); });
  }
  await assert.rejects(f.service.runTask(f.request), { code: 'ASSET_UNAVAILABLE' });
  assert.deepEqual(f.calls, []);
  const [id] = await fs.readdir(path.join(f.root, 'tasks')), folder = path.join(f.root, 'tasks', id);
  const bytes = await fs.readFile(path.join(folder, 'task.json'), 'utf8'), saved = JSON.parse(bytes);
  assert.equal(saved.status, 'failed'); assert.ok(saved.error); assert.ok(!Object.hasOwn(saved.settings, 'coverSource'));
  assert.ok(!bytes.includes('image_token')); assert.ok(!bytes.includes('must-never-be-persisted'));
  assert.equal(normalizeCoverSource(saved.settings.coverSource).kind, 'original');
  assert.deepEqual(await fs.readdir(path.join(folder, '任务素材')), []);
  assert.equal(await fs.readFile(path.join(folder, '口播稿.txt'), 'utf8'), f.request.script);
});
