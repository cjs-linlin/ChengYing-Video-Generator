<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Back, CopyDocument, MoreFilled, Right, Scissor, VideoPause, RefreshLeft, RefreshRight, Loading } from '@element-plus/icons-vue';
import StudioIcon from '../StudioIcon.vue';
import { voiceLabel } from '../voice-label.js';
import StageInlineEdit from './StageInlineEdit.vue';
import ProductionAudioPlayer from './ProductionAudioPlayer.vue';
import ProductionTransitions from './ProductionTransitions.vue';
import { cloneProject, copySource, formatClock, formatSeconds, indexedValue, MAX_STAGES, newStage, pasteSource, projectError, projectMetrics, stageMetrics } from './stage-model.mjs';
import './stage-editor.css';
import { subtitleBoxPreviewStyle, subtitleMaskPreviewStyle, bottomSubtitleMaskPreset } from '../subtitle-mask.mjs';
import { subtitlePreviewFrame, subtitlePresentationCues } from './subtitle-preview.mjs';
import { captionCharLimit, stageTagTop } from './subtitle-presentation.mjs';
import { VOICE_SPEEDS, MUSIC_SPEEDS } from '../audio-options.mjs';

const props = defineProps({
  project: { type: Object, required: true }, settings: { type: Object, required: true }, selectedStageId: { type: String, default: '' },
  sources: { type: [Object, Map], default: () => ({}) }, narrations: { type: [Object, Map], default: () => ({}) },
  locked: Boolean, voiceOptions: { type: Array, default: () => [] }, canUndo: Boolean, canRedo: Boolean,
  templates: { type: Array, default: () => [] }, defaultTemplateId: { type: String, default: '' }, appliedTemplateRef: { type: [Object, String], default: null },
  projectName: { type: String, default: '未命名视频项目' },
  subtitleMaskImageUrl: { type: String, default: '' },
  productionPreview:Object, productionTimeline:Object, musicOptions:{type:Array,default:()=>[]},musicName:String,musicId:String,
});
const emit = defineEmits(['update:project', 'update:settings', 'update:selectedStageId', 'select-video', 'paste-video', 'prepare', 'audition', 'split-request', 'undo', 'redo', 'error', 'source-preview-error', 'apply-template', 'manage-library', 'next', 'rename-project','preview-audio','preview-boundary','stop-preview','select-music','import-music']);
const boundaryUrl=computed(()=>props.productionPreview?.status==='ready' ? props.productionPreview.videoUrl : '');
const transitionPlayer=ref(null);
function productionAudition(mode){stopPlayback();emit('preview-audio',{mode,scope:'full',basis:'sample'});}
function previewBoundary(value){stopPlayback();emit('preview-boundary',value);}
watch(()=>props.productionPreview?.status,()=>{if(props.productionPreview?.status==='preparing'){stopPlayback();transitionPlayer.value?.pause();}});
watch(boundaryUrl,async url=>{if(url){stopPlayback();await nextTick();transitionPlayer.value?.play().catch(()=>{});}});
const selected = computed(() => props.project.stages.find(stage => stage.id === props.selectedStageId) || props.project.stages[0]);
const currentNarration = computed(() => narrationFor(selected.value.id));
const currentSource = computed(() => sourceFor(selected.value));
const currentMetrics = computed(() => stageMetrics(selected.value, currentNarration.value));
const metrics = computed(() => projectMetrics(props.project, props.narrations));
const rows = computed(() => new Map(metrics.value.rows.map(row => [row.id, row])));
const preparedCount = computed(() => props.project.stages.filter(stage => narrationFor(stage.id).status === 'ready').length);
const missing = computed(() => props.project.stages.find(stage => !stage.source || !sourceFor(stage) || !stage.text.trim() || (props.project.showTags && !stage.label.trim())));
const abnormal = computed(() => metrics.value.rows.filter(row => row.abnormal));
const selectedIndex = computed(() => props.project.stages.findIndex(stage => stage.id === selected.value.id));
const appliedId = computed(() => typeof props.appliedTemplateRef === 'string' ? props.appliedTemplateRef : props.appliedTemplateRef?.id || '');
const timeline = ref(null), viewport = ref(null), video = ref(null), audio = ref(null);
const copied = ref(null), audioStageId = ref(''), audioPlaying = ref(false), videoPlaying = ref(false), playbackSample = ref(0), videoSeconds = ref(0);
const clockMode = ref('idle'), mediaCanvas = ref(null), stageTag = ref(null);
const tagBounds = ref({ width: 0, height: 0, boxHeight: 0 });
const sourceDisplay = ref(null);
let resizeObserver, animationFrame = 0;
const waitingStageId = ref(''), continuous = ref(false);
let videoIntent = false, playbackGeneration = 0, syncVideoRate = false, requestedStageId = '';
const SOURCE_MIME = 'application/x-studio-stage-source+json';
const siliconVoices = ['alex','benjamin','charles','david','anna','bella','claire','diana'].map(id => ({id}));
const voices = computed(() => {
  const options = props.settings.tts?.provider === 'connection' ? siliconVoices : props.voiceOptions;
  return options.some(item => (typeof item === 'string' ? item : item.id) === props.settings.voice) ? options : [{ id: props.settings.voice || 'zh-CN-XiaoxiaoNeural' }, ...options];
});
const stageVoiceLabel = item => props.settings.tts?.provider === 'connection' ? ({alex:'沉稳男声',benjamin:'低沉男声',charles:'磁性男声',david:'欢快男声',anna:'沉稳女声',bella:'激情女声',claire:'温柔女声',diana:'欢快女声'}[item.id] || item.id) : voiceLabel(item);
const audioDuration = computed(() => currentMetrics.value.seconds || 0);
const previewAspect = computed(() => {
  const [width, height] = (props.settings.videoAspect || '9:16').split(':').map(Number);
  return width > 0 && height > 0 ? width / height : 9 / 16;
});
// Segmentation is memoized independently from the per-animation-frame clock.
const captionCues = computed(() => subtitlePresentationCues({ text: selected.value.text, narration: currentNarration.value,
  fallbackSampleCount: Math.round((currentMetrics.value.sourceSeconds || 0) * 48000), limit: captionCharLimit(previewAspect.value, props.settings.subtitleSize || 14) }));
