import { videoFramePlan } from './video-frame-plan.mjs';

const RATE = 48000, CHUNK = RATE * 2, AHEAD = RATE * 6, MAX_BYTES = 32 * 1024 * 1024;
let sharedGraph, activeTransport;
const pool = new Set();
let allocatedBytes = 0, reservedBytes = 0, runningReads = 0;
const readQueue = [];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const stale = () => Object.assign(new Error('播放请求已失效。'), { code: 'STALE_PLAYBACK' });
const safeCall = (fn, value) => { try { fn?.(value); } catch { /* UI observers cannot break the audio clock. */ } };

export function previewSafetySample(value) {
  const x = clamp(value, -1, 1), magnitude = Math.abs(x);
  return magnitude <= .9 ? x : Math.sign(x) * (.9 + .09 * Math.tanh((magnitude - .9) / .09));
}
function makeGraph(context) {
  const voice = context.createGain(), music = context.createGain(), sum = context.createGain(), output = context.createWaveShaper();
  const curve = new Float32Array(65537);
  for (let i = 0; i < curve.length; i++) curve[i] = previewSafetySample(i * 2 / (curve.length - 1) - 1);
  output.curve = curve; output.oversample = 'none';
  voice.connect(sum); music.connect(sum); sum.connect(output); output.connect(context.destination);
  // Preview safety is a small-signal-linear waveshaper, not FFmpeg alimiter.
  return { context, voice, music, sum, output };
}
function evict(bytes, limit) {
  const candidates = [...pool].filter(entry => !entry.refs).sort((a, b) => a.used - b.used);
  for (const entry of candidates) {
    if (allocatedBytes + reservedBytes + bytes <= limit) break;
    entry.remove();
  }
  if (allocatedBytes + reservedBytes + bytes > limit) throw new Error('播放缓冲达到内存上限。');
}
function drainReads() {
  while (runningReads < 2 && readQueue.length) {
    const task = readQueue.shift(); runningReads++;
    Promise.resolve().then(task.run).then(task.resolve, task.reject).finally(() => { runningReads--; drainReads(); });
  }
}
function boundedRead(run) {
  return new Promise((resolve, reject) => { readQueue.push({ run, resolve, reject }); drainReads(); });
}

export async function closeFrontendAudioContext() {
  activeTransport?.stop(); activeTransport = null;
  if (sharedGraph) { const graph = sharedGraph; sharedGraph = null; await graph.context.close(); }
}

