'use strict';
// Controlled A3 export-only wall-clock benchmark. Mirrors the export scenario
// setup of a1-performance-baseline.cjs without the unrelated preview scenarios.
// Examples:
//   node tests/a3-fast-export-benchmark.cjs --durations=15,30,60 --label=after-default
//   node tests/a3-fast-export-benchmark.cjs --durations=15,30,60 --label=after-cpu --chain=h264_nvenc,h264_amf,libx264
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const { runBackend } = require('../desktop/core/backend-runner.cjs');
const { createNarrationService, wavSamples } = require('../desktop/core/narration-service.cjs');
const { createStageSession } = require('../desktop/stage-session.cjs');
const { createTaskService } = require('../desktop/core/task-service.cjs');
const { createTaskRepository } = require('../desktop/core/task-repository.cjs');
const { createWorkspaceSettings } = require('../desktop/core/workspace-settings.cjs');
const { hashFile } = require('../desktop/core/asset-integrity.cjs');
const timings = require('../desktop/core/performance-timing.cjs');

function options(argv) {
  const result = { durations: [15], label: 'a3', chain: 'default', baseRoot: null };
  for (const arg of argv) {
    if (arg.startsWith('--durations=')) result.durations = arg.slice(12).split(',').map(Number);
    else if (arg.startsWith('--label=')) result.label = arg.slice(8);
    else if (arg.startsWith('--chain=')) result.chain = arg.slice(8);
    else if (arg.startsWith('--root=')) result.baseRoot = path.resolve(arg.slice(7));
    else throw Error('Unknown argument: ' + arg);
  }
  if (!result.durations.length || result.durations.some(n => ![15, 30, 60].includes(n))) throw Error('Use --durations=15[,30,60]');
  if (!/^[A-Za-z0-9._-]+$/.test(result.label)) throw Error('Use a simple --label');
  return result;
}

