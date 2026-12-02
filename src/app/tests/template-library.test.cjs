const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID, createHash } = require('node:crypto');
const { createLibrary, templateDefaults } = require('../desktop/material-library.cjs');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-template-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'material-library'), db = path.join(dir, 'library.json');
  await fs.mkdir(dir);
  return { root, dir, db, lib: createLibrary(root) };
}
async function assets(f) {
  const logo = await f.lib.importImage({ name: 'IP', category: 'ip', bytes: Buffer.from('logo') });
  const mask = await f.lib.importImage({ name: '背景', category: 'background', bytes: Buffer.from('mask') });
  const font = await f.lib.importFont({ name: '字体', extension: 'ttf', bytes: Buffer.concat([Buffer.from('00010000', 'hex'), Buffer.alloc(20)]) });
  const music = path.join(f.root, 'music.wav'); await fs.writeFile(music, 'music bytes');
  const settings = templateDefaults();
  Object.assign(settings.voice, { rate: 1.25 });
  Object.assign(settings.subtitle, { size: 24, maskMode: 'image', maskImageId: mask.id });
  Object.assign(settings.music, { enabled: true, sourcePath: music, volume: .25, speed: 1.5 });
  Object.assign(settings.cover, { ipImageId: logo.id, maskMode: 'custom', maskImageId: mask.id, titleFont: 'custom', customFontId: font.id, titleSize: 100 });
  settings.videoAspect = '16:9';
  return { logo, mask, font, music, settings };
}

test('v1 首开原字节备份、保留旧字段和软删除，多个实例只迁移一次', async t => {
  const f = await fixture(t), id = randomUUID();
  await fs.mkdir(path.join(f.dir, 'images')); await fs.writeFile(path.join(f.dir, 'images', `${id}.png`), 'old');
  const old = { version: 1, configs: [{ id: randomUUID(), type: 'voice', name: '旧项', settings: {}, deleted: true }], images: [{ id, name: '旧图', file: `${id}.png`, category: 'ip' }], migrations: { prior: { value: 8 } }, future: { keep: true } };
  const raw = Buffer.from(' \r\n' + JSON.stringify(old, null, 3) + '\r\n'); await fs.writeFile(f.db, raw);
  await Promise.all([f.lib.list(), createLibrary(f.root).list(), createLibrary(f.root).ensureBuiltinPresets()]);
  const saved = JSON.parse(await fs.readFile(f.db, 'utf8'));
  assert.equal(saved.version, 2); assert.deepEqual(saved.future, old.future); assert.equal(saved.configs[0].deleted, true);
  assert.deepEqual(saved.migrations.prior, old.migrations.prior); assert.deepEqual(saved.fonts, []);
  assert.equal(saved.images[0].sha256, hash('old'));
  assert.deepEqual(await fs.readFile(path.join(f.dir, saved.migrations.libraryV2.backupFile)), raw);
  assert.equal((await fs.readdir(path.join(f.dir, 'backups'))).length, 1);
});

test('v1 缺失和异常素材保留为 null hash 并提示，不自动冻结后来的替换文件', async t => {
  const f = await fixture(t), id = randomUUID();
  await fs.writeFile(f.db, JSON.stringify({ version: 1, configs: [], images: [{ id, name: '缺图', category: 'ip', file: `${id}.png` }], fonts: [{ id: randomUUID(), name: '异常', file: '../outside.ttf' }], migrations: {} }));
  const result = await f.lib.list();
  assert.equal(result.images[0].sha256, null); assert.equal(result.fonts[0].sha256, null); assert.match(result.warnings.join(), /缺图|异常/);
  await fs.mkdir(path.join(f.dir, 'images')); await fs.writeFile(path.join(f.dir, 'images', `${id}.png`), 'later');
  await assert.rejects(f.lib.imagePath(id), { code: 'ASSET_UNAVAILABLE' });
});

for (const fail of ['backup', 'rename']) test(`迁移 ${fail} 失败不改原库`, async t => {
  const f = await fixture(t), raw = Buffer.from('{"version":1,"configs":[],"images":[],"migrations":{}}'); await fs.writeFile(f.db, raw);
  if (fail === 'backup') {
    const original = fs.writeFile; t.mock.method(fs, 'writeFile', async (file, ...args) => { if (String(file).includes('library-v1-')) throw new Error('backup blocked'); return original(file, ...args); });
  } else { const original = fs.rename; t.mock.method(fs, 'rename', async (from, to) => { if (to === f.db) throw new Error('rename blocked'); return original(from, to); }); }
  await assert.rejects(f.lib.list(), /blocked/); assert.deepEqual(await fs.readFile(f.db), raw);
});