const subtitleFrame = computed(() => {
  const sourceSeconds = currentMetrics.value.sourceSeconds || 0;
  const relative = Math.max(0, videoSeconds.value - (selected.value.source?.inSeconds || 0));
  const count = currentNarration.value.status === 'ready' ? currentNarration.value.sampleCount : Math.round(sourceSeconds * 48000);
  const sample = clockMode.value === 'narration' ? playbackSample.value : sourceSeconds > 0 ? Math.round(relative / sourceSeconds * count) : 0;
  return subtitlePreviewFrame({ text: selected.value.text, narration: currentNarration.value, sample,
    started: clockMode.value !== 'idle', fallbackSampleCount: Math.round(sourceSeconds * 48000),
    limit: captionCharLimit(previewAspect.value, props.settings.subtitleSize || 14), presentationCues: captionCues.value });
});
const subtitlePreview = computed(() => subtitleFrame.value.text);
const tagStyle = computed(() => ({ top: tagBounds.value.height ? stageTagTop({ ...tagBounds.value,
  sourceWidth: sourceDisplay.value?.width || currentSource.value?.width, sourceHeight: sourceDisplay.value?.height || currentSource.value?.height }) + 'px' : '14%' }));
function sourceMetadata() { sourceDisplay.value = { width: video.value?.videoWidth, height: video.value?.videoHeight }; seekAndPlayVideo(); }
function measureTag() {
  const rect = mediaCanvas.value?.getBoundingClientRect(); if (!rect) return;
  const next = { width: rect.width, height: rect.height, boxHeight: stageTag.value?.getBoundingClientRect().height || 0 };
  if (Object.keys(next).some(key => Math.abs(next[key] - tagBounds.value[key]) > .01)) tagBounds.value = next;
}
function observeTag() { resizeObserver?.disconnect(); for (const node of [mediaCanvas.value, stageTag.value]) if (node) resizeObserver?.observe(node); measureTag(); }
onMounted(() => { resizeObserver = new ResizeObserver(measureTag); observeTag(); });
watch([mediaCanvas, stageTag], observeTag, { flush: 'post' });
function frameClock() {
  animationFrame = 0;
  if (audioPlaying.value && audioStageId.value === selected.value.id && audio.value) playbackSample.value = Math.min(currentNarration.value.sampleCount || 0, Math.max(0, Math.floor(audio.value.currentTime * 48000)));
  else if (videoPlaying.value) videoTimeUpdate();
  if (audioPlaying.value || videoPlaying.value) animationFrame = requestAnimationFrame(frameClock);
}
watch([audioPlaying, videoPlaying], () => { cancelAnimationFrame(animationFrame); animationFrame = 0; if (audioPlaying.value || videoPlaying.value) animationFrame = requestAnimationFrame(frameClock); });
const subtitleStyle = computed(() => subtitleBoxPreviewStyle({ size: props.settings.subtitleSize, position: props.settings.subtitlePosition,
  font: props.settings.subtitleFont, color: props.settings.subtitleColor }));
const maskStyle = computed(() => {
  const mask = props.settings.subtitleMaskStyle;
  return subtitleMaskPreviewStyle({ size: props.settings.subtitleSize, position: props.settings.subtitlePosition,
    ...mask, imageUrl: props.subtitleMaskImageUrl, enabled: props.settings.subtitleMask, legacy: mask === null });
});
const splitEnabled = computed(() => currentNarration.value.status === 'ready' && currentNarration.value.splitPoints?.length > 0 && props.project.stages.length < MAX_STAGES);
const narrationClock = computed(() => audioStageId.value === selected.value.id ? playbackSample.value / 48000 : 0);

