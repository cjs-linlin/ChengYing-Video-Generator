const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createTaskService } = require('../desktop/core/task-service.cjs');
const { createExportService } = require('../desktop/core/export-service.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-legacy-cover-'));
  t.after(() => removeTimedFixture(root, { recursive: true, force: true }));
  const input = path.join(root, 'original.mp4'); await fs.writeFile(input, 'original');
  const calls = [];
  const runner = async spec => {
    calls.push(spec);
    if (spec.command !== 'media') throw new Error('unexpected backend: ' + spec.command);
    const arg = name => spec.args[spec.args.indexOf(name) + 1];
    await fs.mkdir(arg('--output')); await fs.writeFile(path.join(arg('--output'), 'final.mp4'), 'final');
    return JSON.stringify({ output_seconds: 2, source_seconds: 1, voice_seconds: 2 });
  };
  const taskRoot = path.join(root, 'tasks'), userDataDir = path.join(root, 'user');
  const service = createTaskService({ taskRoot, userDataDir, runtime: { backend: (command, args) => ({ command, args }) }, runner });
  const settings = { voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: false, subtitleMask: false, music: false, volume: .1, musicSpeed: 1, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', videoAspect: '9:16', exportScript: true };
  return { root, input, calls, service, taskRoot, userDataDir, request: () => ({ sourceVideo: input, script: '隔离来源测试', assets: {}, settings }) };
}

test('新任务忽略旧封面参数且不生成平台素材，成片与原片正常归档', async t => {
  const f = await fixture(t), request = f.request();
  request.settings = { ...request.settings, coverTitle: '旧标题', platforms: ['xiaohongshu', 'douyin'], coverStyle: { mask_mode: 'white' }, coverSource: { version: 99, kind: 'future', original_seconds: -1 } };
  const result = await f.service.runTask(request), saved = JSON.parse(await fs.readFile(path.join(result.folder, 'meta.json'), 'utf8'));
  assert.equal(saved.status, 'completed');
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].command, 'media');
  assert.equal(await fs.stat(path.join(result.folder, '平台素材')).then(() => true, () => false), false);
  for (const key of ['coverTitle', 'platforms', 'coverStyle', 'coverSource']) assert.equal(Object.hasOwn(saved.settings, key), false);
  assert.equal(await fs.readFile(f.input, 'utf8'), 'original');
  assert.ok((await fs.stat(path.join(result.folder, '成片', 'final.mp4'))).size > 0);
});

test('旧任务归档封面字节保持不变，单入口导出仍可附带复制旧封面', async t => {
  const f = await fixture(t), result = await f.service.runTask(f.request());
  const folder = result.folder, meta = path.join(folder, 'meta.json'), metaBefore = await fs.readFile(meta);
  const legacy = JSON.parse(metaBefore);
  legacy.settings = { ...legacy.settings, coverTitle: '旧封面', platforms: ['xiaohongshu'], coverStyle: { mask_mode: 'white' }, coverSource: { version: 1, kind: 'image', source_id: 'single-source', original_seconds: 0, image_ref: '任务素材/cover-image-missing.png', snapshot: {} } };
  legacy.assets = { ...legacy.assets, logo: '任务素材/logo.png', font: '任务素材/font.ttf' };
  const metaBytes = Buffer.from(JSON.stringify(legacy, null, 2), 'utf8');
  await fs.writeFile(meta, metaBytes);
  await fs.mkdir(path.join(folder, '平台素材', '小红书'), { recursive: true });
  await fs.writeFile(path.join(folder, '平台素材', '小红书', '封面.jpg'), 'legacy-jpg-bytes');
  const out = path.join(f.root, 'export'); await fs.mkdir(out);
  const service = createExportService({ userDataDir: f.userDataDir, chooseDirectory: async () => ({ directory: out }) });
  const exported = await service.exportArtifacts({ folder, kind: 'bundle' });
  assert.equal(exported.ok, true, exported.error);
  assert.deepEqual(exported.files.sort(), ['成片.mp4', '小红书-封面.jpg', '口播稿.txt'].sort());
  assert.equal(await fs.readFile(path.join(exported.folder, '小红书-封面.jpg'), 'utf8'), 'legacy-jpg-bytes');
  assert.deepEqual(await fs.readFile(meta), metaBytes);
});