test('坏库、未来版本和非法必要结构均不备份不覆盖', async t => {
  const f = await fixture(t);
  for (const raw of ['{bad', '{"version":99,"configs":[],"images":[],"migrations":{}}', '{"version":1,"configs":[],"images":[],"migrations":[]}']) {
    await fs.writeFile(f.db, raw); await assert.rejects(f.lib.list()); assert.equal(await fs.readFile(f.db, 'utf8'), raw);
  }
  await assert.rejects(fs.stat(path.join(f.dir, 'backups')), { code: 'ENOENT' });
});

test('五项保存/更新/另存/重开独立于原配置，revision 防旧修改和删除', async t => {
  const f = await fixture(t), a = await assets(f);
  const sources = [];
  for (const type of ['voice', 'subtitle', 'music', 'cover']) sources.push(await f.lib.saveConfig({ type, name: '同名', settings: a.settings[type] }));
  const first = await f.lib.saveTemplate({ name: '同名', settings: a.settings });
  assert.equal(first.revision, 1); assert.notEqual(first.settings.music.sourcePath, a.music);
  a.settings.voice.rate = 1;
  for (const source of sources) { await f.lib.saveConfig({ ...source, settings: {} }); await f.lib.removeConfig(source.id); }
  const updated = await f.lib.saveTemplate({ id: first.id, expectedRevision: 1, name: '修改', settings: first.settings });
  assert.equal(updated.revision, 2); assert.equal(updated.settings.voice.rate, 1.25);
  assert.equal(updated.settings.music.sourcePath, first.settings.music.sourcePath);
  await assert.rejects(f.lib.saveTemplate({ id: first.id, expectedRevision: 1, name: '旧修改', settings: first.settings }), { code: 'REVISION_CONFLICT' });
  await assert.rejects(f.lib.removeTemplate({ id: first.id, expectedRevision: 1 }), { code: 'REVISION_CONFLICT' });
  const copy = await f.lib.saveTemplate({ name: '另存', settings: updated.settings }); assert.notEqual(copy.id, first.id);
  assert.deepEqual((await createLibrary(f.root).resolveTemplate(first.id)).item, updated);
});

test('图片或字体字节篡改、模板hash与登记hash分歧都不能静默重新登记', async t => {
  const f = await fixture(t), a = await assets(f), item = await f.lib.saveTemplate({ name: '素材完整性', settings: a.settings });
  const dbBytes = await fs.readFile(f.db), image = path.join(f.dir, 'images', a.logo.file), bytes = await fs.readFile(image);
  await fs.writeFile(image, 'tampered');
  await assert.rejects(f.lib.imagePath(a.logo.id), { code: 'ASSET_UNAVAILABLE' });
  await assert.rejects(f.lib.resolveTemplate(item.id), { code: 'ASSET_UNAVAILABLE' });
  await assert.rejects(f.lib.saveTemplate({ id: item.id, expectedRevision: 1, name: item.name, settings: item.settings }), { code: 'ASSET_UNAVAILABLE' });
  assert.deepEqual(await fs.readFile(f.db), dbBytes); await fs.writeFile(image, bytes);
  const data = JSON.parse(dbBytes); data.templates[0].assetHashes.logo = '0'.repeat(64); await fs.writeFile(f.db, JSON.stringify(data));
  await assert.rejects(f.lib.resolveTemplate(item.id), { code: 'ASSET_UNAVAILABLE' });
  await fs.writeFile(f.db, dbBytes); await fs.writeFile(path.join(f.dir, 'fonts', a.font.file), 'tampered');
  await assert.rejects(f.lib.readFont(a.font.id), { code: 'ASSET_UNAVAILABLE' });
});

