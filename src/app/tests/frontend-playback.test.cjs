const test = require('node:test');
const assert = require('node:assert/strict');
const { createFrontendPlayback, previewSafetySample, closeFrontendAudioContext } = require('../src/stages/frontend-playback.mjs');
const RATE = 48000;
const flush = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };
function gate() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
class Param {
  constructor() { this.value = 1; this.events = []; }
  cancelScheduledValues(time) { this.events.push(['cancel', time]); }
  setValueAtTime(value, time) { this.value = value; this.events.push(['set', value, time]); }
  linearRampToValueAtTime(value, time) { this.events.push(['ramp', value, time]); }
}
class Node {
  constructor(context, kind) { this.context = context; this.kind = kind; this.gain = new Param(); this.connections = []; }
  connect(node) { this.connections.push(node); return node; }
  disconnect() { this.connections = []; }
}
class Context {
  constructor() { this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; this.sources = []; this.gains = []; this.closed = false; }
  createGain() { const node = new Node(this, 'gain'); this.gains.push(node); return node; }
  createWaveShaper() { return new Node(this, 'safety'); }
  createBuffer(channels, length, sampleRate) { assert.equal(channels, 1); assert.equal(sampleRate, RATE); const data = new Float32Array(length); return { length, duration: length / sampleRate, getChannelData: () => data }; }
  createBufferSource() {
    const node = new Node(this, 'source');
    node.start = (when, offset, duration) => { node.started = { when, offset, duration }; };
    node.stop = () => { node.stopped = true; };
    this.sources.push(node); return node;
  }
  async resume() {}
  async close() { this.closed = true; }
  advance(seconds) {
    this.currentTime += seconds;
    for (const node of this.sources) if (!node.stopped && node.started && node.started.when + node.started.duration <= this.currentTime) {
      node.stopped = true; node.onended?.();
    }
  }
}
function manifest({ seconds = 20, musicSamples = RATE * 3, stageSeconds } = {}) {
  const lengths = stageSeconds || [seconds], rows = [], stages = []; let cursor = 0;
  lengths.forEach((n, i) => {
    const sampleCount = Math.round(n * RATE), id = `stage-${i}`;
    rows.push({ id, sampleCount, startSample: cursor, endSample: cursor + sampleCount,
      startFrame: Math.round(cursor * 30 / RATE), endFrame: Math.round((cursor + sampleCount) * 30 / RATE), speed: 1 });
    stages.push({ id, key: `voice-${i}`, pcmAssetKey: `v-${i}`, sampleCount, cues: [],
      source: { token: `source-${i}`, url: `media:${i}`, inSeconds: 0, outSeconds: n } }); cursor += sampleCount;
  });
  return { version: 1, status: 'ready', draftEpoch: 1, previewRevision: 1, playbackToken: 'lease', sampleRate: RATE, mode: 'mix',
    timeline: { sampleRate: RATE, fps: 30, totalSamples: cursor, totalFrames: Math.ceil(cursor * 30 / RATE), stages: rows, transitions: [] },
    window: { startSample: 0, endSample: cursor }, stages,
    music: musicSamples ? { status: 'ready', key: 'music', pcmAssetKey: 'm', sampleCount: musicSamples, speedApplied: 16 } : null,
    effective: { voiceVolume: 1, volume: .15, musicFadeOut: 1.5 } };
}
function response(request, typed = false) {
  const pcm = new Uint8Array(request.sampleCount * 2 + 6), data = new DataView(pcm.buffer);
  for (let i = 0; i < request.sampleCount; i++) data.setInt16(i * 2 + 2, request.pcmAssetKey === 'm' ? 3276 : 16384, true);
  return { ...request, sampleRate: RATE, channels: 1, format: 's16le', pcm: typed ? pcm.subarray(2, 2 + request.sampleCount * 2) : pcm.buffer.slice(2, 2 + request.sampleCount * 2) };
}
function fixture(custom = {}) {
  const context = new Context(), requests = [], states = [], frames = [], ticks = new Map(); let tickSerial = 0;
  const playback = createFrontendPlayback({ context, onState: state => states.push(state), onFrame: frame => frames.push(frame),
    readPcm: async request => { requests.push(request); return custom.read ? custom.read(request) : response(request, true); },
    requestAnimationFrame: fn => { ticks.set(++tickSerial, fn); return tickSerial; }, cancelAnimationFrame: id => ticks.delete(id),
    ...custom.options });
  const pump = async seconds => { context.advance(seconds); const batch = [...ticks.values()]; ticks.clear(); batch.forEach(fn => fn()); await flush(); };
  return { playback, context, requests, states, frames, pump, ticks };
}

