<script setup>
import { computed } from 'vue';
import { Close } from '@element-plus/icons-vue';
import StudioIcon from '../StudioIcon.vue';

const props = defineProps({ progress: Object, busy: Boolean, cancelling: Boolean, error: String, cleanupPending: Boolean });
defineEmits(['cancel', 'retry-cleanup', 'dismiss']);

const labels = {
  preparing: '正在准备归档',
  copying: '正在复制原片与任务素材',
  verifying: '正在校验归档文件',
  committing: '正在提交归档',
  rendering: '正在生成视频',
  cancelling: '正在取消任务',
  cleaning: '正在清理未完成的归档',
};
const cancellable = ['preparing', 'copying', 'verifying', 'rendering'];
const phase = computed(() => props.progress?.phase || 'preparing');
const settled = computed(() => ['completed', 'cancelled'].includes(phase.value));
const settledMessage = computed(() => {
  if (!settled.value) return '';
  return props.progress?.message || (phase.value === 'completed' ? '视频已生成。' : '任务已取消。');
});
const status = computed(() => {
  if (settled.value) return '正在结算任务';
  if (props.cancelling && cancellable.includes(phase.value)) return labels.cancelling;
  return labels[phase.value] || '正在处理任务';
});
const showCancel = computed(() => cancellable.includes(phase.value) || (props.cancelling && phase.value === 'cancelling'));
const canCancel = computed(() => showCancel.value && !props.cancelling && !!props.progress?.jobId);
const total = computed(() => Math.max(0, props.progress?.totalBytes || 0));
const copied = computed(() => Math.min(total.value, Math.max(0, props.progress?.copiedBytes || 0)));
const percent = computed(() => total.value ? Math.floor(copied.value / total.value * 100) : 0);
const showProgress = computed(() => total.value > 0 && phase.value !== 'rendering' && !settled.value);
const detail = computed(() => {
  if (phase.value === 'copying' || phase.value === 'verifying') return props.progress?.currentFile || '';
  return phase.value === 'rendering' ? props.progress?.message || '' : '';
});

const byteFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const byteUnits = ['B', 'KB', 'MB', 'GB', 'TB'];
function formatBytes(bytes) {
  let unit = 0;
  while (bytes >= 1000 && unit < byteUnits.length - 1) {
    bytes /= 1000;
    unit++;
  }
  return `${byteFormat.format(bytes)} ${byteUnits[unit]}`;
}
</script>

<template>
  <section v-if="busy || error || cleanupPending || settledMessage" class="archive-feedback" :class="{ 'archive-feedback-error': !busy && (error || cleanupPending) }" aria-label="任务归档反馈">
    <template v-if="busy">
      <div class="archive-feedback-row">
        <StudioIcon name="folder" :size="18"/>
        <strong role="status">{{ status }}</strong>
        <output v-if="showProgress" aria-live="off">{{ percent }}% · {{ formatBytes(copied) }} / {{ formatBytes(total) }}</output>
        <button v-if="showCancel" type="button" class="stage3-button archive-action" :disabled="!canCancel" @click="$emit('cancel')">{{ phase === 'rendering' ? '取消任务' : '取消归档' }}</button>
      </div>
      <div v-if="showProgress" class="archive-progress-track" role="progressbar" aria-label="已复制归档文件" :aria-valuenow="percent" :aria-valuetext="`${formatBytes(copied)}，共 ${formatBytes(total)}`"><span :style="{ width: `${percent}%` }"></span></div>
      <small v-if="detail" class="archive-detail" :title="detail">{{ detail }}</small>
      <p v-if="error && !cleanupPending" class="archive-inline-error" role="alert">{{ error }}</p>
    </template>
    <div v-else class="archive-feedback-row">
      <StudioIcon name="info" :size="18"/>
      <p :role="error || cleanupPending ? 'alert' : 'status'">{{ error || (cleanupPending ? '有未完成的归档需要清理。' : settledMessage) }}</p>
      <button v-if="cleanupPending" type="button" class="stage3-button archive-action" @click="$emit('retry-cleanup')">重试清理</button>
      <button v-else type="button" class="stage3-button icon archive-dismiss" aria-label="关闭归档反馈" title="关闭归档反馈" @click="$emit('dismiss')"><Close aria-hidden="true"/></button>
    </div>
  </section>
</template>

<style scoped>
.archive-feedback {
  display:flex; flex:none; flex-direction:column; gap:10px; min-width:0; margin:0; padding:12px 16px;
  border:1px solid var(--v12-border); border-radius:var(--v12-radius-button);
  background:var(--v12-glass-enhanced); color:var(--v12-text-primary); backdrop-filter:blur(var(--v12-blur-glass));
}
.archive-feedback-error { border-color:transparent; background:var(--v12-error-bg); color:var(--v12-error-text); }
.archive-feedback-row { display:flex; align-items:center; gap:10px; min-width:0; min-height:30px; }
.archive-feedback-row > strong,.archive-feedback-row > p { flex:1; min-width:0; margin:0; font-size:14px; overflow-wrap:anywhere; }
.archive-feedback-row > p { font-size:13px; line-height:1.5; }
.archive-feedback-row output { flex:none; color:var(--v12-text-secondary); font-size:13px; font-variant-numeric:tabular-nums; white-space:nowrap; }
.archive-action.stage3-button,.archive-dismiss.stage3-button { min-height:32px; border-radius:var(--v12-radius-control); font-size:13px; }
.archive-dismiss.stage3-button { width:32px; border:0; background:transparent; color:inherit; }
.archive-dismiss:hover { background:var(--v12-surface-secondary); }
.archive-dismiss svg { width:16px; height:16px; }
.archive-progress-track { height:5px; overflow:hidden; border-radius:5px; background:var(--v12-neutral-track); }
.archive-progress-track > span { display:block; height:100%; background:var(--v12-primary); }
.archive-detail { display:block; overflow:hidden; color:var(--v12-text-secondary); font-size:12px; white-space:nowrap; text-overflow:ellipsis; }
.archive-inline-error { margin:0; color:var(--v12-error-text); font-size:12px; overflow-wrap:anywhere; }
@media (max-width:1100px) {
  .archive-feedback { padding:10px 12px; gap:8px; }
  .archive-feedback-row { gap:8px; }
  .archive-feedback-row > strong,.archive-feedback-row output { font-size:12px; }
  .archive-action.stage3-button { padding-inline:8px; min-height:30px; font-size:12px; }
}
</style>