test('v2 后续写入保留未知字段、旧迁移标记和既有默认，不再次备份', async t => {
  const f = await fixture(t), item = await f.lib.saveTemplate({ name: '默认', settings: templateDefaults() }); await f.lib.setDefaultTemplate(item.id);
  const data = JSON.parse(await fs.readFile(f.db, 'utf8')); data.future = { keep: [1, 2] }; data.migrations.oldMark = { keep: true }; await fs.writeFile(f.db, JSON.stringify(data));
  await createLibrary(f.root).saveConfig({ type: 'voice', name: '追加', settings: {} });
  const after = JSON.parse(await fs.readFile(f.db, 'utf8')); assert.deepEqual(after.future, data.future); assert.deepEqual(after.migrations.oldMark, data.migrations.oldMark); assert.equal(after.defaultTemplateId, item.id);
  await assert.rejects(fs.stat(path.join(f.dir, 'backups')), { code: 'ENOENT' });
  await f.lib.setDefaultTemplate(null); assert.equal((await f.lib.list()).defaultTemplateId, null);
});

test('伪受管音频路径与最后字体失败均不遗留新副本', async t => {
  const f = await fixture(t), a = await assets(f), base = templateDefaults();
  const fake = path.join(f.dir, 'music', 'not-an-id.wav'); await fs.mkdir(path.dirname(fake)); await fs.writeFile(fake, 'fake');
  await assert.rejects(f.lib.saveTemplate({ name: '伪路径', settings: { ...base, music: { ...base.music, sourcePath: fake } } }), { code: 'ASSET_UNAVAILABLE' });
  const fontFile = path.join(f.dir, 'fonts', a.font.file); await fs.rm(fontFile);
  await assert.rejects(f.lib.saveTemplate({ name: '最后失败', settings: a.settings }), { code: 'ASSET_UNAVAILABLE' });
  assert.deepEqual(await fs.readdir(path.dirname(fake)), ['not-an-id.wav']); assert.equal((await f.lib.list()).templates.length, 0);
});

test('模板独有图片/字体引用保护，删除默认同次清空且保留文件', async t => {
  const f = await fixture(t), a = await assets(f), item = await f.lib.saveTemplate({ name: '成套引用', settings: a.settings });
  await assert.rejects(f.lib.removeImage(a.logo.id), /成套模板.*成套引用/);
  await assert.rejects(f.lib.removeFont(a.font.id), /成套模板.*成套引用/);
  await f.lib.setDefaultTemplate(item.id);
  assert.deepEqual(await f.lib.removeTemplate({ id: item.id, expectedRevision: 1 }), { ok: true, defaultTemplateId: null });
  await f.lib.removeImage(a.logo.id); await f.lib.removeFont(a.font.id);
  assert.ok((await fs.stat(item.settings.music.sourcePath)).isFile());
});

test('源 BGM 改删不影响模板，篡改登记素材或受管 BGM 则保存解析默认都失败', async t => {
  const f = await fixture(t), a = await assets(f), item = await f.lib.saveTemplate({ name: '冻结', settings: a.settings });
  await fs.writeFile(a.music, 'changed'); await fs.rm(a.music);
  assert.equal(await fs.readFile((await f.lib.resolveTemplate(item.id)).assets.music.file, 'utf8'), 'music bytes');
  await fs.writeFile(item.settings.music.sourcePath, 'tampered');
  for (const action of [() => f.lib.resolveTemplate(item.id), () => f.lib.setDefaultTemplate(item.id), () => f.lib.saveTemplate({ id: item.id, expectedRevision: 1, name: '冻结', settings: item.settings })]) await assert.rejects(action(), { code: 'ASSET_UNAVAILABLE' });
  const view = (await f.lib.list()).templates[0]; assert.ok(view.invalidAssets.length); assert.equal(view.previewUrl, '');
});

test('inactive 引用仍保存校验 hash，resolve active assets 为 null，list 合并默认和迁移警告', async t => {
  const f = await fixture(t), a = await assets(f);
  a.settings.music.enabled = false; a.settings.subtitle.enabled = false; a.settings.cover.maskMode = 'white'; a.settings.cover.titleFont = 'Microsoft YaHei';
  const item = await f.lib.saveTemplate({ name: '禁用', settings: a.settings });
  assert.ok(item.assetHashes.music && item.assetHashes.mask && item.assetHashes.font && item.assetHashes.subtitleMask);
  const result = await f.lib.resolveTemplate(item.id);
  for (const role of ['music', 'mask', 'font', 'subtitleMask']) assert.equal(result.assets[role], null);
  await fs.rm(path.join(f.dir, 'images', a.mask.file));
  await assert.rejects(f.lib.resolveTemplate(item.id), { code: 'ASSET_UNAVAILABLE' });
  const data = JSON.parse(await fs.readFile(f.db, 'utf8')); data.defaultTemplateId = item.id; data.migrations.libraryV2 = { warnings: ['旧迁移警告'] }; await fs.writeFile(f.db, JSON.stringify(data));
  const listed = await f.lib.list(); assert.match(listed.warnings.join(), /旧迁移警告/); assert.match(listed.warnings.join(), /默认/);
});

