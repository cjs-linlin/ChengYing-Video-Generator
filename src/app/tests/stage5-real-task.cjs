'use strict';
// Explicit online business integration check; existing real speech is adopted.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const { runBackend } = require('../desktop/core/backend-runner.cjs');
const { createWorkspaceSettings } = require('../desktop/core/workspace-settings.cjs');
const { createTaskRepository } = require('../desktop/core/task-repository.cjs');
const { createNarrationService, validateArtifact } = require('../desktop/core/narration-service.cjs');
const { createTaskService } = require('../desktop/core/task-service.cjs');
const { hashFile } = require('../desktop/core/asset-integrity.cjs');

async function main() {
  if (!process.argv.includes('--real-edge')) throw new Error('Explicit --real-edge is required; only B will be synthesized.');
  const root = path.resolve(__dirname, '.cache', 'stage5-real-task', randomUUID());
  const priorRoot = path.resolve(__dirname, '.cache', 'stage5-real-media', 'ddd38155-f0b8-42e7-8d30-fbf874ab3aff');
  const oldPlan = JSON.parse(await fs.readFile(path.join(priorRoot, 'result-final', 'render-plan.json'), 'utf8'));
  await fs.mkdir(root, { recursive: true });
  const archiveRoot = path.join(root, 'archive'), userDataDir = path.join(root, 'user');
  const runtime = createRuntimeLocator({ appRoot: path.resolve(__dirname, '..') });
  const calls = [], progress = [], verification = { root, previousRealSpeechRoot: priorRoot, realEdge: true, checks: [], rounds: [] };
  let successfulTts = 0;
  const runner = async (spec, options = {}) => {
    const script = path.basename(spec.args?.[0] || spec.command);
    const call = { script, at: new Date().toISOString(), action: spec.args.includes('--probe') ? 'probe' : 'run' };
    calls.push(call);
    try {
      const result = await runBackend(spec, { ...options, timeoutMs: options.timeoutMs || 120000 });
      call.ok = true;
      if (script === 'narration_prepare.py') successfulTts++;
      return result;
    } catch (error) {
      call.ok = false;
      call.error = error.message;
      throw error;
    }
  };
  const settings = createWorkspaceSettings({ userDataDir, defaultArchiveRoot: archiveRoot });
  const repository = createTaskRepository({ settings, userDataDir });
  const narration = createNarrationService({ userDataDir, runtime, runner });
  const service = createTaskService({ settings, repository, userDataDir, runtime, runner, narration });
  const sources = {}, adopted = {}, externalBefore = {};
  const project = { version: 1, showTags: true, tagPosition: 'left', stages: [] };
  try {
    for (const stage of oldPlan.stages) {
      const token = randomUUID(), file = stage.source.path;
      const metadata = JSON.parse(await runner(runtime.backend('stage-media', ['--probe', file])));
      sources[token] = { token, file, name: path.basename(file), duration: metadata.duration, width: metadata.width, height: metadata.height };
      externalBefore[file] = await hashFile(file);
      adopted[stage.id] = await validateArtifact(stage.narration);
      project.stages.push({ id: stage.id, label: stage.label, text: stage.text,
        source: { token, inSeconds: stage.source.inSeconds, outSeconds: stage.source.outSeconds } });
    }
    const firstStage = project.stages[0];
    const configuration = {
      voice: 'zh-CN-XiaoxiaoNeural', rate: 1, tts: { provider: 'edge' },
      videoAspect: '1:1', subtitle: true, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white',
      subtitlePosition: 'bottom', subtitleMask: false, subtitleMaskStyle: null,
      music: false, volume: .1, musicSpeed: 1,
      platforms: ['xiaohongshu', 'douyin', 'shipinhao'], coverTitle: '三段真实配音集成', coverStyle: {}, exportScript: true,
      coverSource: { version: 2, kind: 'original', stage_id: firstStage.id, source_id: firstStage.source.token,
        original_seconds: firstStage.source.inSeconds + .5, final_seconds: 0, image_ref: null, snapshot: {} },
    };
    async function inspectRound(result, expectedArtifacts, label) {
      assert.equal(result.coverCancelled, false);
      assert.deepEqual(result.coverWarnings, []);
      assert.equal(Object.keys(result.coverResults).length, 3);
      const entry = await repository.locate(result.id);
      assert.equal(entry.kind, 'current');
      assert.equal(entry.data.schemaVersion, 2);
      assert.equal(entry.data.status, 'completed');
      assert.equal(entry.data.project.stages.length, 3);
      assert.equal(entry.data.sources.length, 3);
      assert.equal(entry.data.narration.length, 3);
      const artifacts = {};
      let sampleEnd = 0;
      for (const stage of entry.data.project.stages) {
        const row = entry.data.narration.find(item => item.stageId === stage.id);
        const owned = { key: row.key };
        for (const role of ['raw', 'pcm', 'events', 'manifest']) owned[role + 'Path'] = await repository.safeFile(entry, row[role + 'Relative']);
        artifacts[stage.id] = await validateArtifact(owned);
        assert.equal(artifacts[stage.id].key, expectedArtifacts[stage.id].key);
        assert.equal(artifacts[stage.id].hashes.pcm, expectedArtifacts[stage.id].hashes.pcm);
        const reportStage = result.report.stages.find(item => item.id === stage.id);
        assert.equal(reportStage.start_sample, sampleEnd);
        sampleEnd += artifacts[stage.id].sampleCount;
        assert.equal(reportStage.end_sample, sampleEnd);
        assert.ok(Math.abs(reportStage.speed - (stage.source.outSeconds - stage.source.inSeconds) / (artifacts[stage.id].sampleCount / 48000)) < 1e-10);
      }
      assert.equal(result.report.total_samples, sampleEnd);
      assert.equal(result.report.video_frame_count, result.report.total_frames);
      assert.ok(result.report.tail_error_seconds >= -1e-7 && result.report.tail_error_seconds < 1 / 30);
      assert.ok((await fs.stat(await repository.safeFile(entry, '成片/final.mp4'))).size > 0);
      for (const platform of ['小红书', '抖音', '视频号']) {
        assert.ok((await fs.stat(await repository.safeFile(entry, `平台素材/${platform}/封面.jpg`))).size > 0);
        const row = JSON.parse(await fs.readFile(await repository.safeFile(entry, `平台素材/${platform}/编辑数据.json`), 'utf8'));
        assert.equal(row.cover_source.version, 2);
        assert.equal(row.cover_source.stage_id, firstStage.id);
        assert.equal(row.cover_source.source_id, firstStage.source.token);
      }
      const listed = await repository.list();
      assert.ok(listed.items.some(item => item.id === result.id && item.kind === 'current'));
      const round = { label, id: result.id, folder: result.folder, schemaVersion: 2, report: result.report,
        covers: Object.keys(result.coverResults), pcm: Object.fromEntries(Object.entries(artifacts).map(([id, audio]) => [id, { key: audio.key, sha256: audio.hashes.pcm, samples: audio.sampleCount }])) };
      verification.rounds.push(round);
      return artifacts;
    }
    const first = await service.runTask({ name: '阶段五真实三段完整制作', project, sources, narration: adopted, settings: configuration, assets: {} },
      { onArchiveProgress: update => progress.push({ phase: update.phase, taskId: update.taskId }) });
    assert.equal(successfulTts, 0);
    assert.equal(calls.filter(call => call.script === 'narration_prepare.py').length, 0);
    const firstArchived = await inspectRound(first, adopted, 'original-three-real-stages');
    verification.checks.push('schema2-three-sources-twelve-audio-files', 'three-platform-covers', 'reopen-with-repository', 'first-round-zero-tts', 'archived-pcm-equals-audition');
    await fs.writeFile(path.join(root, 'verification.json'), JSON.stringify({ ...verification, calls, progress }, null, 2));

    const changed = structuredClone(project), stageB = changed.stages[1];
    stageB.text = '第二段现在已经修改，我们继续观察绿色画面。只有这一段重新生成配音，其余两段保持原样。';
    let replacement;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        replacement = await narration.prepare({ text: stageB.text, voice: configuration.voice, rate: configuration.rate, tts: configuration.tts });
        break;
      } catch (error) {
        verification.retry = { attempt: attempt + 1, error: error.message };
        if (attempt === 1) throw error;
      }
    }
    assert.equal(successfulTts, 1);
    const secondArtifacts = { ...firstArchived, [stageB.id]: replacement };
    const second = await service.runTask({ name: '阶段五仅修改中段真实制作', project: changed, sources, narration: secondArtifacts, settings: configuration, assets: {} },
      { onArchiveProgress: update => progress.push({ phase: update.phase, taskId: update.taskId }) });
    const secondArchived = await inspectRound(second, secondArtifacts, 'only-stage-b-changed');
    assert.equal(successfulTts, 1);
    for (const index of [0, 2]) {
      const id = project.stages[index].id;
      assert.equal(firstArchived[id].key, secondArchived[id].key);
      assert.equal(firstArchived[id].hashes.pcm, secondArchived[id].hashes.pcm);
    }
    assert.notEqual(firstArchived[stageB.id].key, secondArchived[stageB.id].key);
    verification.checks.push('only-b-one-successful-real-edge-call', 'a-c-archived-keys-and-hashes-unchanged', 'second-timeline-recomputed');
    for (const [file, hash] of Object.entries(externalBefore)) assert.equal(await hashFile(file), hash);
    verification.checks.push('external-source-hashes-unchanged');
    verification.externalSourceHashes = externalBefore;
    verification.successfulTts = successfulTts;
    verification.ttsAttempts = calls.filter(call => call.script === 'narration_prepare.py').length;
    verification.passed = true;
  } catch (error) {
    verification.passed = false;
    verification.error = error.stack;
    throw error;
  } finally {
    await narration.close();
    await fs.writeFile(path.join(root, 'verification.json'), JSON.stringify({ ...verification, calls, progress }, null, 2));
    console.log(JSON.stringify({ root, passed: verification.passed, successfulTts,
      rounds: verification.rounds.map(round => ({ id: round.id, folder: round.folder, frames: round.report.video_frame_count,
        samples: round.report.total_samples, tail: round.report.tail_error_seconds, covers: round.covers.length })), error: verification.error?.split('\n')[0] }));
  }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { main };
