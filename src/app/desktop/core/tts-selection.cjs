const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const invalid = () => Object.assign(new Error('配音服务配置参数无效，请检查音色、语速和连接。'), { code: 'INVALID_TTS' });
function normalizeSelection(input) {
  if (input === undefined || input === null) return { provider: 'edge' };
  if (!plain(input) || Object.keys(input).some(key => !['provider', 'connectionId'].includes(key))) throw invalid();
  if (input.provider === 'edge' && input.connectionId === undefined) return { provider: 'edge' };
  if (input.provider === 'connection' && typeof input.connectionId === 'string' && idPattern.test(input.connectionId)) return { provider: 'connection', connectionId: input.connectionId.toLowerCase() };
  throw invalid();
}
function requireImplemented(input) {
  const selection = normalizeSelection(input);
  if (selection.provider !== 'edge') throw Object.assign(new Error('第三方配音服务尚未接入，当前不能试听、套用或生成。请先选用 Edge TTS。'), { code: 'PROVIDER_UNAVAILABLE' });
  return selection;
}
function normalizeVoiceSettings(input) {
  if (!plain(input) || Object.keys(input).some(key => !['voice', 'rate', 'provider', 'connectionId'].includes(key))) throw invalid();
  const provider = input.provider === undefined ? 'edge' : input.provider;
  const selection = normalizeSelection(provider === 'edge' ? { provider, ...(input.connectionId === undefined ? {} : { connectionId: input.connectionId }) } : { provider, connectionId: input.connectionId });
  const voice = input.voice === undefined && provider === 'edge' ? 'zh-CN-XiaoxiaoNeural' : input.voice;
  const rate = input.rate === undefined ? 1 : input.rate;
  if (!Number.isFinite(rate) || rate < .75 || rate > 1.5 || typeof voice !== 'string' || !voice.trim() || voice.length > 200 || /[\x00-\x1f]/.test(voice)) throw invalid();
  if (provider === 'edge' && !/^zh-(CN|HK|TW)-[A-Za-z0-9-]+Neural$/.test(voice)) throw invalid();
  return provider === 'edge' ? { voice, rate } : { ...selection, voice: voice.trim(), rate };
}
function selectionFromVoice(settings) {
  const normalized = normalizeVoiceSettings(settings);
  return normalized.provider === 'connection' ? { provider: 'connection', connectionId: normalized.connectionId } : { provider: 'edge' };
}
module.exports = { normalizeSelection, normalizeVoiceSettings, selectionFromVoice, requireImplemented };