function narrationFor(id) { return indexedValue(props.narrations, id) || { status: props.project.stages.find(stage => stage.id === id)?.text.trim() ? 'stale' : 'empty' }; }
function sourceFor(stage) { return stage?.source ? indexedValue(props.sources, stage.source.token) || null : null; }
function metricFor(id) { return rows.value.get(id) || {}; }
function report(message) { emit('error', message); }
function updateProject(next, selectedId) {
  if (props.locked) return;
  const error = projectError(next); if (error) { report(error); return; }
  emit('update:project', next);
  if (selectedId) emit('update:selectedStageId', selectedId);
}
function updateStage(id, field, value) {
  const next = cloneProject(props.project), stage = next.stages.find(item => item.id === id);
  if (stage) { stage[field] = value; updateProject(next); }
}
function updateSetting(key, value) { if (!props.locked) emit('update:settings', { ...props.settings, [key]: value }); }
function updateProjectSetting(key, value) { const next = cloneProject(props.project); next[key] = value; updateProject(next); }
function selectStage(id) {
  if (props.locked) return;
  if (id !== selected.value.id) stopPlayback();
  emit('update:selectedStageId', id);
}
function selectStageTitle(id) { selectStage(id); nextTick(() => timeline.value?.focus({ preventScroll: true })); }
function addStage() {
  if (props.locked || props.project.stages.length >= MAX_STAGES) return;
  const next = cloneProject(props.project), stage = newStage(); next.stages.splice(selectedIndex.value + 1, 0, stage);
  updateProject(next, stage.id);
  nextTick(() => viewport.value?.querySelector(`[data-stage-id="${stage.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
}
function deleteStage() {
  if (props.locked || props.project.stages.length <= 1) return;
  stopPlayback();
  const next = cloneProject(props.project); next.stages.splice(selectedIndex.value, 1);
  updateProject(next, next.stages[Math.min(selectedIndex.value, next.stages.length - 1)].id);
}
function copyVideo(id = selected.value.id) {
  const stage = props.project.stages.find(item => item.id === id);
  if (!stage?.source) { report('当前阶段还没有视频。'); return false; }
  copied.value = copySource(stage.source); return true;
}
function validSource(source) {
  const descriptor = source?.token && indexedValue(props.sources, source.token);
  return !!descriptor && Number.isFinite(source.inSeconds) && Number.isFinite(source.outSeconds) && source.inSeconds >= 0 && source.outSeconds > source.inSeconds && Number.isFinite(descriptor.duration) && source.outSeconds <= descriptor.duration + .000001;
}
function pasteVideo(id = selected.value.id, source = copied.value) {
  if (props.locked) return;
  if (!validSource(source)) { report('请先复制当前工程内的视频片段。'); return; }
  if (id === selected.value.id) stopPlayback();
  updateProject(pasteSource(props.project, id, source));
}
function pasteOrChoose(stage) {
  if (props.locked) return;
  selectStage(stage.id);
  if (validSource(copied.value)) pasteVideo(stage.id);
  else emit('paste-video', { stageId: stage.id, chooseIfEmpty: true });
}
function isTextTarget(target) { return !!target?.closest?.('input,textarea,[contenteditable="true"],.el-select'); }
function copyEvent(event) {
  if (props.locked || isTextTarget(event.target) || !timeline.value?.contains(document.activeElement)) return;
  if (!copyVideo()) return;
  event.clipboardData?.setData(SOURCE_MIME, JSON.stringify(copied.value)); event.clipboardData?.setData('text/plain', '视频片段'); event.preventDefault();
}
function pasteEvent(event) {
  if (props.locked || isTextTarget(event.target) || !timeline.value?.contains(document.activeElement)) return;
  const file = [...(event.clipboardData?.files || [])].find(file => /\.(mp4|mov|mkv|avi|webm|m4v)$/i.test(file.name));
  if (file) { event.preventDefault(); emit('paste-video', { stageId: selected.value.id, file }); return; }
  const raw = event.clipboardData?.getData(SOURCE_MIME);
  if (!raw) { event.preventDefault(); if (validSource(copied.value)) pasteVideo(); else emit('paste-video', { stageId: selected.value.id }); return; }
  let source; try { source = JSON.parse(raw); } catch { return; }
  if (!validSource(source)) return;
  event.preventDefault(); pasteVideo(selected.value.id, source);
}
function timelineKey(event) {
  if (props.locked || isTextTarget(event.target) || !(event.ctrlKey || event.metaKey)) return;
  if (event.key.toLowerCase() === 'z') { event.preventDefault(); stopPlayback(); emit(event.shiftKey ? 'redo' : 'undo'); }
  else if (event.key.toLowerCase() === 'y') { event.preventDefault(); stopPlayback(); emit('redo'); }
}
function videoCommand(command, id) {
  if (props.locked) return;
  if (command === 'replace') emit('select-video', { stageId: id });
  if (command === 'copy') copyVideo(id);
  if (command === 'paste') { if (validSource(copied.value)) pasteVideo(id); else emit('paste-video', { stageId: id }); }
}
function scrollTimeline(direction) { viewport.value?.scrollBy({ left: direction * Math.max(164, viewport.value.clientWidth * .65), behavior: 'auto' }); }
function wheelTimeline(event) {
  if (props.project.stages.length <= 6 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
  viewport.value.scrollLeft += event.deltaY; event.preventDefault();
}
function stopPlayback() {
  playbackGeneration++; waitingStageId.value = ''; continuous.value = false; videoIntent = false; requestedStageId = '';
  audio.value?.pause(); video.value?.pause(); audioPlaying.value = false; videoPlaying.value = false;
}
async function playSource(stage) {
  if (props.locked) return;
  emit('stop-preview');
  stopPlayback(); requestedStageId = stage.id; emit('update:selectedStageId', stage.id);
  if (!stage.source || !sourceFor(stage)?.url) { pasteOrChoose(stage); return; }
  clockMode.value = 'source'; videoIntent = true; await nextTick();
  if (video.value?.readyState >= 1) seekAndPlayVideo();
}
async function seekAndPlayVideo() {
  const node = video.value, stage = selected.value;
  if (!node || !stage.source) return;
  if (audioPlaying.value && audioStageId.value === stage.id) { syncVideoFromAudio(true); return; }
  node.currentTime = stage.source.inSeconds; videoSeconds.value = stage.source.inSeconds;
  if (!videoIntent) return;
  node.playbackRate = 1;
  try { await node.play(); } catch { if (videoIntent) report('视频暂时无法播放，请检查原文件。'); }
}
function videoTimeUpdate() {
  if (!video.value || !selected.value.source) return;
  videoSeconds.value = video.value.currentTime;
  if (!audioPlaying.value && video.value.currentTime >= selected.value.source.outSeconds) { video.value.pause(); videoIntent = false; }
}
async function toggleVideo() {
  if (props.locked || !selected.value.source) return;
  if (audioPlaying.value) { stopPlayback(); return; }
  if (video.value && !video.value.paused) { video.value.pause(); videoIntent = false; }
  else if (video.value?.readyState >= 1) {
    emit('stop-preview'); clockMode.value = 'source'; videoIntent = true;
    video.value.playbackRate = 1;
    if (video.value.currentTime >= selected.value.source.outSeconds) video.value.currentTime = selected.value.source.inSeconds;
    try { await video.value.play(); } catch { report('视频暂时无法播放，请检查原文件。'); }
  } else await playSource(selected.value);
}
function seekSource(event) {
  if (!video.value || !selected.value.source || props.locked) return;
  stopPlayback(); clockMode.value = 'source'; video.value.currentTime = Number(event.target.value); videoSeconds.value = Number(event.target.value);
}
async function auditionStage(id = selected.value.id, sequential = false) {
  if (props.locked) return;
  emit('stop-preview');
  if (audioPlaying.value && audioStageId.value === id && !sequential) { stopPlayback(); return; }
  stopPlayback(); continuous.value = sequential; requestedStageId = id; const requestGeneration = playbackGeneration; emit('update:selectedStageId', id);
  await nextTick();
  if (props.locked || requestedStageId !== id || requestGeneration !== playbackGeneration) return;
  const stage = props.project.stages.find(item => item.id === id);
  if (!stage?.text.trim()) { report('请先填写本段口播。'); continuous.value = false; waitingStageId.value = ''; return; }
  const narration = narrationFor(id);
  if (narration.status !== 'ready' || !narration.audioUrl) { waitingStageId.value = id; emit('audition', { stageId: id }); return; }
  await startAudio(id);
}
async function startAudio(id) {
  if (props.locked || selected.value.id !== id || requestedStageId !== id) return;
  const narration = narrationFor(id), generation = ++playbackGeneration;
  if (narration.status !== 'ready' || !narration.audioUrl) return;
  waitingStageId.value = ''; audioStageId.value = id; playbackSample.value = 0; clockMode.value = 'narration';
  await nextTick();
  const node = audio.value; if (!node || generation !== playbackGeneration) return;
  node.src = narration.audioUrl;
  try {
    node.currentTime = 0; await node.play();
    if (generation !== playbackGeneration || props.locked) return;
    audioPlaying.value = true; syncVideoFromAudio(true);
  } catch { if (generation === playbackGeneration) { continuous.value = false; report('本段音频暂时无法播放，请重试。'); } }
}
function syncVideoFromAudio(start = false) {
  const stage = selected.value, node = video.value, narration = narrationFor(stage.id);
  if (!audio.value || audioStageId.value !== stage.id) return;
  playbackSample.value = Math.min(narration.sampleCount || 0, Math.max(0, Math.floor(audio.value.currentTime * 48000)));
  if (!node || !stage.source || node.readyState < 1) return;
  const speed = stageMetrics(stage, narration).speed; if (speed === null) return;
  const target = Math.min(stage.source.outSeconds, stage.source.inSeconds + audio.value.currentTime * speed);
  if (start) {
    syncVideoRate = false;
    try { node.playbackRate = speed; syncVideoRate = node.playbackRate === speed; } catch { /* Unsupported native rates follow the actual PCM clock by seeking. */ }
    node.currentTime = target;
    if (syncVideoRate) node.play().catch(() => { syncVideoRate = false; });
  } else if (!syncVideoRate || Math.abs(node.currentTime - target) > .18) node.currentTime = target;
}
function audioTimeUpdate() { if (audioStageId.value === selected.value.id) syncVideoFromAudio(); }
async function audioEnded() {
  audioPlaying.value = false; video.value?.pause();
  if (currentNarration.value.sampleCount) playbackSample.value = currentNarration.value.sampleCount;
  if (!continuous.value || props.locked) return;
  const next = props.project.stages[selectedIndex.value + 1];
  if (next) await auditionStage(next.id, true); else continuous.value = false;
}
function seekNarration(event) {
  if (!audio.value || audioStageId.value !== selected.value.id || props.locked) return;
  emit('stop-preview');
  clockMode.value = 'narration'; audio.value.currentTime = Number(event.target.value) / 48000; syncVideoFromAudio(true);
  if (!audioPlaying.value) video.value?.pause();
}
function splitStage() {
  if (props.locked || !splitEnabled.value) return;
  const sample = audioStageId.value === selected.value.id ? Math.min(currentNarration.value.sampleCount, Math.floor((audio.value?.currentTime || 0) * 48000)) : 0;
  stopPlayback(); emit('split-request', { stageId: selected.value.id, playbackSample: sample });
}
function statusLabel(narration) {
  return ({ empty: '未填口播', stale: '待更新', queued: '排队中', preparing: '准备中', failed: '准备失败', ready: narration.cacheHit ? '缓存复用' : '已就绪' })[narration.status] || '待更新';
}
watch(() => props.locked, locked => { if (locked) stopPlayback(); });
watch(() => [selected.value.id, selected.value.text, props.settings.voice, props.settings.rate, JSON.stringify(props.settings.tts)], (value, old) => {
  const sameStageEdited = value[0] === old[0] && value[1] !== old[1];
  const voiceEdited = value.slice(2).some((item, index) => item !== old[index + 2]);
  const unrequestedSelection = value[0] !== old[0] && value[0] !== requestedStageId;
  if (sameStageEdited || voiceEdited || unrequestedSelection) { stopPlayback(); clockMode.value = 'idle'; audioStageId.value = ''; playbackSample.value = 0; if(unrequestedSelection&&props.productionPreview?.basis!=='sample')emit('stop-preview'); }
});
watch(() => [waitingStageId.value, narrationFor(waitingStageId.value).status, narrationFor(waitingStageId.value).audioUrl], ([id, status]) => {
  if (!id || props.locked) return;
  if (status === 'ready') startAudio(id);
  else if (status === 'failed' || status === 'empty') { waitingStageId.value = ''; continuous.value = false; }
});
watch(() => [selected.value.id, JSON.stringify(selected.value.source)], (value, old) => {
  videoSeconds.value = selected.value.source?.inSeconds || 0;
  if (value[0] === old[0] && value[1] !== old[1]) stopPlayback();
});
watch(() => currentSource.value?.url, () => { sourceDisplay.value = null; }, { flush: 'sync' });
watch(() => [currentNarration.value.status, currentNarration.value.key, currentNarration.value.audioUrl], (value, old) => {
  if (audioPlaying.value && (value[0] !== 'ready' || value[1] !== old[1] || value[2] !== old[2])) stopPlayback();
});
onBeforeUnmount(() => { stopPlayback(); cancelAnimationFrame(animationFrame); resizeObserver?.disconnect(); });
defineExpose({ stopPlayback });
</script>

<template>
  <div class="stage5-editor" data-testid="stage-editor">
    <div class="stage5-page-toolbar"><h1><StageInlineEdit :model-value="projectName" label="项目名称" placeholder="未命名视频项目" :disabled="locked" @save="emit('rename-project', $event.trim())" /></h1>
      <div class="stage5-toolbar-tools">
      <el-select id="stage5-template" aria-label="成套模板" class="stage5-template" popper-class="stage5-floating library-floating" :model-value="appliedId" :disabled="locked" placeholder="成套模板" @change="emit('apply-template', $event)">
        <el-option v-for="item in templates" :key="item.id" :value="item.id" :label="item.name + (item.id === defaultTemplateId ? '（默认）' : '') + (item.unavailableReason ? '（配音未接入）' : (item.missingAssets?.length || item.invalidAssets?.length) ? '（素材不可用）' : '')" :disabled="!!(item.unavailableReason || item.missingAssets?.length || item.invalidAssets?.length)" />
      </el-select>
      <button type="button" class="stage5-icon-button" title="管理模板" aria-label="管理模板" :disabled="locked" @click="emit('manage-library', 'template')"><StudioIcon name="library" :size="18" /></button>
      <button type="button" class="stage5-icon-button" title="背景音乐" aria-label="背景音乐" :disabled="locked" @click="emit('manage-library', 'music')"><StudioIcon name="music" :size="18" /></button>
      </div><button type="button" class="stage5-button stage5-primary stage5-next" :disabled="locked" @click="stopPlayback(); emit('next')">下一步<el-icon><Right /></el-icon></button>
    </div>
    <div class="stage5-workspace">
      <div class="stage5-preview-area">
        <div class="stage5-phone">
          <div class="stage5-phone-screen">
            <div class="stage5-phone-media-viewport">
              <div ref="mediaCanvas" class="stage5-media-canvas" :style="{ '--stage5-aspect': previewAspect }">
            <video v-if="boundaryUrl" ref="transitionPlayer" class="stage6-boundary-player" :src="boundaryUrl" controls playsinline preload="metadata" aria-label="真实转场预览" @error="emit('error','转场预览暂不可用，请重试。')"/><video v-else-if="currentSource?.url" :key="currentSource.url" ref="video" :src="currentSource.url" muted playsinline preload="metadata" @loadedmetadata="sourceMetadata" @timeupdate="videoTimeUpdate" @play="videoPlaying = true" @pause="videoPlaying = false" @ended="videoPlaying = false" @error="emit('source-preview-error', { token: currentSource.token, url: $event.currentTarget.currentSrc || $event.currentTarget.src })" />
            <button v-else type="button" class="stage5-empty-player" :disabled="locked" @click="emit('select-video', { stageId: selected.id })"><StudioIcon name="video" :size="30" /><span>选择本段视频</span></button>
            <div v-if="!boundaryUrl && project.showTags && selected.label" ref="stageTag" class="stage5-phone-tag" :style="tagStyle">{{ selected.label }}</div>
            <div v-if="!boundaryUrl && settings.subtitle && subtitlePreview" class="stage5-phone-subtitle" :style="subtitleStyle"><span v-if="settings.subtitleMask" class="stage5-subtitle-band" :style="maskStyle" aria-hidden="true" /><span class="stage5-subtitle-words" :style="{ opacity: subtitleFrame.opacity }">{{ subtitlePreview }}</span></div>
              </div>
            </div>
            <div v-if="boundaryUrl" class="stage5-phone-controls"><button type="button" class="stage5-text-button" @click="emit('stop-preview')">返回本段</button><span>转场预览</span></div><div v-else class="stage5-phone-controls">
              <input v-if="selected.source" aria-label="本段视频播放位置" type="range" :min="selected.source.inSeconds" :max="selected.source.outSeconds" :value="videoSeconds" step=".01" :disabled="locked || audioPlaying" @input="seekSource" />
              <div><button type="button" :aria-label="videoPlaying || audioPlaying ? '暂停预览' : '播放本段视频'" :disabled="locked || !currentSource" @click="toggleVideo"><el-icon v-if="videoPlaying || audioPlaying"><VideoPause /></el-icon><StudioIcon v-else name="play" :size="14" /></button><span>{{ formatClock(Math.max(0, videoSeconds - (selected.source?.inSeconds || 0))) }} / {{ formatClock(currentMetrics.sourceSeconds) }}</span><span>{{ selectedIndex + 1 }}/{{ project.stages.length }}</span></div>
            </div>
          </div>
        </div>
      </div>
      <section class="stage5-panel stage5-voice-panel">
        <div class="stage5-panel-title"><h2><StudioIcon name="mic" :size="20" />配音与背景音乐</h2><button type="button" class="stage5-icon-button" title="配音配置" aria-label="配音配置" :disabled="locked" @click="emit('manage-library', 'voice')"><StudioIcon name="settings" :size="18" /></button></div>
        <div class="stage5-panel-scroll">
          <label class="stage5-field"><span>音色</span><el-select popper-class="stage5-floating library-floating" :model-value="settings.voice" :disabled="locked" filterable :allow-create="settings.tts?.provider === 'connection'" @change="updateSetting('voice', $event)"><el-option v-for="item in voices" :key="typeof item === 'string' ? item : item.id" :value="typeof item === 'string' ? item : item.id" :label="stageVoiceLabel(item)" /></el-select></label>
          <label class="stage5-field"><span>语速</span><el-select aria-label="配音语速" popper-class="stage5-floating library-floating" :model-value="settings.rate" :disabled="locked" @change="updateSetting('rate', $event)"><el-option v-for="value in VOICE_SPEEDS" :key="value" :label="value === 1 ? '标准 · 1.00×' : value.toFixed(2) + '×'" :value="value" /></el-select></label>
          <label v-if="settings.tts?.provider !== 'connection'" class="stage5-field"><span>音调</span><el-select aria-label="配音音调" popper-class="stage5-floating library-floating" :model-value="settings.tts?.pitch || 0" :disabled="locked" @change="updateSetting('tts', { provider:'edge', pitch:$event })"><el-option v-for="value in 21" :key="value" :label="value === 11 ? '标准 · 0Hz' : (value > 11 ? '+' : '') + (value - 11) + 'Hz'" :value="value - 11" /></el-select></label>
          <div class="stage6-gain"><span>配音音量</span><el-slider aria-label="配音音量" :model-value="settings.voiceVolume ?? 1" :min="0" :max="5" :step=".05" :disabled="locked" @update:model-value="updateSetting('voiceVolume',$event)"/><small>{{Math.round((settings.voiceVolume ?? 1)*100)}}%</small><button type="button" class="stage5-icon-button" aria-label="试听当前配音" :disabled="locked" @click="productionAudition('voice')"><StudioIcon name="volume" :size="15"/></button></div>
          <label class="stage5-field"><span>背景音乐</span><div class="stage6-music-choice"><el-select aria-label="背景音乐选择" popper-class="stage5-floating library-floating" :model-value="musicId || '__none__'" :disabled="locked" @change="emit('select-music',$event)"><el-option label="无背景音乐" value="__none__"/><el-option v-if="musicId==='__current__'" :label="musicName" value="__current__" disabled/><el-option v-for="item in musicOptions" :key="item.id" :label="item.name" :value="item.id"/></el-select><button type="button" class="stage5-icon-button" aria-label="导入背景音乐" :disabled="locked" @click="emit('import-music')"><StudioIcon name="upload" :size="15"/></button><button type="button" class="stage5-icon-button" aria-label="管理背景音乐" :disabled="locked" @click="emit('manage-library','music')"><StudioIcon name="settings" :size="15"/></button></div></label>
          <label class="stage5-field"><span>音乐速度</span><el-select aria-label="音乐播放速度" popper-class="stage5-floating library-floating" :model-value="settings.musicSpeed" :disabled="locked||!settings.music" @change="updateSetting('musicSpeed', $event)"><el-option v-for="value in MUSIC_SPEEDS" :key="value" :label="value.toFixed(2)+'×'" :value="value"/></el-select></label>
          <div class="stage6-gain"><span>音乐音量</span><el-slider aria-label="背景音乐音量" :model-value="settings.volume" :min="0" :max="5" :step=".01" :disabled="locked||!settings.music" @update:model-value="updateSetting('volume',$event)"/><small>{{Math.round(settings.volume*100)}}%</small><button type="button" class="stage5-icon-button" aria-label="试听当前音乐" :disabled="locked||!settings.music" @click="productionAudition('music')"><StudioIcon name="volume" :size="15"/></button></div>
          <label class="stage5-field"><span>音乐淡出</span><el-select aria-label="音乐结尾淡出" popper-class="stage5-floating library-floating" :model-value="settings.musicFadeOut ?? 1.5" :disabled="locked||!settings.music" @change="updateSetting('musicFadeOut',$event)"><el-option v-for="n in [0,.5,1,1.5,2,3,5]" :key="n" :value="n" :label="n===0?'关闭':n+' 秒'"/></el-select></label>
          <div class="stage5-status"><span>第 {{ selectedIndex + 1 }} 段 · {{formatSeconds(currentMetrics.seconds)}}</span><span>{{ statusLabel(currentNarration) }}</span></div>
          <div v-if="currentNarration.status === 'failed'" class="stage5-note is-error"><span>{{ currentNarration.error || '本段准备失败，请重试。' }}</span><button type="button" class="stage5-text-button" :disabled="locked" @click="emit('prepare', { stageId: selected.id })">重试本段</button></div>
          <div v-if="currentMetrics.abnormal" class="stage5-note is-warning">第 {{ selectedIndex + 1 }} 段 {{ currentMetrics.speed.toFixed(2) }}×，超出 0.5–2.5×</div>
          <input v-if="currentNarration.status === 'ready' && audioStageId===selected.id" class="stage5-audio-scrub" aria-label="本段口播播放位置" type="range" :min="0" :max="currentNarration.sampleCount || 1" :value="playbackSample" step="1" :disabled="locked" @input="seekNarration" />
          <span v-if="currentNarration.status === 'ready' && audioStageId===selected.id" class="stage5-audio-clock">{{ formatClock(narrationClock) }} / {{ formatClock(currentMetrics.seconds) }}</span>
        </div>
        <div class="stage5-panel-bottom">
          <ProductionAudioPlayer :preview="productionPreview" @stop="emit('stop-preview')"/>
          <button type="button" class="stage5-button stage5-primary" :disabled="locked" title="使用“这是我的声音”与当前背景音乐同步试听" @click="productionAudition('mix')"><StudioIcon name="play" :size="16"/>同步试听</button>
          <div class="stage5-voice-actions stage6-voice-actions">
            <button type="button" class="stage5-text-button" :disabled="locked || !selected.text.trim() || ['queued','preparing'].includes(currentNarration.status)" @click="auditionStage()">{{ audioPlaying ? '暂停本段' : currentNarration.status === 'ready' ? '试听本段' : '准备本段' }}</button>
            <button type="button" class="stage5-text-button" :disabled="locked || !project.stages.some(stage => stage.text.trim())" @click="emit('prepare', { all: true })">更新配音 {{ preparedCount }}/{{ project.stages.length }}</button>
            <button type="button" class="stage5-text-button" :disabled="locked || !selected.text.trim()" @click="continuous ? stopPlayback() : auditionStage(selected.id, true)">{{ continuous ? '停止连播' : '连续试听' }}</button>
          </div>
        </div>
      </section>
      <div class="stage6-right-column"><section class="stage5-panel stage5-subtitle-panel">
        <div class="stage5-panel-title"><h2><StudioIcon name="subtitle" :size="20" />字幕与标签</h2><el-switch aria-label="显示字幕" :model-value="settings.subtitle" :disabled="locked" @update:model-value="updateSetting('subtitle', $event)" /></div>
        <div class="stage5-panel-scroll">
          <div class="stage5-style-tiles" aria-label="字幕样式"><button type="button" :class="{ active: settings.subtitleColor === 'white' && !settings.subtitleMask }" :aria-pressed="settings.subtitleColor === 'white' && !settings.subtitleMask" :disabled="locked || !settings.subtitle" @click="emit('update:settings', { ...settings, subtitleColor: 'white', subtitleMask: false })">极简白字<StudioIcon v-if="settings.subtitleColor === 'white' && !settings.subtitleMask" name="check" :size="12" /></button><button type="button" class="yellow" :class="{ active: settings.subtitleColor === 'yellow' && !settings.subtitleMask }" :aria-pressed="settings.subtitleColor === 'yellow' && !settings.subtitleMask" :disabled="locked || !settings.subtitle" @click="emit('update:settings', { ...settings, subtitleColor: 'yellow', subtitleMask: false })">醒目黄字<StudioIcon v-if="settings.subtitleColor === 'yellow' && !settings.subtitleMask" name="check" :size="12" /></button><button type="button" class="masked" :class="{ active: settings.subtitleMask }" :aria-pressed="settings.subtitleMask" :disabled="locked || !settings.subtitle" @click="emit('update:settings', { ...settings, ...bottomSubtitleMaskPreset() })">底部蒙版<StudioIcon v-if="settings.subtitleMask" name="check" :size="12" /></button></div>
          <label class="stage5-field"><span>字体</span><el-select popper-class="stage5-floating library-floating" :model-value="settings.subtitleFont" :disabled="locked || !settings.subtitle" @change="updateSetting('subtitleFont', $event)"><el-option label="微软雅黑" value="Microsoft YaHei" /><el-option label="黑体" value="SimHei" /><el-option label="宋体" value="SimSun" /></el-select></label>
          <label class="stage5-field"><span>字号</span><el-select popper-class="stage5-floating library-floating" :model-value="settings.subtitleSize" :disabled="locked || !settings.subtitle" @change="updateSetting('subtitleSize', $event)"><el-option v-for="value in [12,14,17,20,24,28,32]" :key="value" :label="String(value)" :value="value" /></el-select></label>
          <label class="stage5-field"><span>位置</span><el-select popper-class="stage5-floating library-floating" :model-value="settings.subtitlePosition" :disabled="locked || !settings.subtitle" @change="updateSetting('subtitlePosition', $event)"><el-option label="更低" value="low" /><el-option label="标准" value="bottom" /><el-option label="稍高" value="raised" /><el-option label="更高" value="higher" /></el-select></label>
          <div class="stage5-switch-row"><span>阶段标签</span><el-switch aria-label="显示阶段标签" :model-value="project.showTags" :disabled="locked" @update:model-value="updateProjectSetting('showTags', $event)" /></div>
          <label class="stage5-field"><span>画幅</span><el-select popper-class="stage5-floating library-floating" :model-value="settings.videoAspect" :disabled="locked" @change="updateSetting('videoAspect', $event)"><el-option v-for="aspect in ['9:16','16:9','4:3','1:1','3:4']" :key="aspect" :label="aspect" :value="aspect" /></el-select></label>
        </div>
        <div class="stage5-selection-summary"><span>{{ project.stages.length }} 个阶段</span><span>{{ metrics.totalSeconds === null ? '配音待计算' : '总长 ' + formatSeconds(metrics.totalSeconds) }}</span></div>
      </section>
      <ProductionTransitions :project="project" :selected-id="selected.id" :timeline="productionTimeline" :preview="productionPreview" :locked="locked" @change="emit('update:project',$event)" @select="emit('update:selectedStageId',$event)" @preview="previewBoundary" @stop="emit('stop-preview')"/>
      </div>
    </div>
    <section ref="timeline" class="stage5-panel stage5-timeline" tabindex="0" aria-label="阶段时间轴" @copy="copyEvent" @paste="pasteEvent" @keydown="timelineKey">
      <div class="stage5-timeline-toolbar">
        <button type="button" class="stage5-icon-button" aria-label="撤销" title="撤销 Ctrl+Z" :disabled="locked || !canUndo" @click="stopPlayback(); emit('undo')"><el-icon><RefreshLeft /></el-icon></button>
        <button type="button" class="stage5-icon-button" aria-label="重做" title="重做 Ctrl+Shift+Z" :disabled="locked || !canRedo" @click="stopPlayback(); emit('redo')"><el-icon><RefreshRight /></el-icon></button>
        <span class="stage5-tool-divider" />
        <button type="button" class="stage5-icon-button" aria-label="复制视频" title="复制视频 Ctrl+C" :disabled="locked || !selected.source" @click="copyVideo()"><el-icon><CopyDocument /></el-icon></button>
        <button type="button" class="stage5-icon-button" aria-label="粘贴视频" title="粘贴视频 Ctrl+V" :disabled="locked" @click="validSource(copied) ? pasteVideo() : emit('paste-video', { stageId: selected.id })"><StudioIcon name="swap" :size="17" /></button>
        <button type="button" class="stage5-icon-button" aria-label="按句界分割" title="按播放位置附近的真实句界分割" :disabled="locked || !splitEnabled" @click="splitStage"><el-icon><Scissor /></el-icon></button>
        <button type="button" class="stage5-icon-button" aria-label="删除阶段" title="删除当前阶段" :disabled="locked || project.stages.length <= 1" @click="deleteStage"><StudioIcon name="trash" :size="17" /></button>
        <span class="stage5-spacer" />
        <span class="stage5-timeline-summary" :class="{ 'is-error': missing, 'is-warning': !missing && abnormal.length }">{{ missing ? `第 ${project.stages.indexOf(missing) + 1} 段待补${!missing.source || !sourceFor(missing) ? '视频' : !missing.text.trim() ? '口播' : '标签'}` : abnormal.length ? `${abnormal.length} 段倍率超出建议范围` : `${project.stages.length} 段 · ${formatSeconds(metrics.totalSeconds)}` }}</span>
        <div v-if="project.stages.length > 6" class="stage5-scroll-arrows"><button type="button" class="stage5-icon-button" aria-label="向左查看阶段" @click="scrollTimeline(-1)"><el-icon><Back /></el-icon></button><button type="button" class="stage5-icon-button" aria-label="向右查看阶段" @click="scrollTimeline(1)"><el-icon><Right /></el-icon></button></div>
      </div>
      <div class="stage5-timeline-body">
        <div class="stage5-track-labels"><span>标签轨</span><span>视频轨</span><span>配音轨</span></div>
        <div ref="viewport" class="stage5-stage-viewport" @wheel="wheelTimeline">
          <div class="stage5-stage-list" :class="project.stages.length <= 6 ? 'fits' : 'overflows'" :style="{ '--stage-count': project.stages.length }">
            <div v-for="(stage, index) in project.stages" :key="stage.id" class="stage5-column" :class="{ active: stage.id === selected.id }" :data-stage-id="stage.id">
              <div class="stage5-stage-header"><button type="button" class="stage5-stage-select" :disabled="locked" :aria-label="'选择阶段' + (index + 1)" :aria-pressed="stage.id === selected.id" @click="selectStageTitle(stage.id)">阶段 {{ index + 1 }}</button><span class="stage5-stage-start">{{ formatClock(metricFor(stage.id).startSeconds) }}</span></div>
              <div class="stage5-stage-rows">
                <div class="stage5-track-cell stage5-tag-cell"><StageInlineEdit :model-value="stage.label" :label="'阶段' + (index + 1) + '标签'" placeholder="填写标签" :max-length="30" :disabled="locked" @select="selectStage(stage.id)" @save="updateStage(stage.id, 'label', $event)" /></div>
                <div class="stage5-track-cell stage5-video-cell" :class="{ 'is-empty': !stage.source }" role="button" tabindex="0" :aria-label="'播放阶段' + (index + 1) + '视频'" :aria-disabled="locked" @click="playSource(stage)" @keydown.enter.self.prevent="playSource(stage)" @keydown.space.self.prevent="playSource(stage)">
                  <span class="stage5-clip-thumb"><StudioIcon name="video" :size="18" /></span><span class="stage5-clip-label"><strong :title="sourceFor(stage)?.name || ''">{{ sourceFor(stage)?.name || '选择视频' }}</strong><small>{{ formatSeconds(metricFor(stage.id).sourceSeconds) }}</small></span><span v-if="metricFor(stage.id).speed !== null" class="stage5-speed" :class="{ 'is-warning': metricFor(stage.id).abnormal }">{{ metricFor(stage.id).speed?.toFixed(2) }}×</span>
                  <el-dropdown trigger="click" popper-class="stage5-floating library-floating" :disabled="locked" @command="videoCommand($event, stage.id)"><button type="button" class="stage5-clip-more" :aria-label="'阶段' + (index + 1) + '视频操作'" :disabled="locked" @click.stop @keydown.stop><el-icon><MoreFilled /></el-icon></button><template #dropdown><el-dropdown-menu><el-dropdown-item command="replace">{{ stage.source ? '替换本地视频' : '选择本地视频' }}</el-dropdown-item><el-dropdown-item command="copy" :disabled="!stage.source">复制视频</el-dropdown-item><el-dropdown-item command="paste">粘贴视频</el-dropdown-item></el-dropdown-menu></template></el-dropdown>
                </div>
                <div class="stage5-track-cell stage5-narration-cell" :class="{ 'is-failed': narrationFor(stage.id).status === 'failed', 'is-loading': ['queued','preparing'].includes(narrationFor(stage.id).status) }"><StageInlineEdit :model-value="stage.text" :label="'阶段' + (index + 1) + '口播'" placeholder="填写本段口播" multiline :max-length="30000" :disabled="locked" @select="selectStage(stage.id)" @save="updateStage(stage.id, 'text', $event)" /><div class="stage5-narration-meta"><span><el-icon v-if="['queued','preparing'].includes(narrationFor(stage.id).status)" class="stage5-spinner"><Loading /></el-icon>{{ narrationFor(stage.id).status === 'ready' ? formatSeconds(metricFor(stage.id).seconds) : statusLabel(narrationFor(stage.id)) }}</span><button type="button" class="stage5-inline-action" :aria-label="(narrationFor(stage.id).status === 'failed' ? '重试' : '试听') + '阶段' + (index + 1)" :disabled="locked || !stage.text.trim() || ['queued','preparing'].includes(narrationFor(stage.id).status)" @click="narrationFor(stage.id).status === 'failed' ? emit('prepare', { stageId: stage.id }) : auditionStage(stage.id)"><StudioIcon v-if="narrationFor(stage.id).status !== 'failed'" name="play" :size="12" /><StudioIcon v-else name="refresh" :size="12" /></button></div></div>
              </div>
            </div>
          </div>
        </div>
        <button type="button" class="stage5-add-stage" :disabled="locked || project.stages.length >= 100" aria-label="新增阶段" @click="addStage"><StudioIcon name="plus" :size="20" /><span>新增</span></button>
      </div>
    </section>
    <audio ref="audio" preload="metadata" @timeupdate="audioTimeUpdate" @ended="audioEnded" @pause="audioPlaying = false" @error="report('本段音频无法读取，请重新准备。')" />
  </div>
</template>
