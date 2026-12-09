const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLibrary } = require('../desktop/material-library.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-library-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return { root, lib: createLibrary(root) };
}

test('首次初始化提供四类预设，配乐复制到用户库且全部配置可重新保存', async t => {
  const { root, lib } = await fixture(t);
  await lib.ensureBuiltinPresets();
  const { configs } = await lib.list();
  for (const type of ['voice', 'subtitle', 'music', 'cover']) {
    assert.equal(configs.filter(x => x.type === type).length, type === 'cover' ? 7 : type === 'music' ? 10 : 4);
  }
  for (const config of configs) await lib.saveConfig(config);
  const tracks = configs.filter(x => x.type === 'music' && x.settings.enabled);
  assert.equal(tracks.length, 9);
  for (const track of tracks) {
    assert.equal(path.dirname(track.settings.sourcePath), path.join(root, 'material-library', 'music'));
    const bytes = await fs.readFile(track.settings.sourcePath);
    assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
    assert.equal(bytes.subarray(8, 12).toString(), 'WAVE');
    assert.ok(bytes.length > 100000);
  }
});

test('多实例初始化不重复创建，修改和删除的内置预设不会被恢复', async t => {
  const { root, lib } = await fixture(t);
  await Promise.all([lib.ensureBuiltinPresets(), createLibrary(root).ensureBuiltinPresets()]);
  const first = (await lib.list()).configs;
  assert.equal(first.length, 25);
  const voice = first.find(x => x.type === 'voice');
  await lib.saveConfig({ ...voice, name: '我的语速', settings: { ...voice.settings, rate: 1.3 } });
  const removed = first.find(x => x.type === 'cover');
  await lib.removeConfig(removed.id);
  await createLibrary(root).ensureBuiltinPresets();
  const second = (await lib.list()).configs;
  assert.equal(second.length, 24);
  assert.equal(second.find(x => x.id === voice.id).settings.rate, 1.3);
  assert.ok(!second.some(x => x.id === removed.id));
  assert.deepEqual(second.filter(x => x.type === 'music').map(x => x.settings.sourcePath), first.filter(x => x.type === 'music').map(x => x.settings.sourcePath));
});

test('已有同名自定义配置保持原样，其他类别仍可补齐', async t => {
  const { lib } = await fixture(t);
  const custom = await lib.saveConfig({ type: 'voice', name: '晓晓女声 · 标准口播', settings: { rate: 1.25 } });
  const deleted = await lib.saveConfig({ type: 'subtitle', name: '不显示字幕', settings: {} });
  await lib.removeConfig(deleted.id);
  await lib.ensureBuiltinPresets();
  const { configs } = await lib.list();
  assert.equal(configs.length, 24);
  assert.deepEqual(configs.find(x => x.id === custom.id), custom);
  assert.ok(!configs.some(x => x.type === 'subtitle' && x.name === deleted.name));
});

test('初始化遇到损坏数据时保留原文件', async t => {
  const { root, lib } = await fixture(t);
  await fs.mkdir(path.join(root, 'material-library'));
  const db = path.join(root, 'material-library', 'library.json');
  await fs.writeFile(db, '{broken');
  await assert.rejects(lib.ensureBuiltinPresets(), /无法解析/);
  assert.equal(await fs.readFile(db, 'utf8'), '{broken');
});

test('配置可并发创建、重启读取、更新和另存；同分类重名被拒绝', async t => {
  const { root, lib } = await fixture(t);
  const [voice, sub] = await Promise.all([
    lib.saveConfig({ type: 'voice', name: '讲解', settings: { voice: 'zh-CN-XiaoxiaoNeural', rate: 1 } }),
    lib.saveConfig({ type: 'subtitle', name: '讲解', settings: { enabled: true } })
  ]);
  await assert.rejects(lib.saveConfig({ type: 'voice', name: ' 讲解 ', settings: {} }), /同名/);
  await lib.saveConfig({ id: voice.id, type: 'voice', name: '讲解更新', settings: { rate: 1.2 } });
  const copy = await lib.saveConfig({ type: 'voice', name: '讲解副本', settings: { rate: 1.2 } });
  assert.notEqual(copy.id, voice.id);
  const reloaded = await createLibrary(root).list();
  assert.equal(reloaded.configs.length, 3);
  assert.equal(reloaded.configs.find(x => x.id === voice.id).settings.rate, 1.2);
  assert.ok(reloaded.configs.some(x => x.id === sub.id));
  await lib.removeConfig(copy.id);
  assert.equal((await lib.list()).configs.length, 2);
});

test('图片引用阻止删除；解除引用后软删除且保留文件', async t => {
  const { root, lib } = await fixture(t);
  const image = await lib.importImage({ name: '图.png', category: 'ip', bytes: Buffer.from('test') });
  const conf = await lib.saveConfig({ type: 'cover', name: '封面', settings: { ipImageId: image.id } });
  await assert.rejects(lib.removeImage(image.id), /封面/);
  await lib.saveConfig({ ...conf, settings: { ipImageId: null } });
  await lib.renameImage(image.id, '新图');
  await lib.removeImage(image.id);
  assert.equal((await lib.list()).images.length, 0);
  assert.equal(await fs.readFile(path.join(root, 'material-library', 'images', image.file), 'utf8'), 'test');
  await assert.rejects(lib.saveConfig({ type: 'cover', name: '坏引用', settings: { ipImageId: image.id } }), /不存在/);
});

