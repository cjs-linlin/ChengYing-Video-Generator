const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRuntimeLocator } = require('../../desktop/core/runtime-locator.cjs');
const appRoot = path.resolve(__dirname, '../..');

async function makeMediaFixture(root) {
  const runtime = createRuntimeLocator({ appRoot });
  await fs.mkdir(root, { recursive: true });
  const source = path.join(root, '示例视频.mp4'), music = path.join(root, '音乐.wav'), voice = path.join(root, 'voice.mp3');
  const run = args => execFileSync(runtime.tool('ffmpeg'), ['-nostdin', '-v', 'error', ...args], { windowsHide: true });
  run(['-f', 'lavfi', '-i', 'testsrc2=s=320x480:r=12:d=1.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source]);
  run(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=0.6', '-c:a', 'pcm_s16le', music]);
  run(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.3', '-c:a', 'libmp3lame', voice]);
  return { source, music, voice, runtime };
}

function offlineRuntime(options, audio, control = {}) {
  const runtime = createRuntimeLocator(options);
  return { ...runtime, backend(kind, args) {
    const spec = runtime.backend(kind, args);
    if (kind !== 'media') return spec;
    return { ...spec, args: [path.join(appRoot, 'tests', 'fixtures', 'offline_backend.py'), audio, ...args], env: { ...spec.env, STUDIO_FIXTURE_DELAY: String(control.delaySeconds || 0) } };
  } };
}
module.exports = { makeMediaFixture, offlineRuntime, appRoot };
