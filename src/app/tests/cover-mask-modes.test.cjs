const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createLibrary, templateDefaults } = require('../desktop/material-library.cjs');
const { COVER_MASK_MODES, isImageCoverMask } = require('../desktop/core/cover-mask.cjs');
const { createTaskService } = require('../desktop/core/task-service.cjs');
const { createTemplateResolver } = require('../desktop/core/template-resolver.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-cover-modes-'));
  t.after(() => removeTimedFixture(root, { recursive: true, force: true }));
  return { root, library: createLibrary(root) };
}

test('新封面默认推荐深色渐变，五模式及旧white/custom均可保存重读', async t => {
  const { root, library } = await fixture(t);
  assert.equal(templateDefaults().cover.maskMode, 'bottom-gradient');
  assert.equal(templateDefaults().cover.maskColor, '#000000');
  const image = await library.importImage({ name: '背景', category: 'background', bytes: Buffer.from('controlled image') });
  for (const mode of COVER_MASK_MODES) {
    const config = await library.saveConfig({ type: 'cover', name: mode, settings: { maskMode: mode, maskColor: '#123456', ...(isImageCoverMask(mode) ? { maskImageId: image.id } : {}) } });
    assert.equal(config.settings.maskMode, mode);
    const reloaded = (await createLibrary(root).list()).configs.find(item => item.id === config.id);
    assert.equal(reloaded.settings.maskColor, '#123456');
    assert.deepEqual(reloaded, config);
  }
  for (const settings of [{ maskMode: 'image' }, { maskMode: 'custom' }, { maskMode: 'other' }, { maskColor: '#fff' }, { maskOpacity: 101 }]) {
    await assert.rejects(library.saveConfig({ type: 'cover', name: '无效', settings }));
  }
});

test('旧模板缺少maskColor仍可应用，读取不修改快照/修订号/库字节', async t => {
  const { root, library } = await fixture(t);
  const settings = templateDefaults(); settings.cover.maskMode = 'white';
  const template = await library.saveTemplate({ name: '旧模板', settings });
  const file = path.join(root, 'material-library/library.json');
  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  delete data.templates[0].settings.cover.maskColor;
  await fs.writeFile(file, JSON.stringify(data));
  const bytes = await fs.readFile(file);
  const result = await library.resolveTemplate(template.id);
  assert.equal(result.item.settings.cover.maskMode, 'white');
  assert.equal(Object.hasOwn(result.item.settings.cover, 'maskColor'), false);
  assert.equal(result.item.revision, template.revision);
  assert.deepEqual(await fs.readFile(file), bytes);
  assert.deepEqual((await library.list()).templates[0].invalidAssets, []);
  assert.deepEqual(await fs.readFile(file), bytes);
  const prepared = await createTemplateResolver({ library, userDataDir: root }).prepareTemplate({ id: template.id, expectedRevision: template.revision });
  assert.equal(prepared.settings.cover.maskMode, 'white');
  assert.equal(prepared.settings.cover.maskColor, '#000000');
  assert.deepEqual(await fs.readFile(file), bytes);
});

test('模板新image与旧custom均解析同一冻结图片，非图片模式不启用图片素材', async t => {
  const { root, library } = await fixture(t);
  const image = await library.importImage({ name: '背景', category: 'background', bytes: Buffer.from('controlled background') });
  const resolver = createTemplateResolver({ library, userDataDir: root });
  for (const mode of ['image', 'custom', 'bottom-gradient', 'none', 'vignette', 'color', 'white']) {
    const settings = templateDefaults(); Object.assign(settings.cover, { maskMode: mode, maskImageId: image.id });
    const template = await library.saveTemplate({ name: mode, settings });
    const prepared = await resolver.prepareTemplate({ id: template.id, expectedRevision: template.revision });
    assert.equal(Boolean(prepared.assets.mask), isImageCoverMask(mode));
    assert.equal(prepared.settings.cover.maskMode, mode);
    if (isImageCoverMask(mode)) assert.equal(prepared.assetHashes.mask, image.sha256);
  }
});

