'use strict';
// Compare A3 outputs with the pre-change CPU baseline: bytes, frame count and
// libvmaf mean on the decoded color stream. Evidence stays under .cache.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const { runBackend } = require('../desktop/core/backend-runner.cjs');

function options(argv) {
  const result = {};
  for (const arg of argv) {
    if (arg.startsWith('--before=')) result.before = path.resolve(arg.slice(9));
    else if (arg.startsWith('--after=')) result.after = path.resolve(arg.slice(8));
    else if (arg.startsWith('--label=')) result.label = arg.slice(8);
    else if (arg.startsWith('--output=')) result.output = path.resolve(arg.slice(9));
    else throw Error('Unknown argument: ' + arg);
  }
  if (!result.before || !result.after) throw Error('Use --before=<mp4> --after=<mp4> [--label=...] [--output=...]');
  return result;
}

async function main(argv = process.argv.slice(2)) {
  const config = options(argv);
  const runtime = createRuntimeLocator({ appRoot: path.resolve(__dirname, '..') });
  const runner = spec => runBackend(spec, { timeoutMs: 900000 });
  const work = path.resolve(__dirname, '.cache', 'a3-quality', `${config.label || 'compare'}-${randomUUID().slice(0, 8)}`);
  await fs.mkdir(work, { recursive: true });
  const inspect = async file => {
    const info = JSON.parse(await runner({ command: runtime.tool('ffprobe'), args: ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file] }));
    const video = info.streams.find(row => row.codec_type === 'video');
    let frames = video.nb_frames ? Number(video.nb_frames) : null;
    if (!Number.isSafeInteger(frames)) {
      const counted = JSON.parse(await runner({ command: runtime.tool('ffprobe'), args: ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,nb_read_frames', '-of', 'json', file] }));
      frames = Number(counted.streams.find(row => row.codec_type === 'video').nb_read_frames);
    }
    return { file, bytes: (await fs.stat(file)).size, width: video.width, height: video.height,
      fps: video.r_frame_rate, pix_fmt: video.pix_fmt, frames, duration: Number(info.format.duration) };
  };
  const before = await inspect(config.before);
  const after = await inspect(config.after);
  if (before.frames !== after.frames || before.width !== after.width || before.height !== after.height || before.fps !== after.fps) {
    throw Error(`Controlled outputs differ in frames/spec: before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
  }
  const logName = 'vmaf.json';
  await runner({ command: runtime.tool('ffmpeg'), cwd: work, args: ['-nostdin', '-hide_banner', '-nostats', '-v', 'error',
    '-i', config.after, '-i', config.before,
    '-lavfi', `[0:v][1:v]libvmaf=log_fmt=json:log_path=${logName}:n_threads=4`, '-f', 'null', '-'] }, { timeoutMs: 900000 });
  const log = JSON.parse(await fs.readFile(path.join(work, logName), 'utf8'));
  const vmaf = log.pooled_metrics?.vmaf;
  if (!vmaf || typeof vmaf.mean !== 'number') throw Error('libvmaf output did not contain pooled vmaf mean');
  const sizeDeltaPct = (after.bytes / before.bytes - 1) * 100;
  const result = {
    version: 1, label: config.label || null, work, before, after,
    sizeBytes: { before: before.bytes, after: after.bytes, deltaPct: sizeDeltaPct },
    vmaf: { mean: vmaf.mean, min: vmaf.min, max: vmaf.max, harmonic_mean: vmaf.harmonic_mean },
    thresholds: { sizeMaxPct: 15, vmafMeanMin: 95 },
    passed: after.pix_fmt === 'yuv420p' && after.bytes <= before.bytes * 1.15 && vmaf.mean >= 95,
    finished: new Date().toISOString(),
  };
  const output = config.output || path.join(work, 'compare.json');
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, JSON.stringify(result, null, 2), 'utf8');
  console.log(JSON.stringify({ output, passed: result.passed, sizeDeltaPct, vmafMean: vmaf.mean, pixels: after.pix_fmt }));
  if (!result.passed) process.exitCode = 1;
  return result;
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { main, options };
