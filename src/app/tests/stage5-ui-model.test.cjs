const test = require('node:test');
const assert = require('node:assert/strict');
const model = import('../src/stages/stage-model.mjs');
const draft = import('../src/stages/useStageDraft.mjs');
const stage = id => ({ id, label: '标签', text: '口播。', source: null });
const project = () => ({ version: 1, showTags: true, tagPosition: 'left', stages: [stage('a'), stage('b')] });

test('核心历史恢复稳定ID和选择，50步封顶，选择和重复提交不入历史', async () => {
  const { useStageDraft } = await draft;
  const state = useStageDraft(project());
  state.setSelectedStage('b');
  assert.equal(state.dirty.value, false);
  assert.equal(state.commit(project()), false);
  for (let i = 0; i < 60; i++) {
    const next = JSON.parse(JSON.stringify(state.project.value));
    next.stages[1].text = `口播${i}`;
    state.commit(next, 'b');
  }
  let undos = 0;
  while (state.undo()) undos++;
  assert.equal(undos, 50);
  assert.equal(state.selectedStageId.value, 'b');
  assert.deepEqual(state.project.value.stages.map(row => row.id), ['a', 'b']);
  assert.equal(state.project.value.stages[1].text, '口播9');
  assert.equal(state.redo(), true);
  const next = JSON.parse(JSON.stringify(state.project.value)); next.stages.pop();
  state.commit(next, 'a');
  assert.equal(state.canRedo.value, false);
  state.undo(); assert.equal(state.selectedStageId.value, 'b');
  state.reset(project());
  assert.equal(state.dirty.value, false); assert.equal(state.canUndo.value, false);
  state.reset(project(), { dirty: true }); assert.equal(state.dirty.value, true);
  state.markClean(); assert.equal(state.dirty.value, false);
});

test('视频粘贴只复制source，目标文案、标签和ID保留', async () => {
  const { pasteSource } = await model;
  const input = project();
  const source = { token: 'authorized', inSeconds: 1.25, outSeconds: 8, text: '不可带入' };
  const next = pasteSource(input, 'b', source);
  assert.deepEqual(next.stages[1], { ...stage('b'), source: { token: 'authorized', inSeconds: 1.25, outSeconds: 8 } });
  assert.equal(input.stages[1].source, null);
  source.inSeconds = 5; assert.equal(next.stages[1].source.inSeconds, 1.25);
});

test('倍率只来自真实样本和源区间，严格边界不夹值，缺样本未知', async () => {
  const { stageMetrics, projectMetrics } = await model;
  const narration = { status: 'ready', sampleRate: 48000, sampleCount: 48000 };
  for (const [speed, abnormal] of [[.49, true], [.5, false], [2.5, false], [2.51, true]]) {
    const metric = stageMetrics({ source: { inSeconds: 0, outSeconds: speed } }, narration);
    assert.equal(metric.speed, speed); assert.equal(metric.abnormal, abnormal);
  }
  assert.equal(stageMetrics(stage('a'), { status: 'preparing' }).seconds, null);
  const metrics = projectMetrics(project(), { a: { ...narration, sampleCount: 48001 }, b: narration });
  assert.equal(metrics.rows[1].startSeconds, 48001 / 48000);
  assert.equal(metrics.totalSeconds, 96001 / 48000);
  assert.equal(projectMetrics(project(), { b: narration }).rows[1].startSeconds, null);
});

test('无效项目及超100段/30000字拒绝写入历史', async () => {
  const { useStageDraft } = await draft;
  const state = useStageDraft(project());
  const next = project(); next.stages[0].text = '字'.repeat(30001);
  assert.throws(() => state.commit(next), /30000/);
  next.stages = Array.from({ length: 101 }, (_, i) => stage(String(i)));
  assert.throws(() => state.commit(next), /1–100/);
  assert.equal(state.canUndo.value, false);
});