async function readLog(file) {
  try { return (await fs.readFile(file, 'utf8')).trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

async function runOne(baseRoot, config, nominalSeconds) {
  const root = path.join(baseRoot, `fixture-${nominalSeconds}`);
  const userDataDir = path.join(root, 'profile');
  await fs.mkdir(root, { recursive: true });
  const logFile = timings.timingLogFile(userDataDir);
  const runtimeBase = createRuntimeLocator({ appRoot: path.resolve(__dirname, '..') });
  const voice = path.join(root, 'diagnostic-voice.mp3');
  const sourceFile = path.join(root, 'diagnostic-video.mp4');
  const music = path.join(root, 'diagnostic-bed.wav');
  const runtime = {
    ...runtimeBase,
    backend(kind, args) {
      const spec = runtimeBase.backend(kind, args);
      if (kind !== 'narration') return spec;
      return { ...spec, args: [path.join(__dirname, 'fixtures', 'stage_narration_backend.py'), '--fixture', voice, '--root', root, ...args] };
    },
  };
  const runner = (spec, opts = {}) => runBackend(spec, { ...opts, timeoutMs: opts.timeoutMs || 600000 });
  const evidence = {
    version: 1, label: config.label, nominalSeconds, root, userDataDir,
    encoderChain: config.chain, environment: { node: process.version, platform: process.platform, arch: process.arch, ffmpegEnv: process.env.STUDIO_VIDEO_ENCODERS || null },
    started: new Date().toISOString(), passed: false,
  };
  const runTool = args => runner({ command: runtime.tool('ffmpeg'), args: ['-nostdin', '-v', 'error', ...args] });
  let narration, session;
  try {
    const exportDirectory = path.join(root, 'exports');
    const settings = createWorkspaceSettings({ userDataDir, defaultArchiveRoot: path.join(root, 'archive') });
    await fs.mkdir(exportDirectory, { recursive: true });
    await settings.save({ exportDirectory });
    await runTool(['-f', 'lavfi', '-i', `testsrc2=s=320x480:r=30:d=${nominalSeconds}`, '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', sourceFile]);
    await runTool(['-f', 'lavfi', '-i', `sine=frequency=220:sample_rate=48000:duration=${nominalSeconds}`, '-c:a', 'pcm_s16le', music]);
    await runTool(['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${nominalSeconds / 4}`, '-c:a', 'libmp3lame', voice]);
    const owner = 42, getEpoch = () => 0;
    narration = createNarrationService({ userDataDir, runtime, runner });
    session = createStageSession({ userDataDir, runtime, runner, narration, getEpoch, mediaUrl: file => file, send: () => {} });
    const source = await session.authorize(sourceFile, owner);
    const texts = ['第一段诊断配音，观察起始画面。', '第二段诊断配音，观察连续转场。', '第三段诊断配音，观察字幕位置。', '第四段诊断配音，观察结束时钟。'];
    const stages = texts.map((text, index) => ({
      id: randomUUID(), label: '阶段' + (index + 1), text,
      source: { token: source.token, inSeconds: index * nominalSeconds / 4, outSeconds: (index + 1) * nominalSeconds / 4 },
      transition: { mode: ['fade', 'slideleft', 'zoomin', 'none'][index], durationSeconds: .5 },
    }));
    const project = { version: 2, showTags: true, tagPosition: 'left', stages };
    const production = { voice: 'zh-CN-XiaoxiaoNeural', rate: 1, tts: { provider: 'edge' }, voiceVolume: 1, music: true, volume: .15, musicSpeed: 1, musicFadeOut: 1.5, videoAspect: '9:16', outputResolution: '1080p', outputFps: 30, subtitle: true, subtitleMask: false, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', coverTitle: '成映耗时诊断', platforms: [], exportScript: true, coverSource: { version: 2, kind: 'original', stage_id: stages[0].id, source_id: source.token, original_seconds: .2, final_seconds: 0, image_ref: null, snapshot: {} } };
    const request = { draftEpoch: 0, previewRevision: 1, project, ...production };
    session.sync(request, owner);
    await narration.prepare({ ...production, text: stages[0].text });
    for (const [index, stage] of stages.entries()) {
      await session.prepare({ ...request, text: stage.text, stageId: stage.id, speechRevision: 1, requestId: randomUUID() }, owner);
    }
    const repository = createTaskRepository({ settings, userDataDir });
    const service = createTaskService({ userDataDir, settings, repository, runtime, runner, narration });
    const sources = session.resolveSources(project, owner);
    const narrations = await session.resolveNarrations(project, production, owner);
    await timings.flushTimings();
    const before = (await readLog(logFile)).length;
    const started = performance.now();
    const result = await timings.withTiming(userDataDir, 'a3.export', {}, () => service.runTask({ project, sources, narration: narrations, settings: production, sourceMusic: music, assets: {} }));
    const wallMs = performance.now() - started;
    await timings.flushTimings();
    const events = (await readLog(logFile)).slice(before);
    assert.equal(result.report.stages.length, 4);
    assert.equal(result.report.transitions.length, 3);
    assert.equal(result.report.width, 1080);
    assert.equal(result.report.height, 1920);
    assert.equal(result.report.fps, 30);
    assert.ok(result.report.transitions.every(row => row.effectiveMode !== 'none' && row.effectiveFrames > 0));
    const probeInfo = JSON.parse(await runner({ command: runtime.tool('ffprobe'), args: ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,width,height,nb_read_frames,r_frame_rate,pix_fmt:format=duration', '-of', 'json', result.videoPath] }));
    const video = probeInfo.streams.find(row => row.codec_type === 'video');
    assert.ok(video, 'final video stream missing after export');
    assert.equal(Number(video.nb_read_frames), result.report.video_frame_count);
    assert.equal(video.width, 1080);
    assert.equal(video.height, 1920);
    assert.equal(video.pix_fmt, 'yuv420p');
    assert.equal(await wavSamples(path.join(result.folder, '成片', 'mix.wav')), result.report.total_samples);
    const bytes = (await fs.stat(result.videoPath)).size;
    assert.ok(bytes > 0);
    const ended = events.filter(event => event.event === 'end');
    const encodeEvents = ended.filter(event => event.operation === 'ffmpeg.encode');
    const probeEvents = ended.filter(event => event.operation === 'ffprobe.scan');
    const summarize = list => list.reduce((out, event) => {
      const details = event.details || {};
      const key = [details.encoder || '', details.encodeKind || '', details.countFrames === undefined ? '' : String(details.countFrames), event.status].join('|');
      const row = out[key] ??= { count: 0, totalMs: 0 };
      row.count++;
      row.totalMs += event.durationMs || 0;
      return out;
    }, {});
    Object.assign(evidence, {
      passed: true, finished: new Date().toISOString(), wallMs,
      folder: result.folder, videoPath: result.videoPath, videoBytes: bytes,
      videoSha256: await hashFile(result.videoPath),
      totalSamples: result.report.total_samples, totalFrames: result.report.video_frame_count,
      videoSeconds: result.report.video_end_seconds, audioSeconds: result.report.audio_presented_end_seconds,
      report: result.report,
      timing: {
        ffmpegEncodeCalls: encodeEvents.length,
        ffmpegEncodeOk: encodeEvents.filter(event => event.status === 'ok').length,
        ffprobeCalls: probeEvents.length,
        ffprobeCountFrames: probeEvents.filter(event => event.details?.countFrames).length,
        encodeSummary: summarize(encodeEvents),
        probeSummary: summarize(probeEvents),
        operations: ended.reduce((out, event) => { const row = out[event.operation] ??= { count: 0, totalMs: 0 }; row.count++; row.totalMs += event.durationMs || 0; return out; }, {}),
        events: ended.map(event => ({ operation: event.operation, status: event.status, durationMs: event.durationMs, details: event.details })),
      },
    });
  } catch (error) {
    evidence.finished = new Date().toISOString();
    evidence.error = { message: error.message, code: error.code, stack: error.stack };
  } finally {
    for (const close of [() => narration?.close(), () => session?.retire()]) {
      try { await close(); } catch (error) { evidence.closeError = error.message; }
    }
    await fs.writeFile(path.join(root, 'benchmark.json'), JSON.stringify(evidence, null, 2), 'utf8');
  }
  return evidence;
}

async function main(argv = process.argv.slice(2)) {
  const config = options(argv);
  if (config.chain === 'default') delete process.env.STUDIO_VIDEO_ENCODERS;
  else process.env.STUDIO_VIDEO_ENCODERS = config.chain;
  const baseRoot = config.baseRoot || path.resolve(__dirname, '.cache', 'a3-benchmark', `${config.label}-${randomUUID().slice(0, 8)}`);
  await fs.mkdir(baseRoot, { recursive: true });
  const summary = { version: 1, label: config.label, chain: config.chain, baseRoot, started: new Date().toISOString(), runs: [] };
  console.log(JSON.stringify({ event: 'a3-benchmark-start', baseRoot, config }));
  for (const duration of config.durations) {
    const result = await runOne(baseRoot, config, duration);
    summary.runs.push({ root: result.root, passed: result.passed, wallMs: result.wallMs, videoBytes: result.videoBytes, videoPath: result.videoPath, error: result.error, timing: result.timing });
    console.log(JSON.stringify({ event: 'a3-benchmark-run', duration, passed: result.passed, wallMs: result.wallMs, videoBytes: result.videoBytes, videoPath: result.videoPath, error: result.error?.message }));
    await fs.writeFile(path.join(baseRoot, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  }
  summary.passed = summary.runs.every(run => run.passed);
  summary.finished = new Date().toISOString();
  await fs.writeFile(path.join(baseRoot, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log(JSON.stringify({ event: 'a3-benchmark-complete', baseRoot, passed: summary.passed }));
  if (!summary.passed) process.exitCode = 1;
  return summary;
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { main, options };
