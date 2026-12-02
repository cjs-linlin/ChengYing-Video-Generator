'use strict';
// Explicit online integration check. It writes only its unique fixture root.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const { runBackend } = require('../desktop/core/backend-runner.cjs');
const { createNarrationService } = require('../desktop/core/narration-service.cjs');
const { buildTimeline } = require('../desktop/core/timeline-plan.cjs');

async function main() {
  if (!process.argv.includes('--real-edge')) throw new Error('Use --real-edge for this explicitly online check.');
  const runtime = createRuntimeLocator({ appRoot: path.resolve(__dirname, '..') });
  const root = path.join(__dirname, '.cache', 'stage5-real-media', randomUUID());
  await fs.mkdir(root, { recursive: true });
  const calls = [];
  const runner = async (spec, options) => {
    calls.push({ script: path.basename(spec.args[0]), at: new Date().toISOString() });
    return runBackend(spec, { ...options, timeoutMs: 120000 });
  };
  const narration = createNarrationService({ userDataDir: path.join(root, 'user'), runtime, runner });
  const texts = ['第一段，红色画面已经开始。这次使用真实配音，检查开头和尾词。',
    '第二段，我们观察绿色画面。修改这一段时，其余配音应该继续复用。',
    '第三段，蓝色画面来到最后。最后一个词和最后一条字幕，都要完整保留。'];
  const project = { version: 1, showTags: true, tagPosition: 'left', stages: [] };
  const sources = {}, artifacts = {};
  let result;
  try {
    for (let index = 0; index < 3; index++) {
      const token = randomUUID(), source = path.join(root, `source-${index}.mp4`), id = randomUUID();
      await runBackend({ command: runtime.tool('ffmpeg'), args: ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
        `color=c=${['red', 'green', 'blue'][index]}:s=320x240:r=${[12, 25, 29][index]}:d=7`,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source] }, { timeoutMs: 30000 });
      sources[token] = source;
      project.stages.push({ id, label: `真实阶段${index + 1}`, text: texts[index], source: { token, inSeconds: .2, outSeconds: 6.6 } });
      artifacts[id] = await narration.prepare({ text: texts[index], voice: 'zh-CN-XiaoxiaoNeural', rate: 1, tts: { provider: 'edge' } });
      console.log(`REAL_EDGE_READY ${index + 1} ${artifacts[id].sampleCount} samples`);
    }
    const timeline = buildTimeline({ project, narrations: artifacts });
    const plan = { ...timeline, showTags: project.showTags, tagPosition: project.tagPosition,
      settings: { videoAspect: '1:1', subtitle: true, subtitleFont: 'Microsoft YaHei', subtitleSize: 14,
        subtitleColor: 'white', subtitlePosition: 'bottom', subtitleMask: false, music: false },
      assets: { subtitleMaskPath: null, musicPath: null },
      stages: project.stages.map((stage, index) => ({ ...stage, ...timeline.stages[index],
        source: { path: sources[stage.source.token], inSeconds: stage.source.inSeconds, outSeconds: stage.source.outSeconds },
        narration: artifacts[stage.id] })) };
    const planFile = path.join(root, 'plan.json');
    await fs.writeFile(planFile, JSON.stringify(plan, null, 2));
    const report = JSON.parse(await runner(runtime.backend('stage-media', ['--plan', planFile, '--output', path.join(root, 'result')]), {}));
    assert.equal(report.video_frame_count, timeline.totalFrames);
    assert.ok(report.tail_error_seconds >= -1e-7 && report.tail_error_seconds < 1 / 30);
    assert.ok(report.audio_decoded_sample_count >= timeline.totalSamples);
    const before = calls.filter(call => call.script === 'narration_prepare.py').length;
    const repeated = await narration.prepare({ text: texts[0], voice: 'zh-CN-XiaoxiaoNeural', rate: 1, tts: { provider: 'edge' } });
    assert.equal(repeated.cacheHit, true);
    assert.equal(repeated.hashes.pcm, artifacts[project.stages[0].id].hashes.pcm);
    assert.equal(calls.filter(call => call.script === 'narration_prepare.py').length, before);
    assert.equal(before, 3);
    result = { root, realEdge: true, checks: ['three-real-edge-stages', 'same-prepared-pcm-in-render', 'render-without-tts',
      'node-cache-reuse', 'exact-frames', 'tail-less-than-one-frame', 'complete-audio'], calls, report };
    console.log(JSON.stringify({ root, totalSamples: report.total_samples, frames: report.video_frame_count, tail: report.tail_error_seconds }));
  } finally {
    await narration.close();
    await fs.writeFile(path.join(root, 'verification.json'), JSON.stringify(result || { root, calls, failed: true }, null, 2));
  }
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { main };
