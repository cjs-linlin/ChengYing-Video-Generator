const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createTaskService } = require('../desktop/core/task-service.cjs');
const { abortError } = require('../desktop/core/backend-runner.cjs');

const names = { xiaohongshu: '小红书', douyin: '抖音', shipinhao: '视频号' };
const settings = () => ({ voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: false, subtitleMask: false, music: false, volume: .1, musicSpeed: 1, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', videoAspect: '9:16', coverTitle: '隔离测试', platforms: ['xiaohongshu', 'douyin', 'shipinhao'], coverStyle: {} });
const arg = (spec, name) => spec.args[spec.args.indexOf(name) + 1];

async function fixture(t, override) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-task-core-'));
  t.after(() => removeTimedFixture(root, { recursive: true, force: true }));
  const sourceVideo = path.join(root, '原片 with space.mp4');
  await fs.writeFile(sourceVideo, 'original bytes');
  const taskRoot = path.join(root, 'tasks'), userDataDir = path.join(root, 'user');
  const runtime = { backend: (kind, args) => ({ command: kind, args }) };
  const calls = [];
  const defaultRunner = async (spec, options) => {
    calls.push(spec.command);
    if (spec.command === 'media') {
      const output = arg(spec, '--output'); await fs.mkdir(output, { recursive: true });
      await fs.writeFile(path.join(output, 'final.mp4'), 'valid fixture product');
      return JSON.stringify({ source_seconds: 1, voice_seconds: 1, output_seconds: 1.1, streams: [] });
    }
    const { platform, data } = options.input;
    const target = path.join(arg(spec, '--folder'), '平台素材', names[platform]);
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(path.join(target, '封面.jpg'), Buffer.from(`image:${platform}:${data.cover_text}`));
    await fs.writeFile(path.join(target, '编辑数据.json'), JSON.stringify(data));
    return JSON.stringify({ platform, folder: target });
  };
  const runner = override ? (spec, options) => override(spec, options, defaultRunner) : defaultRunner;
  const service = createTaskService({ taskRoot, userDataDir, runtime, runner });
  const request = () => ({ sourceVideo, script: '隔离测试稿件', settings: settings(), assets: {} });
  return { root, taskRoot, userDataDir, sourceVideo, service, request, calls };
}

async function record(result) { return JSON.parse(await fs.readFile(path.join(result.folder, 'meta.json'), 'utf8')); }
const coverRow = title => ({ frame_seconds: 0, cover_text: title, mask_mode: 'white', mask_opacity: 50, logo_position: 'right', logo_size: 22, title_position: 'middle', title_color: '#161616', title_align: 'center', title_font: 'Microsoft YaHei', title_size: 84, title_weight: 'normal', title_outline: true, title_effect: 'plain' });

test('普通 Node 核心冻结请求并制作三平台，原片不被修改', async t => {
  const f = await fixture(t), request = f.request();
  const running = f.service.runTask(request);
  request.settings.voice = 'changed'; request.settings.platforms.length = 0; request.script = 'changed';
  const result = await running, saved = await record(result);
  assert.equal(saved.status, 'completed');
  assert.equal(saved.settings.voice, 'zh-CN-XiaoxiaoNeural');
  assert.equal(await fs.readFile(path.join(result.folder, '口播稿.txt'), 'utf8'), '隔离测试稿件');
  assert.equal(result.coverWarnings.length, 0);
  assert.equal(Object.keys(result.coverResults).length, 3);
  for (const name of Object.values(names)) assert.ok((await fs.stat(path.join(result.folder, '平台素材', name, '封面.jpg'))).size > 0);
  assert.equal(await fs.readFile(f.sourceVideo, 'utf8'), 'original bytes');
  await assert.rejects(fs.stat(path.join(f.userDataDir, 'task-locks', result.id)), { code: 'ENOENT' });
});

test('一个平台失败继续其余平台，任务仍可加载已生成视频', async t => {
  const f = await fixture(t, (spec, options, normal) => {
    if (spec.command === 'platform' && options.input.platform === 'douyin') throw new Error('受控封面失败');
    return normal(spec, options);
  });
  const result = await f.service.runTask(f.request()), saved = await record(result);
  assert.equal(saved.status, 'completed'); assert.ok(saved.report);
  assert.ok(result.coverResults.xiaohongshu && result.coverResults.shipinhao);
  assert.match(result.coverWarnings.join(' '), /抖音.*受控封面失败/);
  assert.ok((await fs.stat(result.videoPath)).size > 0);
});

test('封面阶段取消保留 completed 与视频，不返回顶层 cancelled', async t => {
  const controller = new AbortController();
  const f = await fixture(t, (spec, options, normal) => {
    if (spec.command === 'platform' && options.input.platform === 'douyin') { controller.abort(); throw abortError(); }
    return normal(spec, options);
  });
  const result = await f.service.runTask(f.request(), { signal: controller.signal });
  assert.equal((await record(result)).status, 'completed');
  assert.equal(result.cancelled, undefined); assert.equal(result.coverCancelled, true);
  assert.ok(result.coverResults.xiaohongshu); assert.equal(result.coverResults.shipinhao, undefined);
});

test('媒体取消记录 cancelled，并等待运行器后释放锁', async t => {
  const controller = new AbortController();
  const f = await fixture(t, async () => { controller.abort(); throw abortError(); });
  await assert.rejects(f.service.runTask(f.request(), { signal: controller.signal }), { name: 'AbortError' });
  const [id] = await fs.readdir(f.taskRoot);
  const saved = JSON.parse(await fs.readFile(path.join(f.taskRoot, id, 'meta.json'), 'utf8'));
  assert.equal(saved.status, 'cancelled');
  await assert.rejects(fs.stat(path.join(f.userDataDir, 'task-locks', id)), { code: 'ENOENT' });
});

test('制作期间同一任务不能被另一次封面保存获取锁', async t => {
  let releaseMedia, mediaReady;
  const ready = new Promise(resolve => { mediaReady = resolve; });
  const wait = new Promise(resolve => { releaseMedia = resolve; });
  t.after(() => releaseMedia());
  const f = await fixture(t, async (spec, options, normal) => {
    if (spec.command === 'media') { mediaReady(path.basename(path.dirname(arg(spec, '--output')))); await wait; }
    return normal(spec, options);
  });
  const running = f.service.runTask(f.request());
  const taskId = await ready;
  await assert.rejects(f.service.savePlatform({ taskId, platform: 'xiaohongshu', row: coverRow('new'), assets: {} }), /正在|处理/);
  releaseMedia(); await running;
});

test('新任务手动封面剔除未知字段，损坏编辑记录不改变有效封面', async t => {
  const f = await fixture(t), request = f.request(); request.settings.platforms = [];
  const result = await f.service.runTask(request);
  await f.service.savePlatform({ taskId: result.id, platform: 'xiaohongshu', row: coverRow('first'), assets: {} });
  const base = path.join(result.folder, '平台素材', '小红书'), meta = path.join(base, '编辑数据.json'), image = path.join(base, '封面.jpg');
  const previous = JSON.parse(await fs.readFile(meta, 'utf8')); previous.legacyField = 'keep'; await fs.writeFile(meta, JSON.stringify(previous));
  await f.service.savePlatform({ taskId: result.id, platform: 'xiaohongshu', row: coverRow('second'), assets: {} });
  assert.equal(JSON.parse(await fs.readFile(meta, 'utf8')).legacyField, undefined);
  const before = await fs.readFile(image); await fs.writeFile(meta, '{bad');
  await assert.rejects(f.service.savePlatform({ taskId: result.id, platform: 'xiaohongshu', row: coverRow('third'), assets: {} }), /数据|JSON|解析/);
  assert.deepEqual(await fs.readFile(image), before);
  await assert.rejects(f.service.savePlatform({ taskId: '../escape', platform: 'xiaohongshu', row: coverRow('x'), assets: {} }), /编号|路径/);
});

test('封面配置提交失败回滚此前有效 JPG/JSON', async t => {
  const f = await fixture(t), request = f.request(); request.settings.platforms = [];
  const result = await f.service.runTask(request), input = { taskId: result.id, platform: 'xiaohongshu', row: coverRow('first'), assets: {} };
  await f.service.savePlatform(input);
  const base = path.join(result.folder, '平台素材', '小红书'), meta = path.join(base, '编辑数据.json'), image = path.join(base, '封面.jpg');
  const originalImage = await fs.readFile(image), originalMeta = await fs.readFile(meta), originalRename = fs.rename;
  let injected = false;
  t.mock.method(fs, 'rename', async (from, to) => {
    if (!injected && to === meta) { injected = true; throw Object.assign(new Error('受控保存失败'), { code: 'EPERM' }); }
    return originalRename(from, to);
  });
  await assert.rejects(f.service.savePlatform({ ...input, row: coverRow('changed') }), /受控保存失败/);
  assert.equal(injected, true);
  assert.deepEqual(await fs.readFile(image), originalImage); assert.deepEqual(await fs.readFile(meta), originalMeta);
});

test('新记录和平台快照剔除分层未知字段与临时授权，原片和封面实际读取归档副本', async t => {
  const marker = 'nested-private-canary';
  const inputs = [];
  const f = await fixture(t, async (spec, options, normal) => {
    inputs.push(arg(spec, '--video'));
    const output = await normal(spec, options);
    if (spec.command === 'media') {
      await fs.unlink(f.sourceVideo);
      return JSON.stringify({ ...JSON.parse(output), private: marker, streams: [{ type: 'video', extra: marker, duration: { private: marker } }] });
    }
    const meta = path.join(arg(spec, '--folder'), '平台素材', names[options.input.platform], '编辑数据.json');
    await fs.writeFile(meta, JSON.stringify({ ...options.input.data, injected: { key: marker } }));
    return output;
  });
  const request = f.request();
  request.settings.extra = marker;
  request.settings.coverStyle.private = { key: marker };
  request.settings.subtitleMaskStyle = { mode: 'color', color: '#000000', opacity: 20, private: marker };
  request.settings.coverSource = { version: 1, kind: 'original', source_id: 'single-source', original_seconds: 0, final_seconds: 0, image_ref: null, snapshot: { private: marker } };
  const result = await f.service.runTask(request);
  const saved = await record(result);
  assert.deepEqual(saved.report.streams, [{ type: 'video' }]);
  assert.equal(JSON.stringify(saved).includes(marker), false);
  assert.ok(!Object.hasOwn(saved, 'inputVideo') && !Object.hasOwn(saved, 'inputMusic'));
  assert.ok(inputs.every(x => x === path.join(result.folder, saved.source.relative)));
  assert.equal(result.coverWarnings.length, 0);
  await assert.rejects(fs.stat(path.join(result.folder, 'task.json')), { code: 'ENOENT' });
  for (const name of Object.values(names)) {
    assert.ok(!(await fs.readFile(path.join(result.folder, '平台素材', name, '编辑数据.json'), 'utf8')).includes(marker));
  }
});

test('在 committing 收到取消时不启动媒体，正式归档的状态为 cancelled', async t => {
  const controller = new AbortController();
  const f = await fixture(t);
  await assert.rejects(f.service.runTask(f.request(), { signal: controller.signal, onArchiveProgress: e => {
    if (e.phase === 'committing') controller.abort();
  } }), { committed: true, name: 'AbortError' });
  assert.deepEqual(f.calls, []);
  const [id] = await fs.readdir(f.taskRoot);
  assert.equal((await record({ folder: path.join(f.taskRoot, id) })).status, 'cancelled');
});