test('first play waits for only current two blocks; no playbackRate; shared 48k clock on 44.1k device', async t => {
  const later = gate(), f = fixture({ read: request => request.startSample ? later.promise.then(() => response(request)) : response(request) });
  t.after(() => { later.resolve(); f.playback.dispose(); }); f.playback.load(manifest());
  assert.equal(f.playback.getContext(), null); assert.equal(f.requests.length, 0);
  assert.equal(await f.playback.play(), true);
  assert.equal(f.playback.state.playing, true); assert.equal(f.context.sources.length, 2);
  assert.ok(f.requests.every(row => row.sampleCount <= 96000));
  assert.ok(f.context.sources.every(node => node.playbackRate === undefined));
  assert.equal(f.context.sources[0].started.when, f.context.sources[1].started.when);
  await f.pump(.52); assert.equal(f.playback.state.sample, RATE / 2);
  assert.equal(f.playback.getOutputNode().kind, 'safety');
});

test('global concurrent reads <=2; rolling six second budget; BGM wraps without crossing resource tail', async t => {
  let concurrent = 0, maximum = 0;
  const f = fixture({ read: async request => { concurrent++; maximum = Math.max(maximum, concurrent); await new Promise(r => setImmediate(r)); concurrent--; return response(request); } });
  t.after(() => f.playback.dispose()); f.playback.load(manifest({ seconds: 600, musicSamples: RATE * 2.5 }));
  await f.playback.play(); await flush();
  assert.equal(maximum, 2);
  assert.ok(f.requests.filter(row => row.pcmAssetKey === 'm').every(row => row.startSample + row.sampleCount <= RATE * 2.5));
  const latest = Math.max(...f.context.sources.map(node => node.started.when + node.started.duration));
  assert.ok(latest <= 6.021, latest);
  assert.ok(f.playback.getDiagnostics().totalBytes < 32 * 1024 * 1024);
  await f.pump(1); assert.ok(f.playback.state.sample > 0);
  assert.ok(f.requests.length < 20, f.requests.length);
});

test('gain 0/1/5 and tail fade update directly while playing and paused, with no PCM reads or clock reset', async t => {
  const f = fixture(); t.after(() => f.playback.dispose()); f.playback.load(manifest()); await f.playback.play(); await flush();
  await f.playback.seek(RATE * 18); await flush();
  const before = f.requests.length, sample = f.playback.state.sample;
  f.playback.updateMix({ voiceVolume: 5, volume: 5, musicFadeOut: 5 });
  assert.equal(f.requests.length, before); assert.equal(f.playback.state.sample, sample);
  assert.equal(f.context.gains[0].gain.value, 5); assert.equal(f.context.gains[1].gain.value, 2);
  assert.equal(f.context.gains[1].gain.events.at(-1)[0], 'ramp');
  f.playback.updateMix({ voiceVolume: 0, volume: 0, musicFadeOut: 0 });
  assert.equal(f.context.gains[0].gain.value, 0); assert.equal(f.context.gains[1].gain.value, 0);
  f.playback.pause(); f.playback.updateMix({ voiceVolume: 1, volume: 1, musicFadeOut: 0 });
  assert.equal(f.context.gains[0].gain.value, 1); assert.equal(f.context.gains[1].gain.value, 1);
  assert.equal(f.requests.length, before);
});

