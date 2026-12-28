<script setup>
import { computed, ref, watch } from 'vue';
import StudioIcon from '../StudioIcon.vue';
import MediaPreview from '../cover/MediaPreview.vue';
import { taskStatus } from '../home/task-presentation.mjs';
import { useToastFeedback } from '../feedback/useToastFeedback.mjs';

const props = defineProps({ task: Object, busy: Boolean, error: String, exporting: Boolean });
const emit = defineEmits(['back', 'open-folder', 'export', 'activate']);

const videoMetadata = ref({});
const title = computed(() => {
  const script = typeof props.task?.script === 'string' ? props.task.script.trim().slice(0, 24) : '';
  return props.task?.name || script || (props.task ? '未命名任务' : '任务预览');
});
const result = computed(() => props.task?.result || {});
const status = computed(() => taskStatus(props.task?.status, props.task?.kind));
const notice = computed(() => props.task?.kind === 'future' ? '此任务来自较新版本，当前只读，可查看和导出已有产物。' : props.task?.warning || '');
useToastFeedback(notice, { type: 'warning' });
const canExport = computed(() => !props.task?.loading && !!props.task?.capabilities?.export && !props.exporting);
const canActivate = computed(() => !props.task?.loading && props.task?.kind !== 'future' && !!props.task?.capabilities?.edit);
function aspectRatio(width, height) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) return '待解析';
  const divisor = (a, b) => b ? divisor(b, a % b) : a;
  const common = divisor(width, height);
  return `${width / common}:${height / common}`;
}
const metrics = computed(() => {
  if (!result.value.video) return [];
  const report = result.value.report || {};
  const seconds = report.output_seconds ?? videoMetadata.value.duration;
  const width = report.width || videoMetadata.value.width;
  const height = report.height || videoMetadata.value.height;
  return [
    { icon: 'timer', label: '时长', value: Number.isFinite(seconds) && seconds > 0 ? `${seconds.toFixed(1)} 秒` : '待解析' },
    { icon: 'aspect', label: '比例', value: typeof report.aspect === 'string' && report.aspect ? report.aspect : aspectRatio(width, height) },
    { icon: 'speed', label: '画面倍率', value: Number.isFinite(report.speed) && report.speed > 0 ? `${report.speed.toFixed(2)} 倍` : '未知' },
    { icon: 'hd', label: '分辨率', value: width && height ? `${width} × ${height}` : '待解析' },
  ];
});

watch(() => result.value.video, () => { videoMetadata.value = {}; });

function readMetadata({ target }) {
  videoMetadata.value = { duration: target.duration, width: target.videoWidth, height: target.videoHeight };
}

function exportTask() {
  if (!canExport.value || !result.value.video) return;
  emit('export', { taskId: props.task.id, kind: 'bundle' });
}
</script>

<template>
  <section class="stage3-page stage3-read-only" aria-label="任务预览">
    <header class="stage3-toolbar">
      <div class="stage3-toolbar-title">
        <button type="button" class="stage3-button back" aria-label="返回上一页" @click="$emit('back')"><StudioIcon name="arrowleft" :size="18"/></button>
        <h1 :title="title">{{ title }}</h1>
        <span v-if="task?.kind==='future'" class="stage3-pill">只读</span>
        <span v-else-if="!result.video && status" class="stage3-pill" :class="{error:status.tone==='error'}">{{ status.text }}</span>
      </div>
      <div v-if="task" class="stage3-actions">
        <slot name="actions"/>
        <button v-if="task.capabilities?.openFolder" type="button" class="stage3-button icon" aria-label="打开归档目录" title="打开归档目录" @click="$emit('open-folder', task.id)"><StudioIcon name="folder" :size="18"/></button>
        <button v-if="canActivate" type="button" class="stage3-button" :disabled="busy || exporting" @click="$emit('activate', task.id)"><StudioIcon name="edit" :size="18"/>{{ result.video ? '继续编辑' : '继续制作' }}</button>
        <button v-if="task.capabilities?.export && result.video" type="button" class="stage3-button primary" :disabled="exporting" @click="exportTask"><StudioIcon name="download" :size="18"/>{{ exporting ? '正在导出…' : '导出成片' }}</button>
      </div>
    </header>
    <slot name="feedback"/>

    <div v-if="task" class="stage3-workspace stage3-workspace-single">
      <MediaPreview :src="result.video" title="视频预览" :tag="result.video ? '成片' : undefined" :metrics="metrics" :missing="task.loading ? '正在读取任务…' : result.video ? '视频暂不可用' : '暂无成片'" @metadata="readMetadata"/>
    </div>
    <div v-else class="stage3-panel read-only-empty" role="status"><StudioIcon name="tasks" :size="32"/><span>{{ error ? '任务暂时无法读取' : '正在读取任务…' }}</span></div>
  </section>
</template>

<style scoped>
.stage3-read-only { margin:0; padding:0; border:0; background:transparent; }
.stage3-read-only .stage3-toolbar { padding:0; border:0; background:transparent; }
.stage3-read-only .stage3-toolbar-title .back { flex:none; }
.stage3-read-only .stage3-actions { flex:none; }
.read-only-feedback { margin:0; overflow-wrap:anywhere; }
.read-only-empty { flex:1; align-items:center; justify-content:center; color:var(--v12-text-secondary); }
@media (max-width:760px) {
  .stage3-read-only { overflow:auto; }
  .stage3-read-only .stage3-toolbar { flex-wrap:wrap; gap:8px; }
  .stage3-read-only .stage3-actions { flex-wrap:wrap; }
  .stage3-read-only .stage3-workspace { grid-template-columns:minmax(0,1fr); grid-auto-rows:minmax(290px,1fr); }
}
</style>