test('初始化预设不改变已保存的旧白色配置或历史迁移标志', async t => {
  const { root, library } = await fixture(t);
  await library.ensureBuiltinPresets();
  const file = path.join(root, 'material-library/library.json');
  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  const cover = data.configs.find(item => item.type === 'cover');
  cover.settings.maskMode = 'white'; delete cover.settings.maskColor;
  await fs.writeFile(file, JSON.stringify(data));
  const bytes = await fs.readFile(file);
  await createLibrary(root).ensureBuiltinPresets();
  assert.deepEqual(await fs.readFile(file), bytes);
});

test('前端样式五模式与后台别名一致，opacity即时计算且不改输入', async () => {
  const { coverMaskStyle, coverMaskOptions, isImageCoverMask: frontendImage } = await import('../src/cover-mask.mjs');
  assert.equal(coverMaskOptions.length, 5);
  for (const mode of COVER_MASK_MODES) assert.equal(frontendImage(mode), isImageCoverMask(mode));
  assert.equal(coverMaskStyle({ maskMode: 'none', maskOpacity: 100 }).opacity, 0);
  assert.equal(coverMaskStyle({ maskMode: 'white', maskOpacity: 50 }).background, '#ffffff');
  assert.match(coverMaskStyle().background, /linear-gradient/);
  assert.match(coverMaskStyle({ mask_mode: 'vignette' }).background, /radial-gradient/);
  const row = { mask_mode: 'color', mask_color: '#123456', mask_opacity: 17 };
  assert.deepEqual(coverMaskStyle(row), { background: '#123456', opacity: .17 });
  row.mask_opacity = 63;
  assert.deepEqual(coverMaskStyle(row), { background: '#123456', opacity: .63 });
  assert.equal(row.mask_mode, 'color');
});

test('真实任务保存链路传递五模式和颜色，仅image/custom冻结背景图片', async t => {
  const { root } = await fixture(t);
  const video = path.join(root, 'source.mp4'), image = path.join(root, 'mask.png');
  await fs.writeFile(video, 'controlled video'); await fs.writeFile(image, 'controlled image');
  const calls = [];
  const runner = async (spec, options) => {
    const arg = key => spec.args[spec.args.indexOf(key) + 1];
    if (spec.command === 'media') {
      const output = arg('--output'); await fs.mkdir(output); await fs.writeFile(path.join(output, 'final.mp4'), 'final');
      return JSON.stringify({ output_seconds: 1, source_seconds: 1, voice_seconds: 1 });
    }
    calls.push({ args: spec.args, row: options.input.data });
    const folder = path.join(arg('--folder'), '平台素材', '小红书'); await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, '封面.jpg'), 'cover');
    await fs.writeFile(path.join(folder, '编辑数据.json'), JSON.stringify(options.input.data));
    return '{}';
  };
  const service = createTaskService({ taskRoot: path.join(root, 'tasks'), userDataDir: path.join(root, 'user'), runtime: { backend: (command, args) => ({ command, args }) }, runner });
  const request = { sourceVideo: video, script: '封面测试', assets: { mask: image }, settings: { voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: false, subtitleMask: false, music: false, volume: .1, musicSpeed: 1, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', videoAspect: '9:16', coverTitle: '测试', platforms: ['xiaohongshu'], coverStyle: { mask_mode: 'none' } } };
  const task = await service.runTask(request);
  for (const mode of COVER_MASK_MODES) {
    const saved = await service.savePlatform({ taskId: task.id, platform: 'xiaohongshu', row: { cover_text: '封面测试', mask_mode: mode, mask_color: '#2468AC', mask_opacity: 37 }, assets: { mask: image } });
    assert.equal(saved.row.mask_mode, mode); assert.equal(saved.row.mask_color, '#2468AC'); assert.equal(saved.row.mask_opacity, 37);
    assert.equal(calls.at(-1).args.includes('--mask'), isImageCoverMask(mode));
    assert.equal(Boolean(saved.row.asset_snapshot.mask), isImageCoverMask(mode));
    const stored = JSON.parse(await fs.readFile(path.join(task.folder, '平台素材/小红书/编辑数据.json'), 'utf8'));
    assert.equal(stored.mask_mode, mode); assert.equal(stored.mask_color, '#2468AC');
  }
  for (const mode of ['image', 'custom']) await assert.rejects(service.savePlatform({ taskId: task.id, platform: 'xiaohongshu', row: { cover_text: '测试', mask_mode: mode } }), /素材缺失/);
});
