import { onScopeDispose, shallowRef, watch, nextTick } from 'vue';

// One preview identity owns one player. An older render may finish, but can
// never replace the current request or restart playback after an edit.
export function useProductionPreview({ api, revision, getRequest, getSignature, getSampleSignature, prepare, isBusy, enabled }) {
  const state = shallowRef({ status: 'idle' });
  let serial = 0, active = null, activeBasis = null, activeFrontend = false, disposed = false;
  const cancel = identity => {
    if (!identity) return;
    Promise.resolve(activeFrontend ? api()?.releaseFrontendPreview?.(identity) : api()?.cancelPreview?.(identity)).catch(() => {});
  };
  function stop() {
    serial++; revision.value++; cancel(active); active = null; activeBasis = null; activeFrontend = false;
    state.value = { status: 'idle' };
  }
  const matches = (value, identity) => value && identity && ['draftEpoch','requestId','previewRevision'].every(key => value[key] === identity[key]);
  async function request(kind, options = {}) {
    if (disposed || isBusy() || !enabled()) return;
    const turn = ++serial;
    cancel(active);
    const identity = { draftEpoch: getRequest().draftEpoch, requestId: globalThis.crypto.randomUUID(), previewRevision: revision.value };
    active = identity;
    activeFrontend = options.basis !== 'sample';
    activeBasis = options.basis || 'project';
    state.value = { status: 'preparing', kind, basis:options.basis || 'project', mode: options.mode || 'mix', message: '正在准备试听…' };
    const current = () => !disposed && turn === serial && active === identity && enabled() && identity.draftEpoch === getRequest().draftEpoch && identity.previewRevision === revision.value;
    try {
      if (kind === 'boundary' || options.basis !== 'sample' && options.mode !== 'music' && !(kind === 'publish' && options.background)) {
        await prepare(options); await nextTick();
        if (!current()) return;
      }
      const full = getRequest();
      const content = options.basis === 'sample' ? Object.fromEntries(['voice','rate','tts','voiceVolume','music','volume','musicSpeed','musicFadeOut'].filter(key=>full[key]!==undefined).map(key=>[key,full[key]])) : full;
      const payload = { ...content, ...identity, mode:'mix',scope:'full', ...options, ...(kind==='boundary'?{scope:'boundary'}:{}) };
      if(options.basis !== 'sample') {
        const synced = await api().syncStageDraft(payload);
        if (!current()) return;
        if (synced?.error) throw new Error(synced.error);
      }
      const result = await (activeFrontend ? api().prepareFrontendPreview({ ...payload, prepareMusic:options.prepareMusic ?? !options.background }) : kind === 'boundary' ? api().prepareBoundaryPreview(payload) : api().prepareAudioPreview(payload));
      if (!current()) return;
      if (result?.error) throw new Error(result.error);
      if (!matches(result, identity) || !(activeFrontend ? result.playbackToken && ['ready','waiting'].includes(result.status) : kind === 'boundary' ? result.videoUrl : result.audioUrl)) throw new Error('试听结果已失效，请重试。');
      if(activeFrontend)identity.playbackToken=result.playbackToken;
      state.value = { ...result, kind, ...(options.fromStage?{startStageId:options.stageId}:{}), ...(activeFrontend ? { strategy:'frontend' } : { status:'ready' }) };
    } catch (error) {
      if (current()) { cancel(active); active = null; activeBasis = null; state.value = { status: 'failed', kind, error: error?.message || '试听生成失败，请重试。' }; }
    }
  }
  const unsubscribe = api()?.onPreviewProgress?.(event => {
    if (matches(event, active) && state.value.status === 'preparing') state.value = { ...state.value, message: event.message || '正在准备试听…' };
  });
  watch(getSignature, () => { if(activeBasis !== 'sample')stop(); }, { flush: 'sync' });
  if(getSampleSignature)watch(getSampleSignature, () => { if(activeBasis === 'sample')stop(); }, { flush: 'sync' });
  watch(enabled, allowed => { if (!allowed) stop(); }, { flush: 'sync' });
  onScopeDispose(() => { stop(); disposed = true; unsubscribe?.(); });
  return { state, request, stop };
}
