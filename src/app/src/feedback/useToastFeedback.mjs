import { customRef, h, onScopeDispose, ref, toValue, watch } from 'vue';
import { ElMessage } from 'element-plus';
import './toast.css';

// Feedback lives in a body-level fixed overlay, never in a page's layout flow.
// Keep the source state intact: errors may still enable retry/field validation.
const revisions = new WeakMap();

// Operation results are events even when their text repeats. Retain normal ref
// semantics for consumers while incrementing an independent notification revision.
export function feedbackRef(initial = '') {
  const revision = ref(0);
  let value = initial;
  const result = customRef((track, trigger) => ({
    get() { track(); return value; },
    set(next) { value = next; revision.value++; trigger(); },
  }));
  revisions.set(result, revision);
  return result;
}

export function useToastFeedback(source, options = {}) {
  let current;
  const events = options.events || [source];
  const stop = watch([() => toValue(source), () => toValue(options.enabled) ?? true,
    ...events.map(event => () => revisions.get(event)?.value ?? toValue(event))], ([text, enabled]) => {
    current?.close();
    current = undefined;
    if (!enabled || !text) return;
    const action = options.action;
    const message = action ? h('div', { class: 'studio-toast-content' }, [
      h('span', String(text)),
      h('button', { type: 'button', class: 'studio-toast-action', onClick: () => { current?.close(); action(); } }, options.actionLabel || '重试'),
    ]) : String(text);
    current = ElMessage({ message, type: toValue(options.type) || 'info', duration: 2500,
      offset: 48, showClose: true, grouping: false, customClass: 'studio-toast' });
  }, { immediate: true, flush: 'post' });
  onScopeDispose(() => { stop(); current?.close(); });
}