test('pause/seek cancels one-shot nodes and old PCM cannot restart after stop or dispose', async () => {
  const g = gate(), f = fixture({ read: request => g.promise.then(() => response(request)) });
  f.playback.load(manifest()); const playing = f.playback.play(); await flush(); f.playback.stop();
  g.resolve(); assert.equal(await playing, false); await flush();
  assert.equal(f.playback.state.playing, false); assert.equal(f.context.sources.length, 0);
  assert.equal(f.playback.getDiagnostics().cacheBytes, 0);
  f.playback.dispose(); assert.equal(await f.playback.play(), false); assert.equal(f.playback.state.status, 'disposed');
  const a = fixture(); a.playback.load(manifest()); await a.playback.play(); await flush(); await a.pump(.5);
  a.playback.pause(); assert.ok(a.context.sources.every(node => node.stopped));
  const paused = a.playback.state.sample; await a.pump(4); assert.equal(a.playback.state.sample, paused);
  await a.playback.seek(RATE * 4); assert.equal(a.playback.state.sample, RATE * 4); assert.equal(a.playback.state.playing, false);
  await a.playback.play(); assert.equal(a.playback.state.sample, RATE * 4); a.playback.dispose();
});

test('undersupply freezes at contiguous coverage then resumes from that exact sample', async t => {
  const g = gate(), f = fixture({ read: request => request.startSample >= RATE * 2 ? g.promise.then(() => response(request)) : response(request) });
  t.after(() => { g.resolve(); f.playback.dispose(); }); f.playback.load(manifest({ musicSamples: 0 })); await f.playback.play(); await flush();
  await f.pump(3); assert.equal(f.playback.state.sample, RATE * 2); assert.equal(f.playback.state.status, 'buffering');
  await f.pump(3); assert.equal(f.playback.state.sample, RATE * 2);
  g.resolve(); await flush(); assert.equal(f.playback.state.status, 'playing'); assert.equal(f.playback.state.sample, RATE * 2);
  const resumed = f.context.sources.filter(node => !node.stopped); assert.ok(resumed.length);
  assert.equal(resumed[0].started.offset, 0);
  await f.pump(.52); assert.equal(f.playback.state.sample, RATE * 2.5);
});

test('cross-stage scheduling uses one contiguous anchor; seek and EOF keep last sample and no old callbacks', async t => {
  const f = fixture(); t.after(() => f.playback.dispose()); f.playback.load(manifest({ stageSeconds: [1, 1.0001, 2], musicSamples: 0 }));
  await f.playback.play(); await flush();
  const sources = f.context.sources;
  assert.equal(sources[1].started.when, sources[0].started.when + sources[0].started.duration);
  assert.equal(sources[2].started.when, sources[1].started.when + sources[1].started.duration);
  await f.playback.seek(RATE * 2.5); await flush(); assert.equal(f.frames.at(-1).currentStage, 'stage-2');
  await f.pump(2); assert.equal(f.playback.state.status, 'ended');
  assert.equal(f.playback.state.sample, f.playback.state.window.endSample); assert.equal(f.playback.state.playing, false);
});

test('waiting manifest does not fake a timeline or read PCM; stale revision is ignored; invalid PCM fails visibly', async t => {
  const f = fixture(); t.after(() => f.playback.dispose()); const m = manifest(); f.playback.load(m);
  assert.equal(f.playback.load({ ...m, previewRevision: 0 }), false);
  f.playback.load({ ...m, status: 'waiting', timeline: null, window: null });
  assert.equal(await f.playback.play(), false); assert.equal(f.playback.state.status, 'waiting'); assert.equal(f.requests.length, 0);
  const bad = fixture({ read: request => ({ ...response(request), pcm: new ArrayBuffer(2) }) });
  t.after(() => bad.playback.dispose()); bad.playback.load(m); assert.equal(await bad.playback.play(), false);
  assert.equal(bad.playback.state.status, 'error'); assert.ok(bad.playback.state.error);
});

