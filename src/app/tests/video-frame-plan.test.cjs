const test = require('node:test'), assert = require('node:assert/strict');
const { videoFramePlan } = require('../src/stages/video-frame-plan.mjs');
function fixture(mode = 'fade', fps = 30) {
  return { stages: [{ id: 'left', source: { token: 'a', url: 'media:a', inSeconds: 10, outSeconds: 12 } },
    { id: 'right', source: { token: 'b', url: 'media:b', inSeconds: 20, outSeconds: 22 } }],
    timeline: { fps, totalSamples: 192000, totalFrames: fps * 4, stages: [
      { id: 'left', startSample: 0, endSample: 96000, sampleCount: 96000, startFrame: 0, endFrame: fps * 2, speed: 1 },
      { id: 'right', startSample: 96000, endSample: 192000, sampleCount: 96000, startFrame: fps * 2, endFrame: fps * 4, speed: 1 }],
    transitions: [{ leftStageId: 'left', rightStageId: 'right', effectiveMode: mode, effectiveFrames: fps,
      preFrames: Math.floor(fps / 2), postFrames: fps - Math.floor(fps / 2), boundaryFrame: fps * 2,
      startFrame: fps * 2 - Math.floor(fps / 2), endFrame: fps * 3 - Math.floor(fps / 2) }] } };
}
test('authority timeline uses integer frames, left tail/right head frozen around centered boundary', () => {
  for (const fps of [30, 60]) {
    const m = fixture('fade', fps), before = videoFramePlan(m, 72000), at = videoFramePlan(m, 96000), after = videoFramePlan(m, 110400);
    assert.equal(before.layers.length, 2); assert.equal(before.layers[1].seconds, 20); assert.equal(before.layers[1].frozen, true);
    assert.equal(before.layers[0].frozen, false); assert.equal(at.currentStage, 'right'); assert.equal(at.localSample, 0);
    assert.equal(at.progress, .5); assert.equal(after.layers[0].frozen, true); assert.ok(after.layers[0].seconds < 12);
    assert.equal(after.layers[1].frozen, false); assert.ok(after.layers[1].seconds > 20);
    const end = videoFramePlan(m, 192000); assert.equal(end.layers.length, 1); assert.equal(end.currentStage, 'right'); assert.equal(end.localSample, 96000); assert.ok(end.layers[0].seconds < 22);
  }
});
test('six modes have stable direction/endpoints and opaque base, short transitions respect effective none', () => {
  for (const mode of ['none', 'fade', 'slideleft', 'slideup', 'zoomin', 'wipeleft']) {
    const m = fixture(mode), p = videoFramePlan(m, 96000);
    if (mode === 'none') { assert.equal(p.mode, 'none'); assert.equal(p.layers.length, 1); continue; }
    assert.equal(p.mode, mode); assert.equal(p.layers.length, 2); assert.equal(p.layers[0].opacity, 1);
    if (mode === 'fade') assert.equal(p.layers[1].opacity, .5);
    if (mode === 'slideleft') { assert.equal(p.layers[0].transform, 'translateX(-50%)'); assert.equal(p.layers[1].transform, 'translateX(50%)'); }
    if (mode === 'slideup') assert.equal(p.layers[1].transform, 'translateY(50%)');
    if (mode === 'zoomin') assert.equal(p.layers[0].transform, 'scale(2.5)');
    if (mode === 'wipeleft') assert.equal(p.layers[1].clipPath, 'inset(0 0 0 50%)');
    m.timeline.transitions[0].effectiveFrames = 0; assert.equal(videoFramePlan(m, 96000).layers.length, 1);
  }
});
test('audio stage remains sample exact across non-frame-aligned boundary; empty and extreme speeds are safe', () => {
  const m = fixture(); m.timeline.stages[0].endSample++; m.timeline.stages[1].startSample++;
  const p = videoFramePlan(m, 96000); assert.equal(p.currentStage, 'left'); assert.equal(p.frame, 60);
  m.timeline.stages[1].speed = 16; const fast = videoFramePlan(m, 150000);
  assert.ok(fast.layers[0].seconds < 22); assert.equal(fast.layers[0].sourceToken, 'b');
  assert.deepEqual(videoFramePlan({ timeline: null }, 120).layers, []);
});
