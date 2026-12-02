export function ttsProfileFromVoice(settings) {
  return settings.provider === 'connection'
    ? { provider:'connection', connectionId:settings.connectionId, connectionRevision:settings.connectionRevision ?? 1, model:settings.model || 'FunAudioLLM/CosyVoice2-0.5B' }
    : { provider:'edge', ...(settings.pitch ? { pitch:settings.pitch } : {}) };
}