test('safety stays linear for small signals and bounds mono sum peaks below .99', () => {
  for (const n of [-.8, -.1, 0, .1, .8]) assert.equal(previewSafetySample(n), n);
  for (let n = -10; n <= 10; n += .003) assert.ok(Math.abs(previewSafetySample(n)) <= .99);
});

test('short first segment waits for next voice block without filling the whole six second window', async t => {
  const g = gate(), f = fixture({ read: request => request.pcmAssetKey === 'v-1' ? g.promise.then(() => response(request)) : response(request) });
  t.after(() => { g.resolve(); f.playback.dispose(); });
  f.playback.load(manifest({ stageSeconds: [.02, 10], musicSamples: 0 }));
  const work = f.playback.play(); await flush();
  assert.equal(f.playback.state.playing, false); assert.equal(f.context.sources.length, 0);
  assert.deepEqual(f.requests.map(row => row.pcmAssetKey), ['v-0', 'v-1']);
  g.resolve(); assert.equal(await work, true); assert.equal(f.context.sources.length, 2);
});

test('long playback evicts unreferenced buffers and includes active nodes and in-flight reservations in 32MiB budget', async t => {
  const f = fixture(); t.after(() => f.playback.dispose()); f.playback.load(manifest({ seconds: 400, musicSamples: RATE * 303 }));
  await f.playback.play(); await flush();
  let maximum = 0;
  for (let second = 0; second < 120; second++) {
    await f.pump(1);
    const info = f.playback.getDiagnostics(); maximum = Math.max(maximum, info.totalBytes);
    assert.ok(info.totalBytes <= 32 * 1024 * 1024, JSON.stringify(info));
    assert.ok(info.activeBytes <= info.allocatedBytes);
    assert.equal(f.playback.state.status, 'playing');
  }
  assert.ok(maximum > 20 * 1024 * 1024, maximum);
  assert.ok(f.playback.getDiagnostics().cachedBlocks < f.requests.length);
  f.playback.stop(); await flush(); assert.equal(f.playback.getDiagnostics().totalBytes, 0);
});

test('PCM readers never disclose malformed format and a tiny memory budget fails before IPC allocation', async t => {
  const f = fixture({ options: { maxBytes: 1024 } }); t.after(() => f.playback.dispose());
  f.playback.load(manifest()); assert.equal(await f.playback.play(), false);
  assert.equal(f.playback.state.status, 'error'); assert.equal(f.requests.length, 0);
  assert.equal(f.playback.getDiagnostics().totalBytes, 0);
});

test('one-sample neutral music loops in bounded native sources instead of allocating a node per sample', async t => {
  const f = fixture(); t.after(() => f.playback.dispose()); f.playback.load(manifest({ musicSamples: 1 }));
  await f.playback.play(); await flush();
  assert.ok(f.context.sources.length < 10, f.context.sources.length);
  const music = f.context.sources.filter(node => node.loop);
  assert.ok(music.length); assert.equal(music[0].loopEnd, 1 / RATE);
  for (let i = 0; i < 60; i++) await f.pump(.02);
  assert.ok(f.playback.getDiagnostics().activeNodes < 15, f.playback.getDiagnostics());
});

test('default lazy AudioContext shared between transports, new active transport stops old', async () => {
  let contexts = 0; const context = new Context();
  const options = { createContext: () => { contexts++; return context; }, readPcm: async request => response(request), requestAnimationFrame: () => 1, cancelAnimationFrame() {} };
  const a = createFrontendPlayback(options), b = createFrontendPlayback(options);
  a.load(manifest()); b.load(manifest()); assert.equal(contexts, 0);
  await a.play(); await b.play(); assert.equal(contexts, 1); assert.equal(a.state.playing, false); assert.equal(b.state.playing, true);
  a.dispose(); b.dispose(); await closeFrontendAudioContext(); assert.equal(context.closed, true);
});
