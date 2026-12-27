const RATE = 48000;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

// The Node timeline is authoritative. The audio stage can differ from the
// quantized video stage by part of a frame; keep both clocks explicit.
export function videoFramePlan(manifest, globalSample = 0) {
  const timeline = manifest?.timeline;
  const sample = clamp(Number.isFinite(globalSample) ? globalSample : 0, 0, timeline?.totalSamples ?? manifest?.window?.endSample ?? 0);
  const fps = timeline?.fps || 30;
  const frame = Math.min(Math.max(0, (timeline?.totalFrames || 1) - 1), Math.floor(sample * fps / RATE));
  const rows = timeline?.stages || [];
  const speaking = rows.find(row => sample < row.endSample) || rows.at(-1);
  const base = { sample, frame, fps, currentStage: speaking?.id || null,
    localSample: speaking ? clamp(sample - speaking.startSample, 0, speaking.sampleCount ?? speaking.endSample - speaking.startSample) : 0,
    mode: 'none', progress: 0, layers: [] };
  if (!rows.length) return base;
  const descriptor = id => manifest.stages?.find(row => row.id === id);
  function layer(row, role = 'single', transition) {
    const stage = descriptor(row.id), source = stage?.source;
    if (!source) return null;
    const length = Math.max(1, row.endFrame - row.startFrame);
    const localFrame = clamp(frame - row.startFrame, 0, length - 1);
    const frozen = Boolean(transition && (role === 'left' ? frame >= transition.boundaryFrame : frame < transition.boundaryFrame));
    const span = source.outSeconds - source.inSeconds;
    const speed = Number.isFinite(row.speed) && row.speed > 0 ? row.speed : span / ((row.endSample - row.startSample) / RATE);
    const last = Math.max(source.inSeconds, source.outSeconds - Math.min(1 / fps, span / 2));
    const seconds = clamp(source.inSeconds + localFrame / fps * speed, source.inSeconds, last);
    return { stageId: row.id, sourceToken: source.token, source, seconds, speed, frozen, role,
      opacity: 1, transform: 'none', clipPath: 'none', zIndex: role === 'right' ? 1 : 0 };
  }
  const transition = timeline.transitions?.find(row => row.effectiveFrames > 0 && row.effectiveMode !== 'none'
    && frame >= row.startFrame && frame < row.endFrame);
  if (!transition) {
    const visual = rows.find(row => frame >= row.startFrame && frame < row.endFrame) || rows.at(-1);
    const single = layer(visual);
    return { ...base, layers: single ? [single] : [] };
  }
  const left = layer(rows.find(row => row.id === transition.leftStageId), 'left', transition);
  const right = layer(rows.find(row => row.id === transition.rightStageId), 'right', transition);
  if (!left || !right) return base;
  const progress = clamp((frame - transition.startFrame) / transition.effectiveFrames, 0, 1);
  const mode = transition.effectiveMode;
  // Bottom layer stays opaque so fade is A*(1-p)+B*p, not alpha squared.
  if (mode === 'fade') right.opacity = progress;
  else if (mode === 'slideleft') {
    left.transform = `translateX(${-progress * 100}%)`;
    right.transform = `translateX(${(1 - progress) * 100}%)`;
  } else if (mode === 'slideup') {
    left.transform = `translateY(${-progress * 100}%)`;
    right.transform = `translateY(${(1 - progress) * 100}%)`;
  } else if (mode === 'zoomin') {
    left.transform = `scale(${1 + progress * 3})`;
    right.opacity = progress;
  } else if (mode === 'wipeleft') right.clipPath = `inset(0 0 0 ${(1 - progress) * 100}%)`;
  return { ...base, mode, progress, layers: [left, right] };
}

export const createVideoFramePlan = videoFramePlan;
