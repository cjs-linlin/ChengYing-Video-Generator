export const MAX_STAGES = 100;
export const MAX_HISTORY = 50;
export const MAX_TEXT = 30000;

export function cloneProject(project) {
  return JSON.parse(JSON.stringify(project));
}

export function newStage() {
  return { id: globalThis.crypto.randomUUID(), label: '', text: '', source: null };
}

export function newProject() {
  return { version: 1, showTags: true, tagPosition: 'left', stages: [newStage()] };
}

export function projectError(project) {
  if (!project || project.version !== 1 || !Array.isArray(project.stages)) return '无法读取编辑工程。';
  if (typeof project.showTags !== 'boolean' || !['left', 'center', 'right'].includes(project.tagPosition)) return '阶段标签设置无效。';
  if (project.stages.length < 1 || project.stages.length > MAX_STAGES) return '阶段数量须为 1–100 段。';
  const ids = new Set();
  let length = 0;
  for (const stage of project.stages) {
    if (!stage || typeof stage.id !== 'string' || !stage.id || ids.has(stage.id)) return '阶段标识无效。';
    ids.add(stage.id);
    if (typeof stage.label !== 'string' || typeof stage.text !== 'string') return '阶段文案无效。';
    if (stage.label.length > 30) return '阶段标签不能超过 30 字。';
    length += stage.text.replace(/\r\n/g, '\n').trim().length;
    if (stage.source !== null && (!stage.source || typeof stage.source.token !== 'string' || !Number.isFinite(stage.source.inSeconds) || !Number.isFinite(stage.source.outSeconds) || stage.source.inSeconds < 0 || stage.source.outSeconds <= stage.source.inSeconds)) return '视频区间无效。';
  }
  return length > MAX_TEXT ? '总口播不能超过 30000 字。' : '';
}

export function copySource(source) {
  return source ? { token: source.token, inSeconds: source.inSeconds, outSeconds: source.outSeconds } : null;
}

export function pasteSource(project, stageId, source) {
  const next = cloneProject(project);
  const stage = next.stages.find(item => item.id === stageId);
  if (stage) stage.source = copySource(source);
  return next;
}

export function indexedValue(index, key) {
  return index instanceof Map ? index.get(key) : index?.[key];
}

export function narrationSeconds(narration) {
  return narration?.status === 'ready' && Number.isSafeInteger(narration.sampleCount) && narration.sampleCount > 0 && narration.sampleRate === 48000 ? narration.sampleCount / narration.sampleRate : null;
}

export function stageMetrics(stage, narration) {
  const seconds = narrationSeconds(narration);
  const sourceSeconds = stage.source ? stage.source.outSeconds - stage.source.inSeconds : null;
  const speed = seconds !== null && sourceSeconds > 0 ? sourceSeconds / seconds : null;
  return { seconds, sourceSeconds, speed, abnormal: speed !== null && (speed < .5 || speed > 2.5) };
}

export function projectMetrics(project, narrations) {
  let samples = 0;
  let complete = true;
  const rows = project.stages.map(stage => {
    const narration = indexedValue(narrations, stage.id);
    const metrics = stageMetrics(stage, narration);
    const startSeconds = complete ? samples / 48000 : null;
    if (metrics.seconds === null) complete = false;
    else if (complete) samples += narration.sampleCount;
    return { id: stage.id, startSeconds, ...metrics };
  });
  return { rows, totalSeconds: complete ? samples / 48000 : null };
}

export function formatSeconds(seconds) {
  if (seconds === null || !Number.isFinite(seconds)) return '待计算';
  return `${seconds.toFixed(2)}s`;
}

export function formatClock(seconds) {
  if (seconds === null || !Number.isFinite(seconds)) return '--:--';
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}