test('缺失图片可见；损坏或未知版本不被覆盖', async t => {
  const { root, lib } = await fixture(t);
  const image = await lib.importImage({ name: '背景', category: 'background', bytes: Buffer.from('test') });
  await fs.rm(path.join(root, 'material-library', 'images', image.file));
  assert.equal((await lib.list()).images[0].missing, true);
  await assert.rejects(lib.imagePath(image.id), /缺失/);
  const db = path.join(root, 'material-library', 'library.json');
  await fs.writeFile(db, '{broken');
  await assert.rejects(lib.saveConfig({ type: 'voice', name: 'a', settings: {} }), /无法解析/);
  assert.equal(await fs.readFile(db, 'utf8'), '{broken');
  await fs.writeFile(db, JSON.stringify({ version: 99, configs: [], images: [], migrations: {} }));
  await assert.rejects(lib.list(), /版本/);
});

test('多个存储实例不会覆盖彼此的并发写入', async t => {
  const { root, lib } = await fixture(t);
  const second = createLibrary(root);
  await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? lib : second).saveConfig({ type: 'voice', name: `配置 ${i}`, settings: {} })));
  assert.equal((await createLibrary(root).list()).configs.length, 12);
});

test('旧单项图片迁移可重复执行，不改写旧文件，缺失时提示', async t => {
  const { root, lib } = await fixture(t);
  const file = '12345678-1234-4234-8234-123456789abc.png';
  await fs.mkdir(path.join(root, 'logos'));
  await fs.writeFile(path.join(root, 'logos', file), 'legacy');
  const metadata = JSON.stringify({ file, name: '旧图' });
  await fs.writeFile(path.join(root, 'logo-settings.json'), metadata);
  await fs.writeFile(path.join(root, 'mask-settings.json'), metadata);
  const first = await lib.migrateLegacy();
  assert.match(first.warnings.join(), /缺失/);
  await lib.migrateLegacy();
  const images = (await lib.list()).images;
  assert.equal(images.length, 1);
  assert.equal(images[0].category, 'ip');
  assert.equal(await fs.readFile(await lib.imagePath(images[0].id), 'utf8'), 'legacy');
  assert.equal(await fs.readFile(path.join(root, 'logo-settings.json'), 'utf8'), metadata);
});

test('配置范围、未知字段和图片引用均经过校验', async t => {
  const { lib } = await fixture(t);
  await assert.rejects(lib.saveConfig({ type: 'voice', name: '超速', settings: { rate: 16.01 } }), /参数无效/);
  await assert.rejects(lib.saveConfig({ type: 'cover', name: '未知', settings: { accidental: true } }), /不支持/);
  await assert.rejects(lib.saveConfig({ type: 'subtitle', name: '空图片', settings: { maskMode: 'image' } }), /参数无效/);
  const item = await lib.saveConfig({ type: 'cover', name: '默认', settings: {} });
  assert.equal(item.settings.maskOpacity, 50);
});

test('字体引用受保护，字体文件缺失时提示', async t => {
  const { root, lib } = await fixture(t);
  const bytes = Buffer.concat([Buffer.from('00010000', 'hex'), Buffer.alloc(20)]);
  const font = await lib.importFont({ name: '测试字体', extension: 'ttf', bytes });
  const conf = await lib.saveConfig({ type: 'cover', name: '艺术字', settings: { titleFont: 'custom', customFontId: font.id } });
  assert.deepEqual((await lib.readFont(font.id)).bytes, bytes);
  await assert.rejects(lib.removeFont(font.id), /艺术字/);
  await lib.removeConfig(conf.id);
  await fs.rm(path.join(root, 'material-library', 'fonts', font.file));
  assert.equal((await lib.list()).fonts[0].missing, true);
  await assert.rejects(lib.readFont(font.id), /缺失/);
  await lib.removeFont(font.id);
});

test('独立进程写入同一个素材库不会丢失配置', async t => {
  const { root, lib } = await fixture(t);
  const { spawn } = require('node:child_process');
  const modulePath = path.resolve(__dirname, '../desktop/material-library.cjs');
  const source = 'const {createLibrary}=require(process.argv[1]); createLibrary(process.argv[2]).saveConfig({type:"voice",name:process.argv[3],settings:{}}).catch(e=>{console.error(e);process.exitCode=1})';
  await Promise.all(Array.from({ length: 6 }, (_, i) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', source, modulePath, root, `进程${i}`]);
    let error = ''; child.stderr.on('data', chunk => { error += chunk; });
    child.on('error', reject); child.on('close', code => code === 0 ? resolve() : reject(new Error(error)));
  })));
  assert.equal((await lib.list()).configs.length, 6);
});
