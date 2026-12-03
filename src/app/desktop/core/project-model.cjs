const { createHash, randomUUID } = require('node:crypto');
const { requireImplemented, EDGE_VOICE, SILICON_VOICES } = require('./tts-selection.cjs');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const projectError = (message, stageId, code = 'INVALID_PROJECT') => Object.assign(new Error(message), { code, ...(stageId ? { stageId } : {}) });
const normalizeText = value => typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim() : '';
const TRANSITION_MODES = Object.freeze(['none', 'fade', 'slideleft', 'slideup', 'zoomin', 'wipeleft']);
function normalizeTransition(value, stageId) {
  if (value === undefined) return { mode: 'none', durationSeconds: .5 };
  if (!plain(value) || Object.keys(value).some(key => !['mode','durationSeconds'].includes(key))
    || !TRANSITION_MODES.includes(value.mode) || !Number.isFinite(value.durationSeconds)
    || value.durationSeconds < .1 || value.durationSeconds > 2) throw projectError('本段转场设置无效。', stageId);
  return { mode: value.mode, durationSeconds: value.durationSeconds };
}
function normalizeProject(input, { allowIncomplete = false, sources } = {}) {
  if (!plain(input) || ![1,2].includes(input.version)) throw projectError('工程版本暂不支持，只能查看已有成片。', null, 'PROJECT_FUTURE');
  if (typeof input.showTags !== 'boolean' || !['left','center','right'].includes(input.tagPosition) || !Array.isArray(input.stages) || !input.stages.length || input.stages.length > 100) throw projectError('工程阶段或标签配置无效。');
  let length = 0; const ids = new Set();
  const stages = input.stages.map(stage => {
    if (!plain(stage) || !UUID.test(stage.id) || ids.has(stage.id.toLowerCase())) throw projectError('阶段编号无效或重复。', stage?.id);
    const id = stage.id.toLowerCase(); ids.add(id);
    if (typeof stage.label !== 'string' || stage.label.length > 30 || typeof stage.text !== 'string') throw projectError('阶段标签或口播无效。', id);
    const text = normalizeText(stage.text); length += text.length;
    if (!allowIncomplete && (!text || input.showTags && !stage.label.trim())) throw projectError(!text ? '请填写本段口播。' : '请填写本段标签。', id);
    let source = null;
    if (stage.source != null) {
      const s = stage.source;
      if (!plain(s) || !UUID.test(s.token) || !Number.isFinite(s.inSeconds) || !Number.isFinite(s.outSeconds) || s.inSeconds < 0 || s.outSeconds <= s.inSeconds) throw projectError('本段视频区间无效。', id);
      source = { token: s.token.toLowerCase(), inSeconds: s.inSeconds, outSeconds: s.outSeconds };
      if (sources) {
        const actual = sources[source.token];
        if (!actual || !Number.isFinite(actual.duration) || actual.duration <= 0 || source.outSeconds > actual.duration + 1e-6) throw projectError('本段视频区间越界或原片不可用。', id);
      }
    } else if (!allowIncomplete) throw projectError('请选择本段视频。', id);
    return { id, label: stage.label, text: stage.text, source, ...(input.version === 2 ? { transition: normalizeTransition(stage.transition, id) } : Object.hasOwn(stage, 'transition') ? { transition: JSON.parse(JSON.stringify(stage.transition)) } : {}) };
  });
  if (length > 30000) throw projectError('全部阶段口播合计不能超过30000字。');
  if (input.version === 2) stages.at(-1).transition.mode = 'none';
  return { version: input.version, showTags: input.showTags, tagPosition: input.tagPosition, stages };
}
function upgradeProject(input, options) {
  const project = normalizeProject(input, options);
  if (project.version === 2) return project;
  return normalizeProject({ ...project, version: 2, stages: project.stages.map(stage => ({ ...stage, transition: { mode: 'none', durationSeconds: .5 } })) }, options);
}
function roundEven(value) {
  const low = Math.floor(value), fraction = value - low;
  return fraction < .5 ? low : fraction > .5 ? low + 1 : low % 2 === 0 ? low : low + 1;
}
function canonicalNarrationRequest(input) {
  const selection = requireImplemented(input?.tts);
  const text = normalizeText(input?.text), voice = input?.voice, rate = input?.rate;
  if (!text || text.length > 30000 || typeof voice !== 'string' || !voice.trim() || voice.length > 200 || /[\x00-\x1f\x7f-\x9f]/.test(voice) || selection.provider === 'edge' && !EDGE_VOICE.test(voice) || !Number.isFinite(rate) || rate < .75 || rate > 1.5) throw projectError('口播、音色或语速无效。');
  const actualVoice = selection.provider === 'connection' && SILICON_VOICES.includes(voice) ? `${selection.model}:${voice}` : voice;
  const request = {version:1,provider:selection.provider === 'edge' ? 'edge' : 'siliconflow',providerVersion:1,text,voice:actualVoice,ratePercent:roundEven((rate-1)*100),sampleRate:48000,channels:1,sampleFormat:'s16le',eventVersion:1};
  if (selection.provider === 'edge' && selection.pitch) request.pitchHz = selection.pitch;
  if (selection.provider === 'connection') Object.assign(request,{connectionId:selection.connectionId,connectionRevision:selection.connectionRevision,model:selection.model});
  return request;
}
const requestKey = request => createHash('sha256').update(JSON.stringify(request), 'utf8').digest('hex');
const narrationKey = input => requestKey(canonicalNarrationRequest(input));
function splitStage(input, { stageId, playbackSample, artifact, newId = randomUUID() }) {
  const project = normalizeProject(input, { allowIncomplete:true }), index = project.stages.findIndex(s => s.id === stageId), stage = project.stages[index];
  if (!stage?.source || !normalizeText(stage.text) || project.stages.length >= 100 || !Number.isFinite(playbackSample) || artifact?.sampleRate !== 48000 || !Number.isSafeInteger(artifact.sampleCount) || artifact.sampleCount < 1 || !UUID.test(newId) || project.stages.some(s => s.id === newId)) throw projectError('当前阶段不能按句界拆分。', stageId);
  const text = normalizeText(stage.text);
  const candidates = (artifact.splitPoints || []).filter(p => Number.isSafeInteger(p.charIndex) && p.charIndex > 0 && p.charIndex < text.length && Number.isSafeInteger(p.sample) && p.sample > 0 && p.sample < artifact.sampleCount);
  if (!candidates.length) throw projectError('本段没有可用的真实口播句界。', stageId);
  const point = candidates.reduce((a,b) => Math.abs(a.sample-playbackSample) <= Math.abs(b.sample-playbackSample) ? a : b);
  const seconds = stage.source.inSeconds + point.sample / artifact.sampleCount * (stage.source.outSeconds-stage.source.inSeconds);
  const left = { ...stage, text:text.slice(0,point.charIndex), source:{...stage.source,outSeconds:seconds} };
  const right = { ...stage, id:newId.toLowerCase(), text:text.slice(point.charIndex), source:{...stage.source,inSeconds:seconds} };
  if (project.version === 2) left.transition = { mode:'none', durationSeconds:.5 };
  else if (Object.hasOwn(left, 'transition')) left.transition = 'none';
  project.stages.splice(index, 1, left, right);
  return normalizeProject(project, { allowIncomplete:true });
}
module.exports = { normalizeProject, upgradeProject, normalizeTransition, TRANSITION_MODES, normalizeText, canonicalNarrationRequest, narrationKey, requestKey, splitStage, projectError, UUID };
