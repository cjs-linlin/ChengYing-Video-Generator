import { onScopeDispose, ref, watch } from 'vue';
import { labelContentKey } from './label-key.mjs';

export const LABEL_DEBOUNCE_MS = 300;

export function useStageLabelImage({ api, getDraftEpoch, getText, getSize, getSource, getEnabled, isLive, debounceMs = LABEL_DEBOUNCE_MS }) {
  const state = ref({ key: '', url: '', text: '', pending: false, error: '' });
  const cache = new Map();
  let timer = 0, serial = 0, disposed = false;

  async function resolveCurrent() {
    const turn = ++serial;
    if (timer) { clearTimeout(timer); timer = 0; }
    const enabled = !!getEnabled(), rawText = getText() || '', normalized = rawText.trim();
    if (!enabled || !normalized) {
      state.value = { key: '', url: '', text: '', pending: false, error: '' };
      return;
    }
    const size = getSize();
    if (!size?.width || !size?.height) { state.value = { ...state.value, pending: false }; return; }
    const source = getSource() || {};
    const input = {
      text: rawText, width: size.width, height: size.height,
      sourceWidth: source.width ?? null, sourceHeight: source.height ?? null,
    };
    let key;
    try { key = await labelContentKey(input); }
    catch (error) {
      if (turn === serial) state.value = { ...state.value, pending: false, error: error?.message || '阶段标签生成失败。' };
      return;
    }
    if (disposed || turn !== serial) return;
    const cached = cache.get(key);
    if (cached) { state.value = { key, url: cached, text: normalized, pending: false, error: '' }; return; }
    const live = !!isLive?.(), keepPrevious = live || state.value.text === normalized;
    const fire = async () => {
      if (disposed || turn !== serial) return;
      state.value = keepPrevious
        ? { ...state.value, key, text: normalized, pending: true, error: '' }
        : { key, url: '', text: normalized, pending: true, error: '' };
      try {
        const result = await api().prepareStageLabel({ draftEpoch: getDraftEpoch?.() ?? 0, requestId: globalThis.crypto?.randomUUID?.(), ...input });
        if (disposed || turn !== serial) return;
        if (result?.error) throw new Error(result.error);
        if (!result?.url) throw new Error('阶段标签预览暂不可用。');
        cache.set(key, result.url);
        state.value = { key, url: result.url, text: normalized, pending: false, error: '' };
      } catch (error) {
        if (disposed || turn !== serial) return;
        state.value = { ...state.value, pending: false, error: error?.message || '阶段标签预览暂不可用。' };
      }
    };
    if (live && debounceMs > 0) timer = setTimeout(() => { timer = 0; void fire(); }, debounceMs);
    else void fire();
  }

  watch(() => [!!getEnabled(), getText(), getSize()?.width, getSize()?.height, getSource()?.width, getSource()?.height, !!isLive?.(), getDraftEpoch?.()],
    () => { void resolveCurrent(); }, { immediate: true, flush: 'post' });
  onScopeDispose(() => { disposed = true; serial++; if (timer) { clearTimeout(timer); timer = 0; } });
  return { state };
}