test('未知秘密字段、缺五项、伪音乐路径以及修改失败均不改库', async t => {
  const f = await fixture(t), settings = templateDefaults(); const first = await f.lib.saveTemplate({ name: '基础', settings });
  const before = await fs.readFile(f.db);
  const bad = [ { ...settings, apiKey: 'secret' }, { ...settings, voice: { ...settings.voice, token: 'secret' } }, { voice: settings.voice }, { ...settings, music: { ...settings.music, sourcePath: 'selected' } }, { ...settings, music: { ...settings.music, sourcePath: path.join(f.root, 'bad.exe') } } ];
  for (const s of bad) { await assert.rejects(f.lib.saveTemplate({ id: first.id, expectedRevision: 1, name: '坏项', settings: s }), e => ['INVALID_TEMPLATE', 'ASSET_UNAVAILABLE'].includes(e.code)); assert.deepEqual(await fs.readFile(f.db), before); }
  await assert.rejects(f.lib.saveTemplate({ name: '基础', settings }), /同名/);
});

test('目标复制和 JSON 保存失败只清理新受管文件，旧模板保持原样', async t => {
  const f = await fixture(t), a = await assets(f), item = await f.lib.saveTemplate({ name: '旧模板', settings: a.settings });
  const original = fs.rename, before = await fs.readFile(f.db), oldFiles = await fs.readdir(path.dirname(item.settings.music.sourcePath));
  t.mock.method(fs, 'rename', async (from, to) => { if (to === f.db) throw new Error('write blocked'); return original(from, to); });
  await assert.rejects(f.lib.saveTemplate({ id: item.id, expectedRevision: 1, name: '新名', settings: a.settings }), /blocked/);
  assert.deepEqual(await fs.readFile(f.db), before); assert.deepEqual(await fs.readdir(path.dirname(item.settings.music.sourcePath)), oldFiles);
});

test('复制完成后的音乐被改写仍按最初冻结hash失败，不重新登记新字节', async t => {
  const f = await fixture(t), a = await assets(f), originalOpen = fs.open, originalCopy = fs.copyFile;
  let musicTarget, tampered = false;
  t.mock.method(fs, 'copyFile', async (from, to, flags) => { await originalCopy(from, to, flags); if (String(to).endsWith('.wav')) musicTarget = to; });
  // Hashing is streamed through FileHandle; inject the race when the next
  // asset is opened, after the music's initial verified copy has completed.
  t.mock.method(fs, 'open', async (file, ...args) => {
    if (musicTarget && String(file).endsWith(a.logo.file)) { const target = musicTarget; musicTarget = null; tampered = true; await fs.writeFile(target, 'late-tamper'); }
    return originalOpen(file, ...args);
  });
  await assert.rejects(f.lib.saveTemplate({ name: '竞态保护', settings: a.settings }), { code: 'ASSET_UNAVAILABLE' });
  assert.equal(tampered, true);
  assert.equal((await f.lib.list()).templates.length, 0); assert.deepEqual(await fs.readdir(path.join(f.dir, 'music')), []);
});

test('已保存模板缺 hash 或不完整快照明确拒绝解析，不能按当前字节或默认值补基线', async t => {
  const f = await fixture(t), item = await f.lib.saveTemplate({ name: '完整', settings: templateDefaults() });
  const data = JSON.parse(await fs.readFile(f.db, 'utf8'));
  delete data.templates[0].assetHashes; await fs.writeFile(f.db, JSON.stringify(data));
  await assert.rejects(f.lib.resolveTemplate(item.id), { code: 'ASSET_UNAVAILABLE' });
  data.templates[0].assetHashes = item.assetHashes; delete data.templates[0].settings.voice.rate; await fs.writeFile(f.db, JSON.stringify(data));
  await assert.rejects(f.lib.resolveTemplate(item.id), { code: 'INVALID_TEMPLATE' });
});
