const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createTaskService } = require('../desktop/core/task-service.cjs');
const { makeMediaFixture, offlineRuntime, appRoot } = require('./helpers/media-fixture.cjs');

test('无 Electron 的共享入口真实生成 MP4，不生成旧平台素材，改变 cwd 仍可运行', { timeout: 120000 }, async () => {
  assert.equal(process.versions.electron, undefined);
  const cacheRoot = path.resolve(appRoot, '../../tests/.cache/stage1');
  await fs.mkdir(cacheRoot, { recursive: true });
  const root = await fs.mkdtemp(path.join(cacheRoot, 'headless-'));
  const media = await makeMediaFixture(path.join(root, '原片 输入'));
  const before = await fs.readFile(media.source);
  const runtime = offlineRuntime({ appRoot }, media.voice);
  const service = createTaskService({ taskRoot: path.join(root, '任务'), userDataDir: path.join(root, '用户数据'), runtime });
  const priorCwd = process.cwd();
  let result;
  try {
    process.chdir(root);
    result = await service.runTask({ sourceVideo: media.source, sourceMusic: media.music, script: '无头核心测试', assets: {}, settings: {
      voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: true, subtitleMask: true, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom',
      music: true, volume: .1, musicSpeed: 1.5, videoAspect: '9:16', exportScript: true
    } });
  } finally { process.chdir(priorCwd); }
  assert.deepEqual(await fs.readFile(media.source), before);
  const video = JSON.parse(execFileSync(runtime.tool('ffprobe'), ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', result.videoPath], { encoding: 'utf8', windowsHide: true }));
  assert.ok(video.streams.some(x => x.codec_type === 'video')); assert.ok(video.streams.some(x => x.codec_type === 'audio'));
  assert.ok(Math.abs(Number(video.format.duration) - result.report.voice_seconds) < .2);
  assert.equal(await fs.stat(path.join(result.folder, '平台素材')).then(() => true, () => false), false);
  assert.ok((await fs.readFile(path.join(result.folder, '成片/subtitle.srt'), 'utf8')).includes('无头核心测试'));
  const meta = JSON.parse(await fs.readFile(path.join(result.folder, 'meta.json'), 'utf8'));
  assert.equal(meta.settings.exportScript, true);
  assert.equal(Object.hasOwn(meta.settings, 'platforms'), false);
  await fs.writeFile(path.join(cacheRoot, 'headless-result.json'), JSON.stringify({ ...result, videoStreams: video.streams.map(s => ({ type: s.codec_type, duration: s.duration })) }, null, 2));
});