export function createFrontendPlayback(options = {}) {
  if (typeof options.readPcm !== 'function') throw new TypeError('readPcm is required');
  const { readPcm, onState, onFrame } = options;
  const cache = new Map(), pending = new Map(), nodes = new Set();
  const memoryLimit = Math.min(MAX_BYTES, options.maxBytes ?? MAX_BYTES);
  const requestTick = options.requestAnimationFrame || globalThis.requestAnimationFrame || (fn => setTimeout(fn, 20));
  const cancelTick = options.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout;
  const now = options.now || (() => globalThis.performance?.now?.() ?? Date.now());
  let graph, manifest, leaseGeneration = 0, scheduleGeneration = 0, disposed = false, tickId = null;
  let anchorTime = 0, anchorSample = 0, desiredPlaying = false, filling = false;
  let voiceCursor = 0, musicCursor = 0;
  let mix = { voiceVolume: 1, volume: .15, musicFadeOut: 1.5 };
  let state = { sample: 0, playing: false, status: 'idle', error: '', window: null };
  const usesVoice = () => manifest?.mode !== 'music' && Boolean(manifest?.timeline?.stages?.length);
  const usesMusic = () => manifest?.mode !== 'voice' && Boolean(manifest?.music);
  const end = () => state.window?.endSample ?? 0;
  const start = () => state.window?.startSample ?? 0;
  const notify = patch => { state = { ...state, ...patch }; safeCall(onState, { ...state, window: state.window && { ...state.window } }); };
  const frame = () => safeCall(onFrame, videoFramePlan(manifest, state.sample));
  function ensureGraph() {
    if (!graph) {
      if (options.context) graph = makeGraph(options.context); // Isolated test dependency only.
      else {
        if (!sharedGraph) {
          const factory = options.createContext || (() => new globalThis.AudioContext({ sampleRate: RATE }));
          sharedGraph = makeGraph(factory());
        }
        graph = sharedGraph;
      }
    }
    return graph;
  }
  function clockSample() {
    if (!state.playing || !graph) return state.sample;
    return clamp(anchorSample + Math.floor(Math.max(0, graph.context.currentTime - anchorTime) * RATE), start(), end());
  }
  function sampleNow() { return state.playing ? Math.min(clockSample(), coverage()) : state.sample; }
  function removeEntry(entry) {
    if (entry.refs) return;
    if (cache.get(entry.key) === entry) cache.delete(entry.key);
    if (pool.delete(entry)) allocatedBytes -= entry.bytes;
  }
  function haltNodes() {
    for (const record of [...nodes]) {
      record.node.onended = null;
      try { record.node.stop(); } catch {}
      try { record.node.disconnect(); } catch {}
      record.entry.refs--; nodes.delete(record);
    }
  }
  function halt(status, sample = sampleNow(), intent = false) {
    scheduleGeneration++; desiredPlaying = intent; filling = false;
    if (tickId !== null) { cancelTick(tickId); tickId = null; }
    haltNodes();
    notify({ sample, playing: false, status }); frame();
  }
  function fail(error) {
    halt('error'); notify({ error: error?.message || '声音播放失败。' });
  }
  function descriptor(track, globalSample) {
    if (track === 'music') {
      const music = manifest.music;
      if (!music?.pcmAssetKey || !Number.isSafeInteger(music.sampleCount) || music.sampleCount < 1) throw new Error('背景音乐尚未准备。');
      const local = ((globalSample % music.sampleCount) + music.sampleCount) % music.sampleCount;
      const offset = Math.floor(local / CHUNK) * CHUNK;
      return { track, asset: music, local, offset, count: Math.min(CHUNK, music.sampleCount - offset), available: music.sampleCount - local };
    }
    const row = manifest.timeline.stages.find(item => globalSample < item.endSample && globalSample >= item.startSample);
    const asset = manifest.stages.find(item => item.id === row?.id);
    if (!asset?.pcmAssetKey || !row) throw new Error('本段配音尚未准备。');
    const local = globalSample - row.startSample, offset = Math.floor(local / CHUNK) * CHUNK;
    return { track, asset, local, offset, count: Math.min(CHUNK, asset.sampleCount - offset), available: row.endSample - globalSample };
  }
  function blockKey(d) { return `${d.asset.key || d.asset.pcmAssetKey}:${d.offset}:${d.count}`; }
  async function getBlock(d) {
    const key = blockKey(d), existing = cache.get(key);
    if (existing) { existing.used = now(); return existing; }
    if (pending.has(key)) return pending.get(key);
    const lease = leaseGeneration, snapshot = manifest;
    const work = boundedRead(async () => {
      if (disposed || lease !== leaseGeneration) throw stale();
      let reservation = d.count * 6;
      evict(reservation, memoryLimit); reservedBytes += reservation;
      try {
        const result = await readPcm({ draftEpoch: snapshot.draftEpoch, playbackToken: snapshot.playbackToken,
          pcmAssetKey: d.asset.pcmAssetKey, startSample: d.offset, sampleCount: d.count });
        if (disposed || lease !== leaseGeneration) throw stale();
        if (result?.error) throw new Error(result.error);
        const raw = result?.pcm;
        const bytes = raw instanceof ArrayBuffer ? new Uint8Array(raw)
          : ArrayBuffer.isView(raw) ? new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength) : null;
        if (!bytes || bytes.byteLength !== d.count * 2 || result.startSample !== d.offset || result.sampleCount !== d.count
          || result.sampleRate !== RATE || result.channels !== 1 || result.format !== 's16le') throw new Error('声音块格式或范围不一致。');
        const buffer = ensureGraph().context.createBuffer(1, d.count, RATE), channel = buffer.getChannelData(0);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        for (let i = 0; i < d.count; i++) channel[i] = view.getInt16(i * 2, true) / 32768;
        const entry = { key, buffer, bytes: d.count * 4, refs: 0, used: now(), remove() { removeEntry(entry); } };
        // Move the Float32 portion from the in-flight reservation into the
        // cache accounting; the remaining reservation still covers IPC bytes.
        reservedBytes -= entry.bytes; reservation -= entry.bytes;
        cache.set(key, entry); pool.add(entry); allocatedBytes += entry.bytes;
        return entry;
      } finally { reservedBytes -= reservation; }
    });
    pending.set(key, work);
    try { return await work; } finally { if (pending.get(key) === work) pending.delete(key); }
  }
  function schedule(track, d, entry, atSample, until = end()) {
    const context = graph.context;
    // Very short music must not allocate one node per loop (a one-sample
    // resource would otherwise create 288000 nodes for six seconds).
    const loopWholeMusic = track === 'music' && d.offset === 0 && d.count === d.asset.sampleCount;
    const amount = loopWholeMusic ? until - atSample : Math.min(d.count - (d.local - d.offset), d.available, until - atSample);
    if (amount <= 0) return atSample;
    const node = context.createBufferSource(); node.buffer = entry.buffer;
    if (loopWholeMusic) { node.loop = true; node.loopStart = 0; node.loopEnd = d.count / RATE; }
    node.connect(track === 'voice' ? graph.voice : graph.music);
    const record = { node, entry, endSample: atSample + amount, generation: scheduleGeneration };
    entry.refs++; nodes.add(record);
    node.onended = () => { if (nodes.delete(record)) { entry.refs--; try { node.disconnect(); } catch {} } };
    const when = anchorTime + (atSample - anchorSample) / RATE;
    try { node.start(when, (d.local - d.offset) / RATE, amount / RATE); }
    catch (error) { nodes.delete(record); entry.refs--; node.disconnect(); throw error; }
    return atSample + amount;
  }
  function coverage() { return Math.min(usesVoice() ? voiceCursor : end(), usesMusic() ? musicCursor : end()); }
  function updateMix(value = {}) {
    for (const [key, max] of [['voiceVolume', 5], ['volume', 5], ['musicFadeOut', 5]]) {
      if (value[key] !== undefined) {
        if (!Number.isFinite(value[key]) || value[key] < 0 || value[key] > max) throw new RangeError('声音参数超出范围。');
        mix[key] = value[key];
      }
    }
    if (!graph || disposed) return;
    const context = graph.context, when = context.currentTime, sample = sampleNow();
    graph.voice.gain.cancelScheduledValues(when); graph.voice.gain.setValueAtTime(mix.voiceVolume, when);
    const total = manifest?.timeline?.totalSamples ?? end(), fade = Math.min(mix.musicFadeOut * RATE, total);
    const envelope = s => fade > 0 ? clamp((total - s) / fade, 0, 1) : 1;
    const gain = graph.music.gain; gain.cancelScheduledValues(when); gain.setValueAtTime(mix.volume * envelope(sample), when);
    if (state.playing && fade > 0 && sample < total) {
      const untilFade = Math.max(0, total - fade - sample) / RATE;
      gain.setValueAtTime(mix.volume * envelope(sample), Math.max(when, anchorTime) + untilFade);
      gain.linearRampToValueAtTime(0, Math.max(when, anchorTime) + (total - sample) / RATE);
    }
  }
  async function fill(generation) {
    if (filling || !state.playing) return;
    filling = true;
    const fillTrack = async track => {
      while (!disposed && generation === scheduleGeneration && state.playing) {
        const cursor = track === 'voice' ? voiceCursor : musicCursor;
        const horizon = Math.min(end(), sampleNow() + AHEAD);
        if (cursor >= horizon) return;
        // Refill in bounded chunks rather than creating a new 20ms source on
        // every animation frame while the existing queue is already healthy.
        if (cursor > sampleNow() + AHEAD - CHUNK && cursor > anchorSample + CHUNK) return;
        const d = descriptor(track, cursor), entry = await getBlock(d);
        if (generation !== scheduleGeneration || !state.playing) return;
        // A read finishing after its deadline must not insert a late, shifted
        // chunk. tick() freezes both tracks at their last contiguous sample.
        if (clockSample() > cursor) { bufferAt(coverage()); return; }
        const next = schedule(track, d, entry, cursor, horizon);
        if (track === 'voice') voiceCursor = next; else musicCursor = next;
      }
    };
    try { await Promise.all([usesVoice() && fillTrack('voice'), usesMusic() && fillTrack('music')]); }
    catch (error) { if (generation === scheduleGeneration && error.code !== 'STALE_PLAYBACK') fail(error); }
    finally { if (generation === scheduleGeneration) filling = false; }
  }
  function bufferAt(sample) {
    if (!state.playing) return;
    halt('buffering', sample, true);
    void beginPlayback(true);
  }
  function tick() {
    tickId = null;
    if (!state.playing || disposed) return;
    const sample = clockSample(), covered = coverage();
    if (sample >= end()) { halt('ended', end()); return; }
    if (sample >= covered && covered < end()) { bufferAt(covered); return; }
    notify({ sample }); frame();
    void fill(scheduleGeneration);
    if (state.playing) tickId = requestTick(tick);
  }
  async function beginPlayback(resuming = false) {
    if (disposed) return false;
    if (!manifest || manifest.status !== 'ready' || !state.window) { notify({ status: 'waiting', playing: false }); return false; }
    if (state.playing) return true;
    const generation = ++scheduleGeneration; desiredPlaying = true;
    if (activeTransport && activeTransport !== controller) activeTransport.stop();
    activeTransport = controller;
    if (state.sample >= end()) notify({ sample: start() });
    const position = state.sample;
    notify({ status: resuming ? 'buffering' : 'buffering', error: '', playing: false });
    try {
      ensureGraph();
      // resume while still in the user's play gesture, before any IPC await.
      await graph.context.resume();
      if (disposed || generation !== scheduleGeneration || !desiredPlaying) return false;
      const tracks = [usesVoice() && 'voice', usesMusic() && 'music'].filter(Boolean);
      if (!tracks.length) throw new Error('没有可播放的声音轨道。');
      const first = tracks.map(track => ({ track, d: descriptor(track, position), atSample: position }));
      const firstVoice = first.find(row => row.track === 'voice');
      // A near-boundary start must also have the following segment ready;
      // otherwise the first tiny segment can end before the next local IPC.
      if (firstVoice && firstVoice.d.available < RATE / 10 && position + firstVoice.d.available < end()) {
        const atSample = position + firstVoice.d.available;
        first.push({ track: 'voice', d: descriptor('voice', atSample), atSample });
      }
      const blocks = await Promise.all(first.map(async block => ({ ...block, entry: await getBlock(block.d) })));
      if (disposed || generation !== scheduleGeneration || !desiredPlaying) return false;
      anchorSample = position; anchorTime = graph.context.currentTime + (options.scheduleLeadSeconds ?? .02);
      voiceCursor = position; musicCursor = position;
      for (const { track, d, entry, atSample } of blocks) {
        const next = schedule(track, d, entry, atSample, Math.min(end(), atSample + CHUNK));
        if (track === 'voice') voiceCursor = next; else musicCursor = next;
      }
      notify({ playing: true, status: 'playing' }); updateMix(); frame();
      void fill(generation); tickId = requestTick(tick); return true;
    } catch (error) {
      if (generation === scheduleGeneration && !disposed && error.code !== 'STALE_PLAYBACK') fail(error);
      return false;
    }
  }
  function stop() {
    halt('idle', start()); leaseGeneration++; pending.clear();
    for (const entry of [...cache.values()]) removeEntry(entry);
    if (activeTransport === controller) activeTransport = null;
  }
  function load(value) {
    if (disposed) throw new Error('播放器已关闭。');
    if (!value || value.version !== 1 || value.sampleRate !== RATE || typeof value.playbackToken !== 'string') throw new Error('声音播放清单无效。');
    if (manifest && (value.draftEpoch < manifest.draftEpoch || Number.isSafeInteger(value.previewRevision) && value.draftEpoch === manifest.draftEpoch
      && value.previewRevision < manifest.previewRevision)) return false;
    stop(); manifest = value;
    const window = value.window;
    if (window && (!Number.isSafeInteger(window.startSample) || !Number.isSafeInteger(window.endSample) || window.startSample < 0 || window.endSample <= window.startSample)) throw new Error('声音播放窗口无效。');
    updateMix(value.effective || {});
    notify({ sample: window?.startSample || 0, window: window && { ...window }, playing: false,
      status: value.status === 'ready' && window ? 'ready' : 'waiting', error: '' }); frame(); return true;
  }
  function pause() { if (!disposed) { halt('paused'); updateMix(); } }
  function seek(globalSample) {
    if (disposed || !state.window || !Number.isFinite(globalSample)) return Promise.resolve(false);
    const resume = state.playing || desiredPlaying;
    halt('paused', clamp(Math.floor(globalSample), start(), end())); updateMix();
    return resume ? beginPlayback() : Promise.resolve(true);
  }
  function dispose() {
    if (disposed) return;
    stop(); disposed = true; manifest = null; notify({ status: 'disposed', window: null });
    if (options.context && graph) { for (const node of [graph.voice, graph.music, graph.sum, graph.output]) node.disconnect(); }
  }
  const controller = { load, play: () => beginPlayback(), pause, seek, updateMix, stop, dispose,
    get state() { return { ...state, sample: sampleNow(), window: state.window && { ...state.window } }; },
    getOutputNode: () => graph?.output || null, getPreSafetyNode: () => graph?.sum || null,
    getContext: () => graph?.context || null,
    getDiagnostics: () => ({ cacheBytes: [...cache.values()].reduce((sum, entry) => sum + entry.bytes, 0),
      activeBytes: [...new Set([...nodes].map(record => record.entry))].reduce((sum, entry) => sum + entry.bytes, 0),
      allocatedBytes, reservedBytes, totalBytes: allocatedBytes + reservedBytes, runningReads, queuedReads: readQueue.length,
      activeNodes: nodes.size, cachedBlocks: cache.size, pendingBlocks: pending.size }) };
  return controller;
}
