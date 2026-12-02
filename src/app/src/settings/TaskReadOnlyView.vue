<script setup>
import { computed, ref, useId, watch } from 'vue';
import StudioIcon from '../StudioIcon.vue';
import MediaPreview from '../cover/MediaPreview.vue';
import { taskStatus } from '../home/task-presentation.mjs';
import { useToastFeedback } from '../feedback/useToastFeedback.mjs';

const props = defineProps({ task: Object, busy: Boolean, error: String, exporting: Boolean });
const emit = defineEmits(['back', 'open-folder', 'export', 'activate', 'edit-cover']);

const platforms = [
  { id: 'xiaohongshu', name: '小红书' },
  { id: 'douyin', name: '抖音' },
  { id: 'shipinhao', name: '视频号' },
];
const baseId = useId();
const activePlatform = ref('');
const failedCover = ref('');
const videoMetadata = ref({});
const platformData = computed(() => props.task?.platforms?.data || {});
const options = computed(() => platforms.filter(platform => platformData.value[platform.id]));
const currentPlatform = computed(() => options.value.find(platform => platform.id === activePlatform.value));
const coverUrl = computed(() => platformData.value[activePlatform.value]?.coverUrl || '');
const displayCover = computed(() => coverUrl.value && coverUrl.value !== failedCover.value);
const hasCovers = computed(() => options.value.some(platform => platformData.value[platform.id]?.coverUrl));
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
const coverSpec = computed(() => activePlatform.value === 'xiaohongshu' ? '3:4（竖版） · 1080 × 1440' : '9:16（竖版） · 1080 × 1920');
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

watch([() => props.task?.id, options], ([id, list], [previousId] = []) => {
  if (id !== previousId || !list.some(platform => platform.id === activePlatform.value)) {
    activePlatform.value = list[0]?.id || '';
    failedCover.value = '';
  }
}, { immediate: true });
watch(() => result.value.video, () => { videoMetadata.value = {}; });

function readMetadata({ target }) {
  videoMetadata.value = { duration: target.duration, width: target.videoWidth, height: target.videoHeight };
}

function selectTabWithKey(event) {
  const count = options.value.length;
  const selected = options.value.findIndex(platform => platform.id === activePlatform.value);
  const indices = { ArrowRight: (selected + 1) % count, ArrowLeft: (selected + count - 1) % count, Home: 0, End: count - 1 };
  const next = options.value[indices[event.key]];
  if (!next) return;
  event.preventDefault();
  activePlatform.value = next.id;
  event.currentTarget.children[indices[event.key]]?.focus();
}

function exportTask(kind, platform) {
  if (!canExport.value) return;
  const request = { taskId: props.task.id, kind };
  if (platform) request.platform = platform;
  emit('export', request);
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
        <button v-if="task.capabilities?.export && (result.video || hasCovers)" type="button" class="stage3-button primary" :disabled="exporting" @click="exportTask(result.video ? 'bundle' : 'covers')"><StudioIcon name="download" :size="18"/>{{ exporting ? '正在导出…' : result.video ? (hasCovers ? '导出视频与封面' : '导出视频') : '导出全部封面' }}</button>
      </div>
    </header>
    <slot name="feedback"/>

    <div v-if="task" class="stage3-workspace">
      <MediaPreview :src="result.video" title="视频预览" :tag="result.video ? '成片' : undefined" :metrics="metrics" :missing="task.loading ? '正在读取任务…' : result.video ? '视频暂不可用' : '暂无成片'" @metadata="readMetadata"/>
      <section class="stage3-panel stage3-result-covers" aria-label="平台封面">
        <div class="stage3-panel-heading"><h2><StudioIcon name="image"/>平台封面</h2></div>
        <template v-if="currentPlatform">
          <div class="stage3-tabs" role="tablist" aria-label="平台封面" @keydown="selectTabWithKey">
            <button v-for="platform in options" :id="`${baseId}-${platform.id}`" :key="platform.id" type="button" role="tab" :tabindex="activePlatform === platform.id ? 0 : -1" :aria-selected="activePlatform === platform.id" :aria-controls="`${baseId}-cover`" :class="{ selected: activePlatform === platform.id }" @click="activePlatform = platform.id">{{ platform.name }}{{ !platformData[platform.id]?.coverUrl ? ' · 未生成' : '' }}</button>
          </div>
          <div :id="`${baseId}-cover`" class="stage3-cover-center" role="tabpanel" :aria-labelledby="`${baseId}-${activePlatform}`">
            <img v-if="displayCover" :key="coverUrl" class="stage3-saved-cover" :src="coverUrl" :alt="`${currentPlatform.name}封面`" @error="failedCover = $event.currentTarget.getAttribute('src')"/>
            <div v-else class="stage3-empty-cover"><StudioIcon name="image"/><strong>{{ coverUrl ? '封面暂不可用' : '封面尚未生成' }}</strong></div>
          </div>
          <div class="stage3-cover-meta"><span>{{ currentPlatform.name }}封面</span><span>{{ coverSpec }}</span></div>
          <div v-if="task.capabilities?.export" class="stage3-footer centered">
            <button v-if="canActivate" type="button" class="stage3-button primary" :disabled="busy || exporting" @click="$emit('edit-cover', { taskId: task.id, platform: activePlatform })"><StudioIcon name="edit" :size="18"/>编辑封面</button>
            <button type="button" class="stage3-button" :disabled="!canExport || !coverUrl" @click="exportTask('cover', activePlatform)"><StudioIcon name="download" :size="18"/>导出当前封面</button>
          </div>
        </template>
        <div v-else class="stage3-empty-cover"><StudioIcon name="image"/><strong>暂无平台封面</strong></div>
      </section>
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
