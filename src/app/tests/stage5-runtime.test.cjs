const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');

test('阶段5两个后台入口注入明确媒体工具，冻结版保持类型分发', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'stage5-runtime-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const python = path.join(root, 'python.exe'), ffmpeg = path.join(root, 'ffmpeg.exe'), ffprobe = path.join(root, 'ffprobe.exe');
  await Promise.all(['narration_prepare.py', 'multistage_media.py', 'python.exe', 'ffmpeg.exe', 'ffprobe.exe'].map(name => fs.writeFile(path.join(root, name), '# fixture')));
  const runtime = createRuntimeLocator({ appRoot: root, pythonPath: python, ffmpegPath: ffmpeg, ffprobePath: ffprobe, env: { PATH: '' } });
  for (const [kind, script] of [['narration', 'narration_prepare.py'], ['stage-media', 'multistage_media.py']]) {
    const spec = runtime.backend(kind, ['--output', 'controlled-output']);
    assert.equal(spec.command, python);
    assert.equal(spec.args[0], path.join(root, script));
    assert.equal(spec.env.STUDIO_FFMPEG_PATH, ffmpeg);
    assert.equal(spec.env.STUDIO_FFPROBE_PATH, ffprobe);
  }
  await fs.mkdir(path.join(root, 'resources', 'backend'), { recursive: true });
  const frozen = path.join(root, 'resources', 'backend', 'studio-backend.exe');
  await fs.writeFile(frozen, '# fixture');
  const packaged = createRuntimeLocator({ appRoot: root, isPackaged: true, resourcesPath: path.join(root, 'resources'), ffmpegPath: ffmpeg, ffprobePath: ffprobe, env: { PATH: '' } });
  for (const kind of ['narration', 'stage-media']) {
    const spec = packaged.backend(kind, ['--probe', 'controlled-input']);
    assert.equal(spec.command, frozen);
    assert.equal(spec.args[0], kind);
  }
});
