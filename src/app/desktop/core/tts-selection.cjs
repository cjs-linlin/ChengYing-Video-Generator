const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EDGE_VOICE = /^(?:zh|wuu|yue)-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*Neural$/;
const SILICON_MODEL = 'FunAudioLLM/CosyVoice2-0.5B';
const SILICON_VOICES = ['alex','benjamin','charles','david','anna','bella','claire','diana'];
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const invalid = () => Object.assign(new Error('配音服务配置参数无效，请检查音色、语速、音调和连接。'), { code: 'INVALID_TTS' });
const modelOf = value => {
  const model = value === undefined ? SILICON_MODEL : value;
  if (typeof model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(model) || model.includes('..')) throw invalid();
  return model;
};
function normalizeSelection(input) {
  if (input === undefined || input === null) return { provider: 'edge' };
  if (!plain(input) || Object.keys(input).some(key => !['provider','connectionId','connectionRevision','model','pitch'].includes(key))) throw invalid();
  if (input.provider === 'edge' && input.connectionId === undefined && input.connectionRevision === undefined && input.model === undefined) {
    const pitch = input.pitch === undefined ? 0 : input.pitch;
    if (!Number.isInteger(pitch) || pitch < -10 || pitch > 10) throw invalid();
    return { provider:'edge', ...(pitch ? {pitch} : {}) };
  }
  if (input.provider === 'connection' && typeof input.connectionId === 'string' && idPattern.test(input.connectionId) && (input.pitch === undefined || input.pitch === 0)) {
    const connectionRevision = input.connectionRevision === undefined ? 1 : input.connectionRevision;
    if (!Number.isSafeInteger(connectionRevision) || connectionRevision < 1) throw invalid();
    return {provider:'connection',connectionId:input.connectionId.toLowerCase(),connectionRevision,model:modelOf(input.model)};
  }
  throw invalid();
}
function requireImplemented(input) { return normalizeSelection(input); }
function normalizeVoiceSettings(input) {
  if (!plain(input) || Object.keys(input).some(key => !['voice','rate','provider','connectionId','connectionRevision','model','pitch'].includes(key))) throw invalid();
  const provider = input.provider === undefined ? 'edge' : input.provider;
  const selection = normalizeSelection({provider,...Object.fromEntries(['connectionId','connectionRevision','model','pitch'].filter(key=>input[key]!==undefined).map(key=>[key,input[key]]))});
  const voice = input.voice === undefined && provider === 'edge' ? 'zh-CN-XiaoxiaoNeural' : input.voice;
  const rate = input.rate === undefined ? 1 : input.rate;
  if (!Number.isFinite(rate) || rate < .75 || rate > 1.5 || typeof voice !== 'string' || !voice.trim() || voice.length > 200 || /[\x00-\x1f\x7f-\x9f]/.test(voice)) throw invalid();
  if (provider === 'edge' && !EDGE_VOICE.test(voice)) throw invalid();
  return provider === 'edge' ? {voice,rate,...(selection.pitch ? {pitch:selection.pitch} : {})} : {...selection,voice:voice.trim(),rate};
}
function selectionFromVoice(settings) {
  const normalized = normalizeVoiceSettings(settings);
  return normalized.provider === 'connection' ? {provider:'connection',connectionId:normalized.connectionId,connectionRevision:normalized.connectionRevision,model:normalized.model} : {provider:'edge',...(normalized.pitch ? {pitch:normalized.pitch} : {})};
}
module.exports = {normalizeSelection,normalizeVoiceSettings,selectionFromVoice,requireImplemented,EDGE_VOICE,SILICON_MODEL,SILICON_VOICES,modelOf};
