const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
let model = {}, timeline = {};
try { model = require('../desktop/core/project-model.cjs'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
try { timeline = require('../desktop/core/timeline-plan.cjs'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
const make = (seconds = 1, text = '第一句。第二句。') => ({ id: randomUUID(), label: '标签', text, source: { token: randomUUID(), inSeconds: 0, outSeconds: seconds } });
const project = stages => ({ version: 1, showTags: true, tagPosition: 'left', stages });

test('工程校验保留稳定ID和文字，拒绝未知版本、重复ID、空源及越界', () => {
  assert.equal(typeof model.normalizeProject, 'function');
  const a = make(), input = project([a]);
  assert.deepEqual(model.normalizeProject(input), input);
  assert.throws(() => model.normalizeProject({ ...input, version: 99 }), { code: 'PROJECT_FUTURE' });
  assert.throws(() => model.normalizeProject(project([a, a])), /阶段编号/);
  assert.throws(() => model.normalizeProject(project([{ ...a, source: null }])), error => error.stageId === a.id);
  assert.equal(model.normalizeProject(project([{ ...a, source: null }]), { allowIncomplete: true }).stages[0].source, null);
  assert.throws(() => model.normalizeProject(input, { sources: { [a.source.token]: { duration: .5 } } }), /区间/);
});

test('内容键使用真实生效语速与规范原文，排除非语音字段', () => {
  const input = { text: ' \r\n你好😀。\r\n ', voice: 'zh-CN-XiaoxiaoNeural', rate: 1, tts: { provider: 'edge' } };
  assert.equal(typeof model.canonicalNarrationRequest, 'function');
  const request = model.canonicalNarrationRequest(input);
  assert.deepEqual(Object.keys(request), ['version','provider','providerVersion','text','voice','ratePercent','sampleRate','channels','sampleFormat','eventVersion']);
  assert.equal(request.text, '你好😀。');
  assert.equal(model.narrationKey(input), model.narrationKey({ ...input, label: '改标签', stageId: randomUUID() }));
  assert.equal(model.canonicalNarrationRequest({ ...input, rate: 1.125 }).ratePercent, 12);
  assert.equal(model.canonicalNarrationRequest({ ...input, rate: 1.375 }).ratePercent, 38);
  const third = model.canonicalNarrationRequest({ ...input, voice:'alex', tts:{provider:'connection',connectionId:randomUUID()} });
  assert.equal(third.provider, 'siliconflow');
  assert.equal(third.voice, 'FunAudioLLM/CosyVoice2-0.5B:alex');
});

test('累计样本量化、真实倍率四边界与缺段拒绝', () => {
  assert.equal(typeof timeline.buildTimeline, 'function');
  const stages = [.49, .5, 2.5, 2.51].map(n => make(n));
  const narrations = Object.fromEntries(stages.map(s => [s.id, { key: 'a'.repeat(64), sampleRate: 48000, sampleCount: 48000, cues: [{ text: s.text, startSample: 0, endSample: 48000 }] }]));
  const result = timeline.buildTimeline({ project: project(stages), narrations });
  assert.deepEqual(result.stages.map(s => s.speed), [.49, .5, 2.5, 2.51]);
  assert.deepEqual(result.warnings.map(w => w.stageId), [stages[0].id, stages[3].id]);
  assert.equal(result.totalSamples, 192000); assert.equal(result.totalFrames, 120);
  assert.equal(result.cues[3].startSample, 144000);
  const odd = stages.slice(0, 3), n = Object.fromEntries(odd.map(s => [s.id, { ...narrations[s.id], sampleCount: 48001, cues: [] }]));
  const plan = timeline.buildTimeline({ project: project(odd), narrations: n });
  assert.deepEqual(plan.stages.map(s => s.endFrame), [30, 60, 91]);
  assert.throws(() => timeline.buildTimeline({ project: project(stages), narrations: {} }), error => error.stageId === stages[0].id);
  assert.throws(() => timeline.buildTimeline({ project: project(stages.slice(0,2)), narrations: { ...narrations, [stages[0].id]: { ...narrations[stages[0].id], sampleCount: 1, cues: [] } } }), /零帧/);
});

test('只按真实UTF16句界拆分，保留左ID并映射原片区间', () => {
  assert.equal(typeof model.splitStage, 'function');
  const a = make(10, '你好😀。下一句。'), right = randomUUID();
  const result = model.splitStage(project([a]), { stageId: a.id, playbackSample: 25000, artifact: { sampleRate: 48000, sampleCount: 48000, splitPoints: [{ charIndex: 5, sample: 24000 }] }, newId: right });
  assert.equal(result.stages[0].id, a.id); assert.equal(result.stages[1].id, right);
  assert.deepEqual(result.stages.map(s => s.text), ['你好😀。','下一句。']);
  assert.deepEqual(result.stages.map(s => [s.source.inSeconds,s.source.outSeconds]), [[0,5],[5,10]]);
  assert.equal(model.splitStage(project([a,{...make(),source:null,text:''}]),{stageId:a.id,playbackSample:24000,artifact:{sampleRate:48000,sampleCount:48000,splitPoints:[{charIndex:5,sample:24000}]}}).stages.length,3);
  assert.throws(() => model.splitStage(project([a]), { stageId: a.id, playbackSample: 0, artifact: { sampleCount: 1, splitPoints: [] } }), /句界/);
});
