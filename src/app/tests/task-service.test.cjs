const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createTaskService } = require('../desktop/core/task-service.cjs');
const { abortError } = require('../desktop/core/backend-runner.cjs');

const settings = () => ({ voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: false, subtitleMask: false, music: false, volume: .1, musicSpeed: 1, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', videoAspect: '9:16', exportScript: true });
const arg = (spec, name) => spec.args[spec.args.indexOf(name) + 1];

async function fixture(t, override) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-task-core-'));
  t.after(() => removeTimedFixture(root, { recursive: true, force: true }));
  const sourceVideo = path.join(root, '原片 with space.mp4');
  await fs.writeFile(sourceVideo, 'original bytes');
  const taskRoot = path.join(root, 'tasks'), userDataDir = path.join(root, 'user');
  const runtime = { backend: (kind, args) => ({ command: kind, args }) };
  const calls = [];
  const defaultRunner = async spec => {
    calls.push(spec.command);
    if (spec.command !== 'media') throw new Error('unexpected backend: ' + spec.command);
    const output = arg(spec, '--output'); await fs.mkdir(output, { recursive: true });
    await fs.writeFile(path.join(output, 'final.mp4'), 'valid fixture product');
    return JSON.stringify({ source_seconds: 1, voice_seconds: 1, output_seconds: 1.1, streams: [] });
  };
  const runner = override ? (spec, options) => override(spec, options, defaultRunner) : defaultRunner;
  const service = createTaskService({ taskRoot, userDataDir, runtime, runner });
  const request = () => ({ sourceVideo, script: '隔离测试稿件', settings: settings(), assets: {} });
  return { root, taskRoot, userDataDir, sourceVideo, service, request, calls };
}

async function record(result) { return JSON.parse(await fs.readFile(path.join(result.folder, 'meta.json'), 'utf8')); }

test('普通 Node 核心冻结请求并生成 MP4，原片不被修改且不生成平台素材', async t => {
  const f = await fixture(t), request = f.request();
  const running = f.service.runTask(request);
  request.settings.voice = 'changed'; request.script = 'changed';
  const result = await running, saved = await record(result);
  assert.equal(saved.status, 'completed');
  assert.equal(saved.settings.voice, 'zh-CN-XiaoxiaoNeural');
  assert.equal(saved.settings.exportScript, true);
  assert.equal(Object.hasOwn(saved.settings, 'platforms'), false);
  assert.equal(Object.hasOwn(saved.settings, 'coverSource'), false);
  assert.equal(await fs.readFile(path.join(result.folder, '口播稿.txt'), 'utf8'), '隔离测试稿件');
  assert.equal(result.coverWarnings, undefined);
  assert.equal(await fs.stat(path.join(result.folder, '平台素材')).then(() => true, () => false), false);
  assert.equal(await fs.readFile(f.sourceVideo, 'utf8'), 'original bytes');
  assert.equal(await fs.stat(path.join(f.userDataDir, 'task-locks', result.id)).then(() => true, () => false), false);
});

test('口播稿导出开关 false 原样保存，旧封面字段不写入新任务', async t => {
  const f = await fixture(t), request = f.request();
  request.settings.exportScript = false;
  request.settings.coverTitle = '旧标题'; request.settings.platforms = ['douyin']; request.settings.coverStyle = { mask_mode: 'white' };
  const result = await f.service.runTask(request), saved = await record(result);
  assert.equal(saved.settings.exportScript, false);
  assert.equal(Object.hasOwn(saved.settings, 'coverTitle'), false);
  assert.equal(Object.hasOwn(saved.settings, 'platforms'), false);
  assert.equal(Object.hasOwn(saved.settings, 'coverStyle'), false);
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

test('制作期间同一任务不能被第二次生成并发写入', async t => {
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
  await assert.rejects(f.service.runTask(f.request(), { taskId }), /锁|正在|处理|占用|存在/);
  releaseMedia(); await running;
  assert.deepEqual(f.calls, ['media']);
});

test('新记录剔除分层未知字段与临时授权，原片实际读取归档副本', async t => {
  const marker = 'nested-private-canary';
  const inputs = [];
  const f = await fixture(t, async (spec, options, normal) => {
    inputs.push(arg(spec, '--video'));
    const output = await normal(spec, options);
    await fs.unlink(f.sourceVideo);
    return JSON.stringify({ ...JSON.parse(output), private: marker, streams: [{ type: 'video', extra: marker, duration: { private: marker } }] });
  });
  const request = f.request();
  request.settings.extra = marker;
  request.settings.subtitleMaskStyle = { mode: 'color', color: '#000000', opacity: 20, private: marker };
  const result = await f.service.runTask(request);
  const saved = await record(result);
  assert.deepEqual(saved.report.streams, [{ type: 'video' }]);
  assert.equal(JSON.stringify(saved).includes(marker), false);
  assert.ok(!Object.hasOwn(saved, 'inputVideo') && !Object.hasOwn(saved, 'inputMusic'));
  assert.ok(inputs.every(x => x === path.join(result.folder, saved.source.relative)));
  assert.equal(await fs.stat(path.join(result.folder, 'task.json')).then(() => true, () => false), false);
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
