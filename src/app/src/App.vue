<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue';
import MaterialLibrary from './MaterialLibrary.vue';
import TaskHome from './home/TaskHome.vue';
import StudioSidebar from './home/StudioSidebar.vue';
import MediaPreview from './cover/MediaPreview.vue';
import FrontendMediaPreview from './cover/FrontendMediaPreview.vue';
import StorageSettings from './settings/StorageSettings.vue';
import ArchiveProgress from './settings/ArchiveProgress.vue';
import TaskReadOnlyView from './settings/TaskReadOnlyView.vue';
import ConfigRow from './library/ConfigRow.vue';
import { useTaskList } from './home/useTaskList.mjs';
import { feedbackRef, useToastFeedback } from './feedback/useToastFeedback.mjs';
import { subtitleMaskPreviewStyle, subtitleBoxPreviewStyle } from './subtitle-mask.mjs';
import { ttsProfileFromVoice } from './tts-profile.mjs';
import StageEditor from './stages/StageEditor.vue';
import { useProductionPreview } from './stages/useProductionPreview.mjs';
import { OUTPUT_RESOLUTIONS, OUTPUT_FRAME_RATES, outputDimensions } from './stages/output-spec.mjs';
import { useStageDraft } from './stages/useStageDraft.mjs';
import { newProject, cloneProject, upgradeProject, projectError as stageProjectError } from './stages/stage-model.mjs';
import 'virtual:studio-v12-tokens.css';
import './desktop-home.css';
import { voiceLabel } from './voice-label.js';
import creationMascot from './assets/creation-mascot-orange.png';
import StudioIcon from './StudioIcon.vue';
import { ElMessageBox } from 'element-plus';
import { VideoCamera, List, Collection, UploadFilled, VideoPlay, ArrowRight, ArrowLeft, Delete, Refresh } from '@element-plus/icons-vue';
const script = ref(''), video = ref(null), music = ref(null), volume = ref(0.15), voice = ref('zh-CN-XiaoxiaoNeural'), rate = ref(1), subtitle = ref(true);
const musicFadeOut = ref(1.5), voiceVolume = ref(1), outputResolution = ref('1080p'), outputFps = ref(30), productionRevision = ref(1);
const productionTimeline = ref(null);
const ttsProfile = ref({ provider: 'edge' });
const stageDraft = useStageDraft(newProject());
const stageProject = computed({ get: () => stageDraft.project.value, set: value => stageDraft.commit(value) });
const stageSelectedId = computed({ get: () => stageDraft.selectedStageId.value, set: value => stageDraft.setSelectedStage(value) });
const stageSources = ref({}), stageNarrations = ref({}), stageSourceBusy = ref(false);
const stageEditor = ref(null), projectName = ref('未命名视频项目');
const libraryStartTab = ref('template');
function openStageLibrary(type) {
  libraryStartTab.value = ['template', 'voice', 'subtitle', 'music'].includes(type) ? type : 'template';
  return navigateTo('library');
}
const resultProject = ref(null), resultSources = ref({});
const stageFingerprints = new Map(), stageSpeechVersions = new Map();
const stagePrepareWaiters = new Map();
const stageConfigClean = ref('');
let stopNarrationProgress, stageRestore = false;
const stageSettings = computed({
  get: () => ({ voice: voice.value, rate: rate.value, tts: ttsProfile.value, videoAspect: videoAspect.value,
    subtitle: subtitle.value, subtitleFont: subtitleFont.value, subtitleSize: subtitleSize.value, subtitleColor: subtitleColor.value,
    subtitlePosition: subtitlePosition.value, subtitleMask: subtitleMask.value,
    subtitleMaskStyle: subtitleLegacyMask.value ? null : { mode: subtitleMaskMode.value, color: subtitleMaskColor.value, opacity: subtitleMaskOpacity.value, imageUrl: subtitleMaskImage.value?.url },
    music: !!music.value, volume: volume.value, musicSpeed:musicSpeed.value, voiceVolume: voiceVolume.value, outputResolution: outputResolution.value, outputFps: outputFps.value, musicFadeOut: musicFadeOut.value }),
  set: value => {
    if (draftLocked.value) return;
    voice.value = value.voice; rate.value = value.rate; ttsProfile.value = value.tts;
    videoAspect.value = value.videoAspect; subtitle.value = value.subtitle;
    subtitleFont.value = value.subtitleFont; subtitleSize.value = value.subtitleSize; subtitleColor.value = value.subtitleColor;
    subtitlePosition.value = value.subtitlePosition; subtitleMask.value = value.subtitleMask;
    if (value.subtitleMaskStyle) { subtitleLegacyMask.value = false; subtitleMaskMode.value = value.subtitleMaskStyle.mode;
      subtitleMaskColor.value = value.subtitleMaskStyle.color; subtitleMaskOpacity.value = value.subtitleMaskStyle.opacity; }
    volume.value = value.volume ?? volume.value;
    musicSpeed.value = value.musicSpeed ?? musicSpeed.value;
    voiceVolume.value = value.voiceVolume ?? voiceVolume.value; musicFadeOut.value = value.musicFadeOut ?? musicFadeOut.value;
    outputResolution.value = value.outputResolution ?? outputResolution.value; outputFps.value = value.outputFps ?? outputFps.value;
  },
});
const narrationFingerprint = stage => JSON.stringify([stage.text.replace(/\r\n/g, '\n').trim(), voice.value, rate.value, ttsProfile.value]);
const stageRequest = () => ({ draftEpoch: draftEpoch.value, previewRevision: productionRevision.value, project: cloneProject(stageProject.value), ...stageSettings.value, tts:{...ttsProfile.value}, subtitleMaskStyle: subtitleLegacyMask.value ? null : {mode:subtitleMaskMode.value,color:subtitleMaskColor.value,opacity:subtitleMaskOpacity.value}, musicSpeed:musicSpeed.value, musicFadeOut:musicFadeOut.value });
async function syncStages() {
  if (!window.studio.syncStageDraft || initializingDraft.value || stageRestore || processing.value) return;
  const response = await window.studio.syncStageDraft(stageRequest());
  if (response?.error && !['STALE_DRAFT', 'DRAFT_BUSY'].includes(response.code)) throw new Error(response.error);
}
function resetStageState(project = newProject(), sources = {}, narrations = {}) {
  stageRestore = true;
  stageDraft.reset(upgradeProject(project)); productionTimeline.value = null; stageSources.value = sources; stageNarrations.value = narrations;
  stageFingerprints.clear();
  for (const stage of project.stages) {
    stageFingerprints.set(stage.id, narrationFingerprint(stage));
    stageSpeechVersions.set(stage.id, (stageSpeechVersions.get(stage.id) || 0) + 1);
  }
  stageConfigClean.value = stageConfigurationSignature.value;
  stageRestore = false;
}
function reconcileStages() {
  if (stageRestore || initializingDraft.value) return;
  const ids = new Set(stageProject.value.stages.map(stage => stage.id));
  for (const [id] of stageFingerprints) if (!ids.has(id)) {
    const old = stageNarrations.value[id];
    void window.studio.cancelStageNarration?.({ draftEpoch: draftEpoch.value, stageId: id, requestId: old?.requestId });
    stageFingerprints.delete(id); delete stageNarrations.value[id];
  }
  for (const stage of stageProject.value.stages) {
    const fingerprint = narrationFingerprint(stage);
    if (stageFingerprints.get(stage.id) !== fingerprint) {
      const old = stageNarrations.value[stage.id];
      void window.studio.cancelStageNarration?.({ draftEpoch: draftEpoch.value, stageId: stage.id, requestId: old?.requestId });
      stageSpeechVersions.set(stage.id, (stageSpeechVersions.get(stage.id) || 0) + 1);
      stageFingerprints.set(stage.id, fingerprint);
      stageNarrations.value[stage.id] = { status: stage.text.trim() ? 'stale' : 'empty' };
    }
  }
  script.value = stageProject.value.stages.map(stage => stage.text.trim()).join('\n\n');
  void syncStages().catch(e => { error.value = e.message; });
}
async function chooseStageVideo({ stageId, file, fromClipboard = false, chooseIfEmpty = false }) {
  if (draftLocked.value || stageSourceBusy.value) return;
  stageSourceBusy.value = true; const epoch = draftEpoch.value; let openPicker = false;
  try {
    const request = { draftEpoch: epoch, stageId };
    const response = fromClipboard ? await window.studio.pasteStageVideo(request, file) : await window.studio.selectStageVideo(request);
    if (!response || response.cancelled || epoch !== draftEpoch.value) return;
    if (response.error) throw new Error(response.error);
    if (response.empty) { if (chooseIfEmpty) openPicker = true; else error.value = '剪贴板中没有可粘贴的视频，请先复制视频片段或本地视频文件。'; return; }
    if (!stageProject.value.stages.some(stage => stage.id === stageId)) return;
    const source = response.source;
    stageSources.value = { ...stageSources.value, [source.token]: source };
    const project = cloneProject(stageProject.value), stage = project.stages.find(item => item.id === stageId);
    stage.source = { token: source.token, inSeconds: 0, outSeconds: source.duration };
    stageDraft.commit(project, stageId);
    if (!video.value) video.value = source;
  } catch (e) { error.value = e.message; }
  finally { stageSourceBusy.value = false; if (openPicker && epoch === draftEpoch.value) await chooseStageVideo({ stageId }); }
}
function pasteStageVideo(request) { return chooseStageVideo({ ...request, fromClipboard: true }); }
async function prepareStageNarration({ stageId, all = false }, quiet = false) {
  if (draftLocked.value) return false;
  reconcileStages();
  if (all) {
    const results = await Promise.all(stageProject.value.stages.map(stage => prepareStageNarration({ stageId: stage.id }, true)));
    if (results.some(value => !value)) error.value = '部分阶段配音未就绪，请在对应格子重试。';
    return results.every(Boolean);
  }
  const stage = stageProject.value.stages.find(item => item.id === stageId);
  if (!stage?.text.trim()) { if (!quiet) error.value = '请先填写本段口播。'; return false; }
  if (stageNarrations.value[stageId]?.status === 'ready') return true;
  if (['queued', 'preparing'].includes(stageNarrations.value[stageId]?.status)) return stagePrepareWaiters.get(stageId)?.promise || false;
  const request = { draftEpoch: draftEpoch.value, stageId, speechRevision: stageSpeechVersions.get(stageId) || 1,
    requestId: crypto.randomUUID(), text: stage.text, voice: voice.value, rate: rate.value, tts: { ...ttsProfile.value } };
  const fingerprint = narrationFingerprint(stage);
  const current = () => draftEpoch.value === request.draftEpoch && stageSpeechVersions.get(stageId) === request.speechRevision
    && stageNarrations.value[stageId]?.requestId === request.requestId
    && stageProject.value.stages.some(item => item.id === stageId && narrationFingerprint(item) === fingerprint);
  stageNarrations.value[stageId] = { status: 'queued', requestId: request.requestId, speechRevision: request.speechRevision };
  let resolvePrepared, success = false;
  const promise = new Promise(resolve => { resolvePrepared = resolve; });
  stagePrepareWaiters.set(stageId, { requestId: request.requestId, promise });
  try {
    await syncStages();
    const response = await window.studio.prepareStageNarration(request);
    if (!current()) return false;
    if (response.error) throw Object.assign(new Error(response.error), { code: response.code });
    stageNarrations.value[stageId] = response; success = true; return true;
  } catch (e) {
    if (current()) {
      stageNarrations.value[stageId] = { status: 'failed', error: e.message, requestId: request.requestId };
      if (!quiet && !['STALE_DRAFT', 'STALE_NARRATION', 'ABORT_ERR'].includes(e.code)) error.value = e.message;
    }
    return false;
  } finally {
    resolvePrepared(success);
    if (stagePrepareWaiters.get(stageId)?.requestId === request.requestId) stagePrepareWaiters.delete(stageId);
  }
}
async function splitCurrentStage(request) {
  if (draftLocked.value) return;
  const snapshot = JSON.stringify(stageProject.value), epoch = draftEpoch.value;
  try {
    await syncStages();
    const response = await window.studio.splitStage({ ...stageRequest(), ...request });
    if (epoch !== draftEpoch.value || snapshot !== JSON.stringify(stageProject.value)) return;
    if (response?.error) throw new Error(response.error);
    stageDraft.commit(response.project, request.stageId);
  } catch (e) { error.value = e.message; }
}
function receiveNarrationProgress(event) {
  const row = stageNarrations.value[event.stageId];
  if (event.draftEpoch === draftEpoch.value && row?.requestId === event.requestId
    && row.speechRevision === event.speechRevision && ['queued', 'preparing'].includes(row.status)
    && ['queued', 'preparing'].includes(event.status) && !(row.status === 'preparing' && event.status === 'queued')) row.status = event.status;
}
const videoAspect = ref('9:16');
const subtitleFont = ref('Microsoft YaHei'), subtitleSize = ref(14), subtitleColor = ref('white'), subtitlePosition = ref('bottom'), subtitleMask = ref(true);
const subtitleMaskMode = ref('color'), subtitleMaskColor = ref('#000000'), subtitleMaskOpacity = ref(50), subtitleMaskImage = ref(null), subtitleMaskImageId = ref(''), subtitleLegacyMask = ref(false);
const subtitleExample = computed(() => (script.value.trim().split(/[。！？!?\n]/).find(Boolean) || '这里是字幕预览效果').trim().slice(0, 30));
const previewStyle = computed(() => subtitleBoxPreviewStyle({ size: subtitleSize.value, position: subtitlePosition.value, font: subtitleFont.value, color: subtitleColor.value }));
const subtitleBandStyle = computed(() => subtitleMaskPreviewStyle({ size: subtitleSize.value, position: subtitlePosition.value,
  mode: subtitleMaskMode.value, color: subtitleMaskColor.value, opacity: subtitleMaskOpacity.value,
  imageUrl: subtitleMaskImage.value?.url, enabled: subtitleMask.value, legacy: subtitleLegacyMask.value }));
const page = ref('tasks'), warning = feedbackRef(''), cancelPending = ref(false), hasDraftSession = ref(false);
const homeDeletingId = ref('');
const taskList = useTaskList(window.studio, computed(() => page.value === 'tasks'));
const { tasks, loading: tasksLoading, listError: tasksError, listWarning: tasksWarning, currentPage: taskPage, pageCount: taskPageCount, visibleTasks } = taskList;
const busy = ref(false), status = ref(''), error = feedbackRef(''), result = ref(null);
const archiveProgress = ref(null), archiveError = feedbackRef(''), archiveCleaning = ref(false), cleanupFailures = ref([]);
const processing = computed(() => busy.value || archiveCleaning.value);
const archiveFeedback = computed(() => ({
  progress: archiveCleaning.value ? { phase: 'cleaning' } : archiveProgress.value,
  busy: processing.value,
  cancelling: cancelPending.value,
  error: busy.value ? archiveError.value : cleanupFailures.value[0]?.message || archiveError.value,
  cleanupPending: cleanupFailures.value.length > 0,
}));
const viewTaskId = ref(''), viewedTask = ref(null), viewTaskError = feedbackRef('');
const viewExporting = ref(false), viewExportNotice = feedbackRef(''), viewExportFailed = ref(false), viewExportRequest = ref(null);
const exportBusy = ref(false), exportFailed = ref(false), exportNotice = feedbackRef('');
const initializingDraft = ref(true), templateApplying = ref(false), configApplying = ref(false), taskLoading = ref(false), draftEpoch = ref(0);
const templates = ref([]), defaultTemplateId = ref(null), templatePicker = ref(''), appliedTemplateRef = ref(null), templateNotice = feedbackRef(''), libraryView = ref(null);
const navigationLocked = computed(() => exportBusy.value || initializingDraft.value || templateApplying.value || configApplying.value || taskLoading.value || settingsBusy.value || stageSourceBusy.value || !!homeDeletingId.value);
const draftLocked = computed(() => processing.value || navigationLocked.value || viewExporting.value);
const stage3Pages = ['publish', 'result', 'settings', 'task-view'];
let uiRevision = 0, voicePreviewRequest = 0;
let viewRevision = 0, archiveEventRevision = 0, ownStart = false, disposed = false;
let stopProgress, stopArchiveProgress;
watch(page, () => { viewRevision++; }, { flush: 'sync' });
const manualSettingsOpen = ref(false), currentTaskId = ref('');
const sourcePlayer = ref(null);
const sourceSize = ref({width:0,height:0});
const sourceDuration = ref(0), sourcePlaying = ref(false), voiceAuditionPlayer = ref(null), voiceAuditionPlaying = ref(false);
const sourceDurationLabel = computed(() => `${String(Math.floor(sourceDuration.value / 60)).padStart(2,'0')}:${String(Math.floor(sourceDuration.value % 60)).padStart(2,'0')}`);
const sourceFileDetails = computed(() => {
  const type = video.value?.name?.split('.').pop()?.toUpperCase() || '视频';
  const size = video.value?.size;
  return type + (Number.isFinite(size) ? (size < 1024 * 1024 ? ` · ${(size / 1024).toFixed(1)} KB` : ` · ${(size / 1024 / 1024).toFixed(1)} MB`) : ' · 本地素材');
});
function setVideoMetadata(event) { sourceDuration.value = Number.isFinite(event.target.duration) ? event.target.duration : 0;sourceSize.value={width:event.target.videoWidth,height:event.target.videoHeight}; }
async function toggleSourcePreview() {
  if (!sourcePlayer.value) return;
  try { if (sourcePlayer.value.paused) await sourcePlayer.value.play(); else sourcePlayer.value.pause(); }
  catch { error.value = '视频暂时无法播放，请检查原文件或稍后重试。'; }
}
async function removeSourceVideo() {
  try { const response = await window.studio.clearVideo(); if (response?.error) throw new Error(response.error); video.value = null; sourceDuration.value = 0; sourcePlaying.value = false; previewNotice.value = ''; }
  catch (e) { error.value = e.message; }
}
async function listenToVoice() {
  const request = await previewVoice();
  if (!request || request.id !== voicePreviewRequest || request.revision !== uiRevision || !voicePreview.value) return;
  await nextTick();
  if (request.id !== voicePreviewRequest || request.revision !== uiRevision) return;
  try { await voiceAuditionPlayer.value.play(); if (request.id === voicePreviewRequest && request.revision === uiRevision) voiceAuditionPlaying.value = true; }
  catch { if (request.id === voicePreviewRequest && request.revision === uiRevision) error.value = '试听音频无法播放，请稍后重试。'; }
}
watch(video, () => { sourceDuration.value = 0; sourcePlaying.value = false;sourceSize.value={width:0,height:0}; });

const previewNotice = feedbackRef('');
const previewRequests = new Map();
const settingsSaved = ref({ archiveRoot: '', exportDirectory: '', knownArchiveRoots: [], rootStates: [], fieldErrors: {} });
const settingsDraft = ref({ archiveRoot: '', exportDirectory: '' });
const settingsFieldErrors = ref({}), settingsError = feedbackRef(''), settingsNotice = feedbackRef(''), settingsBusy = ref(false), settingsReadOnly = ref(false);
const settingsDirty = computed(() => settingsDraft.value.archiveRoot !== settingsSaved.value.archiveRoot || settingsDraft.value.exportDirectory !== settingsSaved.value.exportDirectory);
const exportScript = ref(true);
async function openPublish() {
  if (draftLocked.value) return;
  const problem = stageProjectError(stageProject.value);
  const missing = stageProject.value.stages.findIndex(stage => !stage.source || !stage.text.trim() || stageProject.value.showTags && !stage.label.trim());
  if (problem || missing >= 0) { error.value = problem || `请补齐阶段${missing + 1}的标签、视频和口播。`; if (missing >= 0) stageSelectedId.value = stageProject.value.stages[missing].id; return; }
  error.value = ''; publishAutoPlay.value = false; page.value = 'publish';
  void prepareStageNarration({ all: true });
}
function resetSettingsDraft() {
  const { archiveRoot, exportDirectory, fieldErrors } = settingsSaved.value;
  settingsDraft.value = { archiveRoot, exportDirectory };
  settingsFieldErrors.value = { ...fieldErrors };
  if (!settingsReadOnly.value) settingsError.value = '';
  settingsNotice.value = '';
}
function applyWorkspaceSettings(response) {
  settingsSaved.value = {
    archiveRoot: response.archiveRoot || '', exportDirectory: response.exportDirectory || '',
    knownArchiveRoots: response.knownArchiveRoots || [], rootStates: response.rootStates || [], fieldErrors: response.fieldErrors || {},
  };
  resetSettingsDraft();
}
async function openStorageSettings() {
  settingsBusy.value = true; settingsReadOnly.value = false;
  resetSettingsDraft();
  error.value = ''; page.value = 'settings';
  try {
    const response = await window.studio.getWorkspaceSettings();
    if (!response?.ok) throw new Error(response?.error || '无法读取存储设置。');
    applyWorkspaceSettings(response);
  } catch (err) {
    settingsError.value = err.message;
    settingsReadOnly.value = true;
  } finally { settingsBusy.value = false; }
}
function editSettingsDirectory(field, directory) {
  settingsDraft.value[field] = directory;
  delete settingsFieldErrors.value[field];
  settingsError.value = ''; settingsNotice.value = '';
}
async function chooseSettingsDirectory(field) {
  if (settingsBusy.value || settingsReadOnly.value) return;
  settingsBusy.value = true;
  try {
    const chosen = await window.studio.selectWorkspaceDirectory({ field });
    if (chosen?.error) { settingsFieldErrors.value[field] = chosen.error; settingsNotice.value = ''; return; }
    if (typeof chosen?.directory === 'string') editSettingsDirectory(field, chosen.directory);
  } catch (err) { settingsFieldErrors.value[field] = err.message; }
  finally { settingsBusy.value = false; }
}
async function saveStorageSettings() {
  if (settingsBusy.value || settingsReadOnly.value) return;
  settingsBusy.value = true; settingsError.value = ''; settingsNotice.value = '';
  try {
    const saved = await window.studio.saveWorkspaceSettings({ ...settingsDraft.value });
    if (!saved?.ok) {
      const message = saved?.error || '无法保存存储设置。';
      if (saved?.field) settingsFieldErrors.value[saved.field] = message;
      else settingsError.value = message;
      return;
    }
    applyWorkspaceSettings(saved);
    settingsNotice.value = '设置已保存。';
  } catch (err) { settingsError.value = err.message; }
  finally { settingsBusy.value = false; }
}
async function navigateTo(target) {
  if (navigationLocked.value || (processing.value && !['tasks', 'settings'].includes(target))) return;
  if (target === page.value) { if (target === 'tasks') await showTasks(); return; }
  if (page.value === 'settings' && settingsDirty.value) {
    try {
      await ElMessageBox.confirm('尚未保存的目录选择将被丢弃。', '放弃未保存的设置？', {
        type: 'warning', confirmButtonText: '放弃更改', cancelButtonText: '继续编辑', customClass: 'stage1-dialog',
      });
    } catch { return; }
    resetSettingsDraft();
  }
  if (page.value === 'library' && target !== 'library' && libraryView.value?.confirmLeave && !await libraryView.value.confirmLeave()) return;
  if (target === 'tasks') await showTasks();
  else if (target === 'settings') await openStorageSettings();
  else { error.value = ''; page.value = target; }
}
const projectMusic = ref([]), selectedTrack = ref(''), musicSpeed = ref(1), musicPlayer = ref(null);
const voices = ref([]), voiceLive = ref(true), voiceLoading = ref(true), previewLoading = ref(false), voicePreview = ref('');
let voiceLoadPromise = null;
const libraryConfigs = ref([]), libraryImages = ref([]), chosenConfigs = ref({ voice:'', subtitle:'', music:'' });
async function refreshLibrary() {
  const result = await window.studio.libraryList();
  if (result.error) { error.value = `素材库读取失败：${result.error}`; return; }
  libraryConfigs.value = (result.configs || []).filter(item => item.type !== 'cover');
  libraryImages.value = result.images;
  templates.value = result.templates || []; defaultTemplateId.value = result.defaultTemplateId || null;
  for (const key of Object.keys(chosenConfigs.value)) if (!libraryConfigs.value.some(x => x.id === chosenConfigs.value[key])) chosenConfigs.value[key] = '';
}
function stopDraftAuditions() {
  voicePreviewRequest++; previewLoading.value = false;
  voiceAuditionPlayer.value?.pause(); musicPlayer.value?.pause();
  voiceAuditionPlaying.value = false; voicePreview.value = '';
}
function commitTemplateResponse(response, fresh = false) {
  const s = response.settings, a = response.assets;
  stopDraftAuditions();
  if (fresh) {
    exportScript.value = true;
    script.value = ''; video.value = null; currentTaskId.value = ''; result.value = null;
    warning.value = ''; status.value = ''; sourceDuration.value = 0; previewNotice.value = ''; exportNotice.value = '';
    resultProject.value = null; resultSources.value = {};
    projectName.value = '未命名视频项目';
  }
  voice.value = s.voice.voice; rate.value = s.voice.rate;
  ttsProfile.value = ttsProfileFromVoice(s.voice);
  subtitle.value = s.subtitle.enabled; subtitleFont.value = s.subtitle.font; subtitleSize.value = s.subtitle.size; subtitleColor.value = s.subtitle.color;
  subtitlePosition.value = s.subtitle.position; subtitleMask.value = s.subtitle.maskEnabled; subtitleMaskMode.value = s.subtitle.maskMode;
  subtitleMaskColor.value = s.subtitle.maskColor; subtitleMaskOpacity.value = s.subtitle.maskOpacity; subtitleMaskImageId.value = s.subtitle.maskImageId || '';
  subtitleMaskImage.value = a.subtitleMask; subtitleLegacyMask.value = false;
  music.value = a.music; volume.value = s.music.volume; musicSpeed.value = s.music.speed; musicFadeOut.value = s.music.fadeOut ?? 1.5; selectedTrack.value = '';
  videoAspect.value = s.videoAspect; draftEpoch.value = response.draftEpoch; appliedTemplateRef.value = response.templateRef;
  chosenConfigs.value = { voice:'', subtitle:'', music:'' }; templatePicker.value = '';
  templateNotice.value = [response.templateRef ? `已套用“${response.templateRef.name}” · r${response.templateRef.revision}，制作配置已同步。` : '', response.warning].filter(Boolean).join(' ');
  if (fresh) { voiceVolume.value=1;outputResolution.value='1080p';outputFps.value=30;resetStageState(); }
}
async function applyTemplate(request) {
  if (draftLocked.value || !request) return;
  const revision = ++uiRevision; templateApplying.value = true; error.value = '';
  try {
    const response = await window.studio.libraryUseTemplate({ ...request, draftEpoch: draftEpoch.value });
    if (revision !== uiRevision) return;
    if (response.error) throw new Error(response.error);
    commitTemplateResponse(response); hasDraftSession.value = true; page.value = 'create';
  } catch (e) { if (revision === uiRevision) error.value = `模板未套用：${e.message}`; }
  finally { if (revision === uiRevision) templateApplying.value = false; templatePicker.value = ''; }
}
function chooseTemplate(id) { const item = templates.value.find(item => item.id === id); if (item) return applyTemplate({ id, expectedRevision: item.revision }); }
async function newBlankTask(initial = false) {
  if (!initial && draftLocked.value) return;
  const fromHome = page.value === 'tasks';
  if (!initial && ((fromHome && hasDraftSession.value) || stageIsDirty.value || script.value || video.value || result.value || currentTaskId.value)) {
    try { await ElMessageBox.confirm('将清空当前稿件、原片选择和临时制作配置，已保存的任务不变。', '新建空白任务', { customClass:fromHome ? 'stage1-dialog' : '', confirmButtonText:'新建', cancelButtonText:fromHome ? '继续编辑' : '保留当前内容', distinguishCancelAndClose:true, type:'warning' }); }
    catch (action) { if (fromHome && action === 'cancel') page.value = result.value ? 'result' : 'create'; return; }
  }
  const revision = ++uiRevision; templateApplying.value = true; error.value = '';
  try {
    const response = await window.studio.newDraft({ expectedDraftEpoch: draftEpoch.value });
    if (revision !== uiRevision) return;
    if (response.error) throw new Error(response.error);
    commitTemplateResponse(response, true); hasDraftSession.value = true; page.value = 'create';
  } catch (e) { if (revision === uiRevision) error.value = `无法初始化空白任务：${e.message}`; }
  finally { if (revision === uiRevision) templateApplying.value = false; }
}
async function applyLibraryConfig(item, navigate = true) {
  if (draftLocked.value) return false;
  if (!item) return;
  const revision = ++uiRevision; configApplying.value = true; stopDraftAuditions(); error.value = '';
  try {
    if (item.missingAssets?.length) throw new Error(`配置缺少${item.missingAssets.join('、')}，请在素材库中重新选择。`);
    const s = item.settings;
    if (item.type === 'voice') {
      let profile = ttsProfileFromVoice(s);
      if (profile.provider === 'connection') {
        const response = await window.studio.ttsListConnections();
        if (response.error) throw new Error(response.error);
        const connection = response.items.find(item => item.id === profile.connectionId);
        if (!connection?.implemented) throw new Error('请先配置硅基流动服务连接。');
        profile = { ...profile, connectionRevision: connection.revision };
      } else if (voiceLoading.value) await loadVoices();
      if (revision !== uiRevision) return false;
      if (profile.provider === 'edge' && !voices.value.some(v => v.id === s.voice)) throw new Error('该音色暂不可用，请联网刷新音色或编辑配置。');
      voice.value = s.voice; rate.value = s.rate; ttsProfile.value = profile;
    } else if (item.type === 'subtitle') {
      const image = await window.studio.libraryUseSubtitleMask(s.maskMode === 'image' ? s.maskImageId : null);
      if (revision !== uiRevision) return false;
      if (image.error) throw new Error(image.error);
      subtitle.value = s.enabled; subtitleFont.value = s.font; subtitleSize.value = s.size; subtitleColor.value = s.color; subtitlePosition.value = s.position; subtitleMask.value = s.maskEnabled;
      subtitleMaskMode.value = s.maskMode; subtitleMaskColor.value = s.maskColor; subtitleMaskOpacity.value = s.maskOpacity; subtitleMaskImageId.value = s.maskImageId || ''; subtitleMaskImage.value = s.maskMode === 'image' ? image : null; subtitleLegacyMask.value = false;
    } else if (item.type === 'music') {
      if (s.enabled) { const selected = await window.studio.libraryUseMusic(item.id); if (revision !== uiRevision) return false; if (selected.error) throw new Error(selected.error); music.value = selected; }
      else music.value = null;
      selectedTrack.value = ''; volume.value = s.volume; musicSpeed.value = s.speed; musicFadeOut.value = s.fadeOut ?? 1.5;
    }
    chosenConfigs.value[item.type] = item.id; hasDraftSession.value = true; if (navigate) page.value = 'create'; return true;
  } catch (e) { if (revision === uiRevision) { chosenConfigs.value[item.type] = ''; error.value = e.message; } return false; }
  finally { if (revision === uiRevision) configApplying.value = false; }
}
async function libraryChanged(id) {
  await refreshLibrary();
  if (id && Object.values(chosenConfigs.value).includes(id)) {
    const item = libraryConfigs.value.find(x => x.id === id);
    if (item) await applyLibraryConfig(item, false);
  }
}
function selectConfig(type, id) { if (id) applyLibraryConfig(libraryConfigs.value.find(x => x.type === type && x.id === id)); }
function loadVoices() {
  if (voiceLoadPromise) return voiceLoadPromise;
  voiceLoading.value = true;
  voiceLoadPromise = (async () => {
    try { const result = await window.studio.listVoices(); voices.value = result.voices; voiceLive.value = result.live; }
    catch { voiceLive.value = false; }
    finally { voiceLoading.value = false; voiceLoadPromise = null; }
  })();
  return voiceLoadPromise;
}
onMounted(async () => {
  if (typeof window.studio.onProgress === 'function') stopProgress = window.studio.onProgress(message => {
    if (!busy.value || typeof message !== 'string') return;
    status.value = message.trim().split(/\r?\n/).filter(Boolean).at(-1) || status.value;
    if (archiveProgress.value?.phase === 'rendering') archiveProgress.value = { ...archiveProgress.value, message: status.value };
  });
  if (typeof window.studio.onArchiveProgress === 'function') stopArchiveProgress = window.studio.onArchiveProgress(receiveArchiveProgress);
  if (typeof window.studio.onNarrationProgress === 'function') stopNarrationProgress = window.studio.onNarrationProgress(receiveNarrationProgress);
  void showTasks();
  void loadVoices();
  try {
    await Promise.allSettled([restoreActiveJob(), window.studio.listMusic().then(items => { projectMusic.value = items; }), refreshLibrary()]);
    const state = await window.studio.getDraftState(); draftEpoch.value = state.draftEpoch;
  } catch (e) { error.value = `工作台初始化失败：${e.message}`; }
  finally { initializingDraft.value = false; reconcileStages(); }
});
let taskMonitor;
onMounted(() => { taskMonitor = setInterval(async () => {
  if (!currentTaskId.value || page.value !== 'result' || draftLocked.value) return;
  const id = currentTaskId.value, revision = viewRevision;
  try {
    if (await window.studio.taskExists(id) !== false || currentTaskId.value !== id || revision !== viewRevision || draftLocked.value) return;
    clearTaskResult();
    void showTasks();
    error.value = '该任务已不存在或已被删除，请刷新任务列表。';
  } catch {}
}, 3000); });
onUnmounted(() => {
  disposed = true; uiRevision++; viewRevision++;
  if (typeof stopProgress === 'function') stopProgress();
  if (typeof stopArchiveProgress === 'function') stopArchiveProgress();
  if (typeof stopNarrationProgress === 'function') stopNarrationProgress();
  clearInterval(taskMonitor); stopDraftAuditions();
});
watch([musicSpeed, music], async () => { await nextTick(); if (musicPlayer.value) { musicPlayer.value.preservesPitch = true; musicPlayer.value.playbackRate = musicSpeed.value; } });
watch([voice, rate, ttsProfile], stopDraftAuditions, { flush: 'sync' });
async function previewVoice() {
  error.value = ''; voicePreview.value = ''; previewLoading.value = true;
  const id = ++voicePreviewRequest, revision = uiRevision, requestedVoice = voice.value, requestedRate = rate.value;
  const current = () => id === voicePreviewRequest && revision === uiRevision && voice.value === requestedVoice && rate.value === requestedRate;
  try {
    const response = await window.studio.previewVoice(requestedVoice, requestedRate, { ...ttsProfile.value });
    if (!current()) return null;
    if (response.error) error.value = response.error;
    else { voicePreview.value = response.url; return { id, revision }; }
  } catch (e) { if (current()) error.value = e.message; }
  finally { if (current()) previewLoading.value = false; }
  return null;
}
async function selectVideo() { const selected = await window.studio.selectVideo(); if (selected?.error) error.value = selected.error; else if (selected) { video.value = selected; previewNotice.value = ''; } }
async function prepareStageVideoPreview({ token, url }) {
  const source = stageSources.value[token];
  const epoch = draftEpoch.value;
  if (source?.url === url) await prepareVideoPreview(source, () => draftEpoch.value === epoch && stageSources.value[token] === source);
}
async function prepareVideoPreview(item, sourceIsCurrent) {
  if (!item) return;
  if (item.previewFallback || item.previewFailed) { previewNotice.value = '预览播放失败，仍可尝试使用原视频生成。'; return; }
  const url = item.url;
  const revision = uiRevision;
  const current = () => item.url === url && (sourceIsCurrent ? sourceIsCurrent() : revision === uiRevision);
  if (previewRequests.has(url)) return;
  previewNotice.value = '正在为此视频准备兼容预览，原文件不会改变…';
  const work = window.studio.videoPreview(url); previewRequests.set(url, work);
  try {
    const response = await work;
    if (!current()) return;
    if (response.error) { item.previewFailed = true; previewNotice.value = response.error + '；仍可尝试使用原视频生成。'; }
    else { item.previewFallback = true; item.url = response.url; previewNotice.value = '已使用兼容预览，生成时仍使用原视频。'; }
  } catch { if (current()) { item.previewFailed = true; previewNotice.value = '无法创建兼容预览，仍可尝试使用原视频生成。'; } }
  finally { previewRequests.delete(url); }
}
async function selectMusic() { const selected = await window.studio.selectMusic(); if (selected) { music.value = selected; selectedTrack.value = ''; } }
async function selectSubtitleMask(id) { const selected = await window.studio.libraryUseSubtitleMask(id || null); if (selected.error) { error.value = selected.error; subtitleMaskImageId.value = ''; subtitleMaskImage.value = null; } else subtitleMaskImage.value = id ? selected : null; subtitleLegacyMask.value = false; }
async function uploadSubtitleMask() { const item = await window.studio.libraryImportImage('background'); if (item.error) error.value = item.error; else if (!item.cancelled) { await refreshLibrary(); subtitleMaskImageId.value = item.id; await selectSubtitleMask(item.id); } }
async function chooseProjectMusic(name) { if (!name) { music.value = null; return; } const selected = await window.studio.selectProjectMusic(name); if (selected) music.value = selected; else { music.value = null; selectedTrack.value = ''; error.value = '无法读取选中的项目音乐。'; } }
async function openTaskFolder(id) {
  if (!id || (processing.value && id === archiveProgress.value?.taskId)) return;
  const revision = viewRevision;
  const feedback = page.value === 'task-view' ? viewTaskError : error;
  feedback.value = '';
  try {
    const response = await window.studio.openFolder(id);
    if (!response?.ok) throw new Error(response?.error || '无法打开归档目录。');
  } catch (err) { if (revision === viewRevision) feedback.value = err.message; }
}
async function showTasks() {
  error.value = ''; page.value = 'tasks';
  await taskList.refresh();
}
function clearTaskResult() {
  currentTaskId.value = ''; result.value = null;
}
async function removeTask(task) {
  if (draftLocked.value || task.status === 'running' || task.capabilities?.delete === false) return;
  const revision = viewRevision;
  try {
    await ElMessageBox.confirm(`确认仅将「${task.name || '未命名任务'}」的任务归档移入回收站，并保留原视频与已导出文件？`,
      '删除任务与归档？', { type:'warning', confirmButtonText:'移入回收站', cancelButtonText:'取消', confirmButtonClass:'el-button--danger', customClass:'stage1-dialog' });
  }
  catch { return; }
  if (revision !== viewRevision || draftLocked.value) return;
  homeDeletingId.value = task.id; error.value = '';
  try {
    const response = await window.studio.deleteTask(task.id);
    if (!response?.ok) throw new Error(response?.error || '回收结果尚未确认，请重试。');
    taskList.removeLocal(task.id);
    if (currentTaskId.value === task.id) clearTaskResult();
  } catch (e) { error.value = '删除任务失败：'+e.message; }
  finally { homeDeletingId.value = ''; }
}
async function openTask(id) {
  if (!id || navigationLocked.value || (processing.value && id === archiveProgress.value?.taskId)) return;
  const row = tasks.value.find(task => task.id === id);
  if (!row || row.capabilities?.view === false) return;
  page.value = 'task-view';
  const revision = ++viewRevision;
  // Switch immediately using list metadata; restoring an editable draft probes
  // and verifies media and is deliberately deferred to an explicit edit action.
  viewTaskId.value = id; viewedTask.value = { ...row, loading: true }; viewTaskError.value = '';
  viewExportNotice.value = ''; viewExportFailed.value = false; viewExportRequest.value = null;
  try {
    const data = await window.studio.inspectTask(id);
    if (revision !== viewRevision) return;
    if (data?.error || data?.id !== id) throw new Error(data?.error || '无法读取任务。');
    viewedTask.value = data;
  } catch (err) { if (revision === viewRevision) { viewedTask.value = null; viewTaskError.value = err.message; } }
}
async function activateViewedTask(id) {
  if (page.value === 'task-view' && viewTaskId.value === id && viewedTask.value?.capabilities?.edit && !draftLocked.value) await loadTask(id);
}
async function loadTask(id) {
  if (!id || draftLocked.value) return;
  if (stageIsDirty.value) {
    try { await ElMessageBox.confirm('当前阶段编辑尚未生成，确认重新打开任务？', '保留当前编辑？', { customClass: 'stage1-dialog', confirmButtonText: '打开任务', cancelButtonText: '继续编辑', type: 'warning' }); }
    catch { return; }
  }
  const visibleRevision = viewRevision;
  const feedback = page.value === 'task-view' ? viewTaskError : error;
  const revision = ++uiRevision; taskLoading.value = true; stopDraftAuditions();
  feedback.value = ''; warning.value = '';
  try {
  const data = await window.studio.loadTask(id);
  if (revision !== uiRevision || visibleRevision !== viewRevision) return;
  if (data?.error || (data?.id && data.id !== id)) { feedback.value = data?.error || '任务已变化，请重新打开。'; return; }
  draftEpoch.value = data.draftEpoch ?? draftEpoch.value; appliedTemplateRef.value = data.templateRef || null; templatePicker.value = ''; templateNotice.value = '';
  script.value = data.script; video.value = data.video; music.value = data.music; selectedTrack.value = ''; result.value = data.result; currentTaskId.value = data.id || id; hasDraftSession.value = true;
  projectName.value = data.name || '未命名视频项目';
  const s = data.settings || {};
  exportScript.value = s.exportScript === true;
  ttsProfile.value = s.tts ?? { provider:'edge' };
  chosenConfigs.value = { voice:'', subtitle:'', music:'' };
  videoAspect.value = ['9:16', '16:9', '4:3', '1:1', '3:4'].includes(s.videoAspect) ? s.videoAspect : '9:16';
  voice.value = s.voice || 'zh-CN-XiaoxiaoNeural'; rate.value = s.rate ?? 1; subtitle.value = s.subtitle ?? true;
  voiceVolume.value = s.voiceVolume ?? 1; outputResolution.value = s.outputResolution || '1080p'; outputFps.value = s.outputFps || 30;
  volume.value = s.volume ?? .15; musicSpeed.value = s.musicSpeed ?? 1; musicFadeOut.value = s.musicFadeOut ?? 1.5;
  subtitleFont.value = s.subtitleFont || 'Microsoft YaHei'; subtitleSize.value = s.subtitleSize ?? 14;
  subtitleColor.value = s.subtitleColor || 'white'; subtitlePosition.value = ['low', 'bottom', 'raised', 'higher'].includes(s.subtitlePosition) ? s.subtitlePosition : 'bottom'; subtitleMask.value = s.subtitleMask ?? true;
  subtitleLegacyMask.value = !s.subtitleMaskStyle; subtitleMaskMode.value = s.subtitleMaskStyle?.mode || 'color'; subtitleMaskColor.value = s.subtitleMaskStyle?.color || '#000000'; subtitleMaskOpacity.value = s.subtitleMaskStyle?.opacity ?? 50; subtitleMaskImageId.value = ''; subtitleMaskImage.value = data.taskAssets?.subtitleMask || null;
  resetStageState(data.project || newProject(), data.sources || {}, data.narrations || {});
  resultProject.value = data.resultProject || null; resultSources.value = data.resultSources || {};
  warning.value = data.warning || (ttsProfile.value?.provider === 'edge' && !voices.value.some(v => v.id === voice.value) ? '原配音音色暂不可用，请选择其他音色后重试。' : '');
  if (revision !== uiRevision || visibleRevision !== viewRevision) return;
  // Opening an existing task must establish its final restored configuration as clean.
  stageConfigClean.value = stageConfigurationSignature.value;
  page.value = data.result ? 'result' : 'create'; nextTick(() => window.scrollTo(0, 0));
  } catch (e) { if (revision === uiRevision && visibleRevision === viewRevision) feedback.value = `无法打开任务：${e.message}`; }
  finally { if (revision === uiRevision) taskLoading.value = false; }
}
function exportMessage(response) {
  return `已导出：${response.folder}${response.openError ? '；无法打开文件夹：' + response.openError : ''}`;
}
async function performExport(choose = false) {
  const taskId = currentTaskId.value;
  if (draftLocked.value || !taskId) return;
  exportBusy.value = true; exportNotice.value = ''; exportFailed.value = false;
  try {
    const response = await window.studio.exportDeliverables({ taskId, directoryMode: choose ? 'choose' : 'default' });
    if (response.error) throw Error(response.error);
    if (response.ok) { markResultExported(response); exportNotice.value = exportMessage(response); }
  } catch (e) { exportFailed.value = true; exportNotice.value = e.message; }
  finally { exportBusy.value = false; }
}
async function exportDeliverables(choose = false) { return performExport(choose); }
async function retryExport() { return performExport(true); }
async function exportViewedTask(request) {
  if (page.value !== 'task-view' || viewExporting.value || navigationLocked.value || request.taskId !== viewTaskId.value || !viewedTask.value?.capabilities?.export) return;
  const revision = viewRevision;
  viewExporting.value = true; viewExportRequest.value = request;
  viewExportNotice.value = ''; viewExportFailed.value = false;
  try {
    const response = await window.studio.exportDeliverables({ taskId: request.taskId, directoryMode: request.directoryMode || 'default' });
    if (revision !== viewRevision) return;
    if (response?.error) throw new Error(response.error);
    if (response?.ok) viewExportNotice.value = exportMessage(response);
  } catch (err) {
    if (revision === viewRevision) { viewExportNotice.value = err.message; viewExportFailed.value = true; }
  } finally { viewExporting.value = false; }
}

const terminalArchivePhases = ['completed', 'cancelled', 'failed'];
const archivePhases = ['preparing', 'narration', 'copying', 'verifying', 'committing', 'rendering', 'cancelling', 'cleaning', ...terminalArchivePhases];
function finishArchiveJob(snapshot) {
  archiveProgress.value = snapshot;
  archiveError.value = snapshot.phase === 'failed' ? snapshot.message || '任务处理失败。' : '';
  if (snapshot.cleanupPending && snapshot.jobId && !cleanupFailures.value.some(item => item.jobId === snapshot.jobId)) {
    cleanupFailures.value.push({ jobId: snapshot.jobId, message: archiveError.value });
  }
  busy.value = false; cancelPending.value = false;
  void taskList.refresh();
}
function receiveArchiveProgress(snapshot) {
  if (disposed || typeof snapshot?.jobId !== 'string' || !snapshot.jobId || !archivePhases.includes(snapshot.phase)) return;
  const current = archiveProgress.value;
  if (busy.value && current?.jobId && current.jobId !== snapshot.jobId) return;
  if (!busy.value && current?.jobId === snapshot.jobId && terminalArchivePhases.includes(current.phase)) return;
  archiveEventRevision++;
  if (terminalArchivePhases.includes(snapshot.phase)) {
    if (ownStart) archiveProgress.value = snapshot;
    else finishArchiveJob(snapshot);
    return;
  }
  if (!busy.value) { archiveError.value = ''; cancelPending.value = false; }
  archiveProgress.value = snapshot;
  busy.value = true;
  if (snapshot.phase === 'cancelling') cancelPending.value = true;
}
async function restoreActiveJob() {
  if (typeof window.studio.getActiveJob !== 'function') return;
  const revision = archiveEventRevision;
  const response = await window.studio.getActiveJob();
  if (!ownStart && revision === archiveEventRevision && response?.active) receiveArchiveProgress(response.active);
}
async function cancelJob() {
  const current = archiveProgress.value;
  if (!busy.value || cancelPending.value || !current?.jobId || !['preparing', 'narration', 'copying', 'verifying', 'rendering'].includes(current.phase)) return;
  const jobId = current.jobId;
  cancelPending.value = true;
  try {
    const response = await window.studio.cancel({ jobId });
    if (busy.value && archiveProgress.value?.jobId === jobId && !response?.accepted) cancelPending.value = false;
  } catch (err) {
    if (busy.value && archiveProgress.value?.jobId === jobId) { archiveError.value = err.message; cancelPending.value = false; }
  }
}
async function retryArchiveCleanup() {
  const pending = cleanupFailures.value[0];
  if (!pending || processing.value) return;
  archiveCleaning.value = true;
  try {
    const response = await window.studio.retryArchiveCleanup({ jobId: pending.jobId });
    if (!response?.ok) throw new Error(response?.error || '归档清理未完成，请重试。');
    cleanupFailures.value.shift();
    archiveError.value = '';
    archiveProgress.value = { phase: 'completed', message: '未完成的归档已清理。' };
    void taskList.refresh();
  } catch (err) { pending.message = err.message; }
  finally { archiveCleaning.value = false; }
}
function dismissArchiveFeedback() {
  if (processing.value || cleanupFailures.value.length) return;
  archiveProgress.value = null; archiveError.value = '';
}
async function generate() {
  productionPreview.stop();
  publishPreview.stop();
  if (draftLocked.value) return;
  error.value = ''; warning.value = ''; exportNotice.value = '';
  const missingStage = stageProject.value.stages.findIndex(stage => !stage.source || !stage.text.trim() || stageProject.value.showTags && !stage.label.trim());
  if (missingStage >= 0) { error.value = `请补齐阶段${missingStage + 1}后再生成。`; page.value = 'create'; stageSelectedId.value = stageProject.value.stages[missingStage].id; return; }
  if (subtitle.value && subtitleMask.value && !subtitleLegacyMask.value && subtitleMaskMode.value === 'image' && !subtitleMaskImage.value) { error.value = '请先选择字幕蒙版图片。'; return; }
  const launchPage = page.value, launchRevision = viewRevision;
  busy.value = true; ownStart = true; status.value = ''; archiveError.value = ''; archiveProgress.value = null;
  let response;
  try {
    response = await window.studio.start({
      project: cloneProject(stageProject.value), draftEpoch: draftEpoch.value,
      name: projectName.value === '未命名视频项目' ? undefined : projectName.value,
      script: script.value, voice: voice.value, rate: rate.value, tts: { ...ttsProfile.value }, subtitle: subtitle.value,
      music: !!music.value, volume: volume.value, voiceVolume:voiceVolume.value, outputResolution:outputResolution.value, outputFps:outputFps.value, musicSpeed: musicSpeed.value, musicFadeOut: musicFadeOut.value, subtitleFont: subtitleFont.value,
      subtitleSize: subtitleSize.value, subtitleColor: subtitleColor.value, subtitlePosition: subtitlePosition.value,
      subtitleMask: subtitleMask.value, subtitleMaskStyle: subtitleLegacyMask.value ? null : { mode:subtitleMaskMode.value, color:subtitleMaskColor.value, opacity:subtitleMaskOpacity.value },
      videoAspect: videoAspect.value, exportScript: exportScript.value
    });
  } catch (err) { response = { error: err.message }; }
  finally { ownStart = false; }
  if (disposed) return;
  const phase = response?.cancelled ? 'cancelled' : (response?.error || !response?.id ? 'failed' : 'completed');
  finishArchiveJob({
    ...archiveProgress.value, phase, jobId: response?.jobId || archiveProgress.value?.jobId, taskId: response?.id || archiveProgress.value?.taskId,
    message: phase === 'completed' ? '视频已生成并归档。' : phase === 'cancelled' ? (response.error || '任务已取消，可重新生成。') : response?.error || '未收到任务生成结果。',
    cleanupPending: response?.code === 'ARCHIVE_CLEANUP_FAILED',
  });
  if (phase === 'completed') { stageDraft.markClean(); stageConfigClean.value = stageConfigurationSignature.value; }
  if (phase === 'completed' && page.value === launchPage && viewRevision === launchRevision) await loadTask(response.id);
}
const finishedPlayer = ref(null);
const finishedVideoMetadata = ref({ width: 0, height: 0, duration: 0 });
const lastResultExport = ref(null);
const resultExportSignature = computed(() => JSON.stringify([
  currentTaskId.value,
  result.value?.video,
  exportScript.value,
]));
const resultExported = computed(() => !!lastResultExport.value
  && lastResultExport.value.signature === resultExportSignature.value);
function markResultExported(response) {
  lastResultExport.value = { signature: resultExportSignature.value, folder: response.folder, directory: response.directory || '' };
}
watch(() => result.value?.video, () => {
  finishedVideoMetadata.value = { width: 0, height: 0, duration: 0 };
});
function readFinishedVideoMetadata(event) {
  const media = event.target;
  finishedVideoMetadata.value = { width: media.videoWidth, height: media.videoHeight, duration: media.duration };
}
const finishedDuration = computed(() => {
  const seconds = result.value?.report?.output_seconds ?? finishedVideoMetadata.value.duration;
  return Number.isFinite(seconds) && seconds > 0 ? `${seconds.toFixed(1)} 秒` : '待解析';
});
const finishedAspect = computed(() => {
  const report = result.value?.report;
  if (typeof report?.aspect === 'string') return report.aspect;
  const width = report?.width || finishedVideoMetadata.value.width;
  const height = report?.height || finishedVideoMetadata.value.height;
  if (!width || !height) return '待解析';
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  const divisor = gcd(width, height);
  return `${width / divisor}:${height / divisor}`;
});
const finishedSpeed = computed(() => {
  const speed = result.value?.report?.speed;
  return Number.isFinite(speed) && speed > 0 ? `${speed.toFixed(2)} 倍` : '未知';
});
const finishedFps = computed(() => { const fps=result.value?.report?.fps;return Number.isFinite(fps)&&fps>0?`${fps} fps`:'未知'; });
const finishedResolution = computed(() => {
  const width = result.value?.report?.width || finishedVideoMetadata.value.width;
  const height = result.value?.report?.height || finishedVideoMetadata.value.height;
  return width && height ? `${width} × ${height}` : '待解析';
});
const resultFeedback = computed(() => {
  const notice = warning.value.replace('原始视频已移动或不可用，请重新选择。','原片不可用。');
  return [notice, exportNotice.value].filter(Boolean).join('；');
});
const stage3Metrics=computed(()=>page.value==='publish'?[{icon:'timer',label:'原片时长',value:sourceDurationLabel.value},{icon:'aspect',label:'原片尺寸',value:sourceSize.value.width?`${sourceSize.value.width} × ${sourceSize.value.height}`:'待解析'},{icon:'timer',label:'成片时长',value:productionTimeline.value?`${(productionTimeline.value.totalSamples/48000).toFixed(2)} 秒`:'待计算'}]:[{icon:'timer',label:'时长',value:finishedDuration.value},{icon:'aspect',label:'比例',value:finishedAspect.value},{icon:'speed',label:'帧率',value:finishedFps.value},{icon:'hd',label:'分辨率',value:finishedResolution.value}]);
async function playFinishedFullscreen() {
  const player = finishedPlayer.value;
  if (!player) return;
  try {
    if (player.requestFullscreen) await player.requestFullscreen();
    await player.play();
  } catch {
    exportNotice.value = '暂时无法进入完整播放，可使用播放器上的播放和全屏按钮。';
  }
}

// Voice identities/transport and live mixer controls have distinct lifetimes.
const transportSignature=()=>JSON.stringify([stageProject.value.version,stageProject.value.stages.map(({id,text,source,transition})=>({id,text,source,transition})),voice.value,rate.value,ttsProfile.value,music.value?.url,musicSpeed.value,outputFps.value,draftEpoch.value]);
const narrationReadySignature=()=>JSON.stringify(stageProject.value.stages.map(stage=>{const item=stageNarrations.value[stage.id];return item?.status==='ready'?[stage.id,item.key,item.sampleCount]:[stage.id,null];}));
const preparePreviewNarrations=options=>prepareStageNarration(options?.scope==='stage'?{stageId:options.stageId}:{all:true});
const productionPreview = useProductionPreview({
  api:()=>window.studio,revision:productionRevision,getRequest:stageRequest,getSignature:transportSignature,
  prepare:preparePreviewNarrations,isBusy:()=>draftLocked.value,enabled:()=>page.value==='create',
});
const publishRevision=ref(1),publishMediaFailed=ref(false),publishAutoPlay=ref(false);
const publishPreview=useProductionPreview({api:()=>window.studio,revision:publishRevision,getRequest:stageRequest,getSignature:transportSignature,
  prepare:preparePreviewNarrations,isBusy:()=>draftLocked.value,enabled:()=>page.value==='publish'&&!draftLocked.value});
const publishSeek = computed(() => 0);
async function refreshPublishPreview(background=true){publishMediaFailed.value=false;await publishPreview.request('publish',{mode:'mix',scope:'full',background,prepareMusic:!background});}
function requestPublishPlayback(){publishAutoPlay.value=true;void refreshPublishPreview(false);}
let publishRefresh=0;
watch(()=>[page.value,transportSignature(),narrationReadySignature(),draftLocked.value],()=>{
  const turn=++publishRefresh;
  if(page.value==='publish'&&!draftLocked.value)queueMicrotask(()=>{if(turn===publishRefresh&&page.value==='publish')void refreshPublishPreview(true);});
},{flush:'post'});
onUnmounted(()=>{publishRefresh++;});
useToastFeedback(()=>publishPreview.state.value.error||'',{type:'error'});
async function requestProductionPreview(kind,options) { await productionPreview.request(kind,options); }
async function selectStageMusic(id) { if(id==='__none__'){music.value=null;chosenConfigs.value.music='';return;} const item=libraryConfigs.value.find(row=>row.id===id&&row.type==='music');if(item)await applyLibraryConfig(item,false); }
// Only an actual source/speed change warms neutral music. Next and the three
// live controls never enter this watcher or request an offline mixed preview.
watch(()=>[music.value?.url,musicSpeed.value],([url,speed])=>{
  if(!url||initializingDraft.value||stageRestore||processing.value||!window.studio.warmFrontendMusic)return;
  const epoch=draftEpoch.value;
  void window.studio.warmFrontendMusic({draftEpoch:epoch,requestId:crypto.randomUUID(),musicSpeed:speed}).catch(()=>{});
},{flush:'post'});
let productionTimelineRequest=0;
watch(()=>JSON.stringify([stageProject.value.version,stageProject.value.stages.map(({id,text,source,transition})=>({id,text,source,transition})),voice.value,rate.value,ttsProfile.value,narrationReadySignature(),outputFps.value,draftEpoch.value]),async()=>{
  const current=++productionTimelineRequest;
  productionTimeline.value=null;
  if(initializingDraft.value||processing.value||!window.studio.stageTimeline||stageProject.value.stages.some(stage=>!stage.source||stageNarrations.value[stage.id]?.status!=='ready'))return;
  try{const req=stageRequest();await window.studio.syncStageDraft(req);const value=await window.studio.stageTimeline(req);if(current===productionTimelineRequest&&!value.error)productionTimeline.value=value.timeline||null;}catch{}
},{flush:'post'});
useToastFeedback(()=>productionPreview.state.value.error||'',{type:'error'});
const stageConfigurationSignature = computed(() => JSON.stringify([stageSettings.value, musicSpeed.value, musicFadeOut.value, projectName.value, exportScript.value]));
const stageIsDirty = computed(() => stageDraft.dirty.value || stageProject.value.stages.some(stage => stage.source || stage.text.trim() || stage.label.trim())
  && stageConfigurationSignature.value !== stageConfigClean.value);
watch([stageProject, voice, rate, ttsProfile, draftEpoch], reconcileStages, { deep: true, flush: 'post' });
watch([stageIsDirty, draftEpoch], ([dirty, epoch]) => {
  void Promise.resolve(window.studio.setDraftDirty?.({ draftEpoch: epoch, dirty })).catch(() => {});
}, { flush: 'post' });
useToastFeedback(error, { type: 'error' });
useToastFeedback(tasksError, { type: 'error', enabled: () => page.value === 'tasks', action: showTasks });
useToastFeedback(settingsError, { type: 'error', enabled: () => page.value === 'settings' });
useToastFeedback(settingsNotice, { type: 'success', enabled: () => page.value === 'settings' });
useToastFeedback(viewTaskError, { type: 'error', enabled: () => page.value === 'task-view' });
useToastFeedback(warning, { type: 'warning', enabled: () => ['create','publish'].includes(page.value) });
useToastFeedback(resultFeedback, { events: [warning, exportNotice], type: () => exportFailed.value ? 'error' : 'info', enabled: () => page.value === 'result' });
useToastFeedback(() => viewExportFailed.value ? viewExportNotice.value : '', { events: [viewExportNotice], type: 'error', enabled: () => page.value === 'task-view', actionLabel: '重新选择目录', action: () => exportViewedTask({ ...viewExportRequest.value, directoryMode: 'choose' }) });
useToastFeedback(() => !viewExportFailed.value ? viewExportNotice.value : '', { events: [viewExportNotice], type: 'success', enabled: () => page.value === 'task-view' });
useToastFeedback(() => initializingDraft.value ? '正在准备空白任务…' : templateApplying.value ? '正在套用完整配置…' : templateNotice.value, { events: [templateNotice], enabled: () => page.value === 'create' });
useToastFeedback(previewNotice, { enabled: () => ['create','publish'].includes(page.value) });
useToastFeedback(() => processing.value || cleanupFailures.value.length ? '' : archiveError.value || (['completed','cancelled'].includes(archiveProgress.value?.phase) ? archiveProgress.value.message || '任务已结束。' : ''), { events: [archiveError, archiveProgress], type: () => archiveError.value ? 'error' : archiveProgress.value?.phase === 'completed' ? 'success' : 'info' });
</script>
<template>
  <div class="app" :class="{ 'stage5-mode': page === 'create', 'result-mode': page === 'result', 'home-mode': page === 'tasks', 'library-mode': page === 'library', 'stage3-mode': stage3Pages.includes(page) }">
  <StudioSidebar :page="page" :disabled="navigationLocked" :processing="processing" @navigate="navigateTo"/>
  <main :class="{ 'stage1-home-main': ['tasks','library','create'].includes(page), 'stage3-main': stage3Pages.includes(page) }">
  <div :class="['tasks','library','create'].includes(page) ? 'stage1-home-content' : stage3Pages.includes(page) ? 'stage3-content' : 'content'">
  <TaskHome v-if="page === 'tasks'" :tasks="visibleTasks" :total="tasks.length" :current-page="taskPage" :page-count="taskPageCount" :loading="tasksLoading"
    :disabled="navigationLocked" :processing="processing" :active-task-id="archiveProgress?.taskId" :error="error || tasksError" :warning="tasksWarning" :deleting-id="homeDeletingId"
    @refresh="showTasks" @create="newBlankTask()" @open="openTask" @open-folder="openTaskFolder" @delete="removeTask" @page="taskList.setPage" @thumbnail-error="taskList.markThumbnailUnavailable">
    <template #feedback><ArchiveProgress v-bind="archiveFeedback" @cancel="cancelJob" @retry-cleanup="retryArchiveCleanup" @dismiss="dismissArchiveFeedback"/></template>
  </TaskHome>
  <MaterialLibrary v-else-if="page === 'library'" ref="libraryView" :initial-tab="libraryStartTab" :disabled="draftLocked" :voices="voices" :project-music="projectMusic" :external-error="error" @use-template="applyTemplate" @changed="libraryChanged" @use="applyLibraryConfig"/>
  <StorageSettings v-else-if="page === 'settings'" :archive-root="settingsDraft.archiveRoot" :export-directory="settingsDraft.exportDirectory" :known-archive-roots="settingsSaved.knownArchiveRoots" :root-states="settingsSaved.rootStates"
    :busy="settingsBusy" :error="settingsError" :field-errors="settingsFieldErrors" :read-only="settingsReadOnly" :notice="settingsNotice"
    @back="navigateTo('tasks')" @cancel="resetSettingsDraft" @save="saveStorageSettings" @choose="chooseSettingsDirectory" @clear-export="editSettingsDirectory('exportDirectory', '')">
    <template #feedback><ArchiveProgress v-bind="archiveFeedback" @cancel="cancelJob" @retry-cleanup="retryArchiveCleanup" @dismiss="dismissArchiveFeedback"/></template>
  </StorageSettings>
  <TaskReadOnlyView v-else-if="page === 'task-view'" :task="viewedTask" :busy="draftLocked" :error="viewTaskError" :exporting="viewExporting"
    @back="navigateTo('tasks')" @open-folder="openTaskFolder" @activate="activateViewedTask" @export="exportViewedTask">
    <template #actions><button v-if="viewExportFailed" type="button" class="stage3-button icon" aria-label="重新选择导出目录" title="重新选择导出目录" :disabled="viewExporting" @click="exportViewedTask({ ...viewExportRequest, directoryMode: 'choose' })"><StudioIcon name="folder"/></button></template>
    <template #feedback>
      <ArchiveProgress v-bind="archiveFeedback" @cancel="cancelJob" @retry-cleanup="retryArchiveCleanup" @dismiss="dismissArchiveFeedback"/>
    </template>
  </TaskReadOnlyView>
  <div v-else-if="stage3Pages.includes(page)" class="stage3-page" :class="'stage3-'+page">
  <header class="stage3-toolbar">
    <div class="stage3-toolbar-title"><h1>{{ projectName==='未命名视频项目'?(script.trim().slice(0,24)||projectName):projectName }}</h1></div>
    <div class="stage3-actions">
      <template v-if="page==='result'"><button class="stage3-button" aria-label="继续编辑" title="继续编辑，生成时另建任务" @click="navigateTo('create')" :disabled="draftLocked"><StudioIcon name="edit"/>继续编辑</button><button v-if="exportFailed" class="stage3-button icon" aria-label="重新选择导出目录" title="重新选择导出目录" @click="retryExport" :disabled="draftLocked"><StudioIcon name="folder"/></button><button class="stage3-button primary" @click="exportDeliverables()" :disabled="draftLocked"><StudioIcon name="download"/>{{ exportBusy?'正在处理…':'导出成片' }}</button><button class="stage3-button" aria-label="返回任务" @click="navigateTo('tasks')" :disabled="draftLocked"><StudioIcon name="arrowleft"/>返回任务</button></template>
      <button v-else class="stage3-button icon" aria-label="返回制作" @click="navigateTo('create')" :disabled="draftLocked"><StudioIcon name="arrowleft"/></button>
    </div>
  </header>
  <ArchiveProgress v-if="page === 'publish'" v-bind="archiveFeedback" @cancel="cancelJob" @retry-cleanup="retryArchiveCleanup" @dismiss="dismissArchiveFeedback"/>
  <div class="stage3-workspace" :class="{ 'stage3-workspace-single': page==='result' }">
    <FrontendMediaPreview v-if="page==='publish'" :preview="publishPreview.state.value" :project="stageProject" :settings="stageSettings" :sources="stageSources" :selected-id="stageSelectedId" :subtitle-mask-image-url="subtitleMaskImage?.url||''" :autoplay="publishAutoPlay" :seek="publishSeek" :metrics="stage3Metrics" :locked="draftLocked" :draft-epoch="draftEpoch" @error="error=$event" @prepare="requestPublishPlayback"/>
    <MediaPreview v-else-if="page==='result'" :src="result?.video" title="视频预览" tag="成片" :metrics="stage3Metrics" @metadata="readFinishedVideoMetadata"/>
    <section v-if="page==='publish'" class="stage3-panel stage3-publish-settings" aria-label="导出确认">
      <div class="stage3-form-scroll">
        <div class="stage3-group"><h2>视频参数</h2>
          <ConfigRow label="视频比例" target="stage3-aspect"><el-select :teleported="true" popper-class="stage3-floating" id="stage3-aspect" v-model="videoAspect" :disabled="draftLocked"><el-option v-for="a in ['9:16','16:9','4:3','1:1','3:4']" :key="a" :label="a" :value="a"/></el-select></ConfigRow>
          <ConfigRow label="分辨率" target="stage6-resolution"><el-select :teleported="true" popper-class="stage3-floating" id="stage6-resolution" v-model="outputResolution" :disabled="draftLocked"><el-option v-for="item in OUTPUT_RESOLUTIONS" :key="item.value" :label="item.label" :value="item.value"/></el-select></ConfigRow>
          <ConfigRow label="帧率" target="stage6-fps"><el-select :teleported="true" popper-class="stage3-floating" id="stage6-fps" v-model="outputFps" :disabled="draftLocked"><el-option v-for="fps in OUTPUT_FRAME_RATES" :key="fps" :label="fps+' fps'" :value="fps"/></el-select><span class="stage3-hint">{{ outputDimensions(videoAspect,outputResolution) }}</span></ConfigRow>
        </div>
        <div class="stage3-group"><h2>导出选项</h2><label class="stage3-check"><input v-model="exportScript" type="checkbox" :disabled="draftLocked"/>同时导出口播稿</label></div>
      </div>
      <div class="stage3-footer"><button class="stage3-button primary" @click="generate" :disabled="draftLocked">{{ busy?'正在生成…':'确认并生成' }}</button></div>
    </section>
  </div>
</div>
<StageEditor :subtitle-mask-image-url="subtitleMaskImage?.url || ''" v-else ref="stageEditor" v-model:project="stageProject" v-model:settings="stageSettings" v-model:selected-stage-id="stageSelectedId"
  :project-name="projectName" :sources="stageSources" :narrations="stageNarrations" :locked="draftLocked" :draft-epoch="draftEpoch"
  :production-preview="productionPreview.state.value" :production-timeline="productionTimeline" :music-options="libraryConfigs.filter(item=>item.type==='music'&&item.settings.enabled)" :music-name="music?.name || ''" :music-id="music ? chosenConfigs.music || '__current__' : '__none__'"
  :voice-options="voices" :can-undo="stageDraft.canUndo.value" :can-redo="stageDraft.canRedo.value"
  :templates="templates" :default-template-id="defaultTemplateId || ''" :applied-template-ref="appliedTemplateRef"
  @preview-audio="requestProductionPreview('audio',$event)" @preview-boundary="requestProductionPreview('boundary',$event)" @stop-preview="productionPreview.stop()" @select-music="selectStageMusic" @import-music="selectMusic" @select-video="chooseStageVideo" @paste-video="pasteStageVideo" @prepare="prepareStageNarration" @audition="prepareStageNarration" @split-request="splitCurrentStage"
  @undo="stageDraft.undo()" @redo="stageDraft.redo()" @error="error=$event" @source-preview-error="prepareStageVideoPreview" @next="openPublish"
  @rename-project="projectName=$event" @apply-template="chooseTemplate" @manage-library="openStageLibrary">
  <template #feedback><ArchiveProgress v-bind="archiveFeedback" @cancel="cancelJob" @retry-cleanup="retryArchiveCleanup" @dismiss="dismissArchiveFeedback"/></template>
</StageEditor>
  </div>
<el-dialog v-model="manualSettingsOpen" title="临时调整声音、字幕与音乐" width="min(920px, 94vw)" append-to-body>
    <details class="advanced"><summary>声音与字幕 · 手动调整</summary>    <section><div class="section-title"><span>03</span><h2>声音与字幕</h2><p>可先使用默认设置</p></div><div class="settings"><div><label>配音音色 <small>{{ voiceLoading ? '获取中…' : voiceLive ? `${voices.length} 个中文音色` : '暂用基础音色' }}</small></label><el-select :teleported="true" popper-class="library-floating" v-model="voice" :disabled="draftLocked || voiceLoading"><el-option v-for="v in voices" :key="v.id" :label="voiceLabel(v)" :value="v.id"/></el-select><el-button style="margin-top:10px" @click="previewVoice" :loading="previewLoading" :disabled="draftLocked || voiceLoading || !voice">试听音色</el-button> <el-button v-if="!voiceLive" link @click="loadVoices">重新获取</el-button></div><div><label>口播语速 <small>{{ rate.toFixed(2) }} 倍</small></label><el-slider v-model="rate" :min="0.75" :max="16" :step="0.05" :disabled="draftLocked"/></div><div><label>字幕</label><div class="switch"><el-switch v-model="subtitle" :disabled="draftLocked"/> <span>{{ subtitle ? '开启字幕' : '关闭字幕' }}</span></div></div></div><p v-if="!voiceLive" class="helper">无法联网获取完整音色列表，暂显示基础音色；试听及配音仍需要网络。</p><audio v-if="voicePreview" :src="voicePreview" controls autoplay style="max-width:100%;height:36px;margin-top:12px"></audio><div class="info">根据实际配音时长自动调整画面速度。试听使用固定示例文字。</div></section></details>
    <details class="advanced"><summary>字幕样式 · 手动调整</summary>    <section v-if="subtitle"><div class="section-title"><span>04</span><h2>字幕样式</h2><p>调整后可在右侧预览</p></div><div class="subtitle-layout"><div><div class="subtitle-settings"><div><label>字体</label><el-select :teleported="true" popper-class="library-floating" v-model="subtitleFont" :disabled="draftLocked"><el-option label="微软雅黑" value="Microsoft YaHei"/><el-option label="黑体" value="SimHei"/><el-option label="宋体" value="SimSun"/></el-select></div><div><label>字号</label><el-select :teleported="true" popper-class="library-floating" v-model="subtitleSize" :disabled="draftLocked"><el-option label="小" :value="12"/><el-option label="标准" :value="14"/><el-option label="大" :value="17"/><el-option label="特大" :value="20"/><el-option label="超大" :value="24"/><el-option label="超大 +" :value="28"/><el-option label="超大 ++" :value="32"/></el-select></div><div><label>颜色</label><el-select :teleported="true" popper-class="library-floating" v-model="subtitleColor" :disabled="draftLocked"><el-option label="白色" value="white"/><el-option label="黄色" value="yellow"/></el-select></div><div><label>位置</label><el-select :teleported="true" popper-class="library-floating" v-model="subtitlePosition" :disabled="draftLocked"><el-option label="底部 · 更低" value="low"/><el-option label="底部 · 标准" value="bottom"/><el-option label="底部 · 稍高" value="raised"/><el-option label="底部 · 更高" value="higher"/></el-select></div><div><label>字幕蒙版</label><div class="switch"><el-switch v-model="subtitleMask" :disabled="draftLocked"/><span>{{ subtitleMask ? (subtitleLegacyMask ? '旧任务字幕框' : '开启') : '关闭' }}</span></div></div><template v-if="subtitleMask"><div><label>蒙版类型</label><el-select :teleported="true" popper-class="library-floating" v-model="subtitleMaskMode" :disabled="draftLocked" @change="subtitleLegacyMask = false"><el-option label="纯色" value="color"/><el-option label="背景图片" value="image"/></el-select></div><div v-if="subtitleMaskMode==='color'"><label>颜色</label><el-color-picker v-model="subtitleMaskColor" color-format="hex" :disabled="draftLocked" @change="subtitleMaskColor = $event || '#000000'; subtitleLegacyMask = false"/></div><div v-else><label>背景图片</label><el-select :teleported="true" popper-class="library-floating" v-model="subtitleMaskImageId" placeholder="选择素材库背景图" :disabled="draftLocked" @change="selectSubtitleMask"><el-option v-for="item in libraryImages.filter(x=>x.category==='background')" :key="item.id" :label="item.name" :value="item.id" :disabled="item.missing"/></el-select><el-button @click="uploadSubtitleMask" :disabled="draftLocked">上传图片</el-button><p class="helper">{{ subtitleMaskImage?.name || '尚未选择图片' }}</p></div><div><label>不透明度 · {{ subtitleMaskOpacity }}%</label><el-slider v-model="subtitleMaskOpacity" :min="0" :max="100" :disabled="draftLocked" @input="subtitleLegacyMask = false"/></div></template></div></div><div class="subtitle-preview-wrap"><label>字幕预览 <small>{{ videoAspect }} 黑边填充示意</small></label><div class="subtitle-preview" :style="{ aspectRatio: videoAspect.replace(':', ' / ') }"><video v-if="video" :key="video.url" :src="video.url" muted playsinline preload="metadata" @error="prepareVideoPreview(video)" @loadedmetadata="$event.target.currentTime = Math.min(0.1, $event.target.duration || 0)"></video><div v-else class="subtitle-placeholder">选择视频后<br>在这里预览画面</div><div class="preview-text" :style="previewStyle"><span v-if="subtitleMask" class="subtitle-band" :style="subtitleBandStyle" aria-hidden="true"></span>{{ subtitleExample }}</div></div></div></div></section></details>
    <details class="advanced"><summary>背景音乐 · 手动调整</summary>    <section><div class="section-title"><span>05</span><h2>背景音乐</h2><p>可选，音乐不足时将循环</p></div><div class="settings"><div><label>项目音乐</label><el-select :teleported="true" popper-class="library-floating" v-model="selectedTrack" placeholder="不使用项目音乐" :disabled="draftLocked || !projectMusic.length" clearable @change="chooseProjectMusic"><el-option v-for="track in projectMusic" :key="track" :label="track" :value="track"/></el-select><p class="helper">{{ projectMusic.length ? '来自本机 MoneyPrinterTurbo，逐曲授权尚未核实。' : '未找到本机项目音乐，可选择本地音乐。' }}</p></div><div><label>本地音乐</label><el-button @click="selectMusic" :disabled="draftLocked">选择本地音乐</el-button> <el-button v-if="music" link @click="music = null; selectedTrack = ''" :disabled="draftLocked">移除</el-button><p class="helper filename" :title="music?.name || '默认不使用背景音乐'">{{ music?.name || '默认不使用背景音乐' }}</p></div><div><label>音乐音量 <small>{{ Math.round(volume * 100) }}%</small></label><el-slider v-model="volume" :min="0" :max="5" :step="0.01" :disabled="draftLocked || !music"/></div><div v-if="musicSpeed!==1"><label>旧配置倍速</label><span>{{ musicSpeed.toFixed(2) }} 倍</span></div></div><audio v-if="music" ref="musicPlayer" :src="music.url" controls style="max-width:100%;height:36px"></audio><p class="helper"></p></section></details>
    </el-dialog></main></div>
</template>
<style>
:root{font-family:'Microsoft YaHei',system-ui,sans-serif;color:#202720;background:#f2f3ef;--el-color-primary:#537b57}*{box-sizing:border-box}body{margin:0}.app{display:flex;min-height:100vh}aside{width:218px;flex:none;background:#263a2c;color:#e7eee6;padding:27px 16px;display:flex;flex-direction:column}.brand{display:flex;gap:11px;align-items:center;padding:0 9px 32px}.brand>span{background:#b9d598;color:#263a2c;border-radius:9px;width:36px;height:36px;display:grid;place-items:center;font-size:19px;font-weight:bold}.brand strong,.brand small{display:block}.brand small{font-size:10px;color:#9db0a0}.nav{background:transparent;color:#bfd0c0;border:0;text-align:left;cursor:pointer;padding:12px;border-radius:7px;font-size:14px}.nav.active{background:#405949;color:white}.task-row{display:flex;align-items:center;justify-content:space-between;gap:16px}.side-note{margin-top:auto;border-top:1px solid #49604e;padding:18px 8px;color:#abc0ad;font-size:12px;line-height:2}main{flex:1;min-width:0}header{height:65px;background:white;border-bottom:1px solid #e4e8e1;display:flex;justify-content:space-between;align-items:center;padding:0 36px;font-size:13px}header i{font-style:normal;color:#9aa49a}.badge{background:#f2f5ef;border:1px solid #e3eae0;color:#638065;padding:5px 10px;border-radius:5px;font-size:12px}.content{max-width:1100px;padding:30px 36px 60px;margin:auto}.heading{display:flex;justify-content:space-between;align-items:end;margin-bottom:22px}.heading h1{font-size:25px;margin:0 0 5px}.heading p{color:#7b857c;margin:0}.heading .eyebrow{font-size:10px;letter-spacing:.16em;color:#63866a;font-weight:bold;margin-bottom:5px}.heading>span{color:#9aa59a;font-size:12px}section{background:white;border:1px solid #e4e8e1;border-radius:9px;padding:20px 22px;margin-bottom:15px}.section-title{display:flex;align-items:center;gap:10px;margin-bottom:19px}.section-title span{background:#edf4eb;color:#668568;border-radius:4px;padding:3px 6px;font-weight:bold;font-size:11px}.section-title h2{font-size:15px;margin:0}.section-title p{margin:0 0 0 auto;color:#929c92;font-size:12px}.materials{display:grid;grid-template-columns:1fr 1fr;gap:25px}label{display:block;font-size:13px;font-weight:bold;margin-bottom:9px}label small{font-weight:normal;color:#8b978c;margin-left:5px}.helper{font-size:12px;color:#89958a;line-height:1.6}.video-box{height:193px;border:1px dashed #cbd8c9;border-radius:6px;background:#f8faf7;overflow:hidden}.video-box video{width:100%;height:100%;object-fit:contain;background:#19231b}.placeholder{text-align:center;color:#839084;font-size:12px;padding:18px}.placeholder b{display:block;color:#58765b;font-size:13px}.placeholder p{margin:5px 0 10px}.video-icon{font-size:25px;color:#8da68c}.video-foot{display:flex;justify-content:space-between;color:#89958a;font-size:12px;margin-top:5px;gap:5px}.video-foot span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.settings{display:grid;grid-template-columns:1fr 1fr 1fr;gap:25px}.el-select{width:100%}.switch{height:32px;display:flex;align-items:center;gap:8px;font-size:13px}.info{background:#f5f8f3;border-radius:5px;color:#718171;font-size:12px;padding:12px;margin-top:20px}.bottom{display:flex;justify-content:space-between;align-items:center;margin-top:22px}.bottom p{font-size:12px;color:#8b978c}.working{display:flex;gap:13px;align-items:center}.working p{color:#7b857c;font-size:13px;margin:4px 0;white-space:pre-wrap}.dot{width:10px;height:10px;background:#6e9a70;border-radius:50%;animation:pulse 1s infinite alternate}@keyframes pulse{to{opacity:.25}}.result{display:grid;grid-template-columns:240px 1fr;gap:25px}.result video{width:100%;height:300px;background:#18231a}.result p{font-size:13px;color:#778278}.el-alert{margin-bottom:15px;white-space:pre-wrap}@media(max-width:950px){aside{width:150px;padding:20px 8px}.brand div,.side-note{display:none}.brand{padding:0 6px 20px}.materials,.settings{grid-template-columns:1fr}.heading>span{display:none}.content{padding:24px 18px}.result{grid-template-columns:1fr}}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
</style>
<style scoped>
.cover-studio{display:grid;grid-template-columns:minmax(0,1fr) 200px;gap:30px;margin-top:20px}.cover-live{position:relative;container-type:inline-size;aspect-ratio:9/16;width:100%;max-width:200px;overflow:hidden;background:#28362b;border-radius:7px}.cover-live video,.cover-live-mask{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.cover-live-placeholder{position:absolute;inset:0;display:grid;place-content:center;color:#a8baaa;text-align:center;font-size:12px}.cover-live-title{position:absolute;left:8%;right:8%;text-align:center;transform:translateY(-50%);font-size:14px;line-height:1.3;font-weight:700;overflow-wrap:anywhere;text-shadow:0 0 1px #888}.cover-live-logo{position:absolute;bottom:3.5%;height:35%;object-fit:contain}.cover-action{margin-top:10px}.title-color-row{display:flex;gap:10px;align-items:center;color:#69786a;font-size:12px}.cover-options{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:20px}.logo-row{display:flex;gap:12px;align-items:center}.logo-preview{width:64px;height:64px;flex:none;border:1px solid #dce4db;border-radius:6px;background-color:#fff;background-image:linear-gradient(45deg,#e8ece6 25%,transparent 25%),linear-gradient(-45deg,#e8ece6 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#e8ece6 75%),linear-gradient(-45deg,transparent 75%,#e8ece6 75%);background-size:16px 16px;background-position:0 0,0 8px,8px -8px,-8px 0}.logo-preview img{width:100%;height:100%;object-fit:contain}.logo-warning{color:#a66a34}.platform-tabs{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:20px}.platform-tabs .el-button+.el-button{margin-left:0}.platform-layout{display:grid;grid-template-columns:minmax(180px,260px) minmax(0,1fr);gap:30px}.cover-box{height:300px;background:#edf2eb;border:1px solid #dce4db;border-radius:6px;display:flex;align-items:center;justify-content:center;color:#889589;overflow:hidden}.cover-box img{width:100%;height:100%;object-fit:contain}.platform-form label{margin-top:16px}.platform-form label:first-child{margin-top:0}.notice-text{color:#537b57;white-space:pre-wrap}.platform-layout .el-input-number{width:120px;margin-bottom:8px}
.aspect-setting{display:grid;grid-template-columns:minmax(140px,220px) 1fr;gap:22px;align-items:end}.aspect-setting p{margin-bottom:6px}
.subtitle-layout{display:grid;grid-template-columns:minmax(0,1fr) 230px;gap:28px;align-items:start}
.subtitle-settings{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}
.subtitle-preview-wrap{min-width:0}
.subtitle-preview{position:relative;container-type:size;aspect-ratio:9/16;width:100%;max-width:200px;background:#28362b;overflow:hidden;border-radius:7px}
.subtitle-preview video{width:100%;height:100%;object-fit:contain;background:#000;display:block}
.subtitle-placeholder{position:absolute;inset:0;display:grid;place-content:center;text-align:center;color:#a8baaa;font-size:12px;line-height:1.6}
.subtitle-band{position:absolute;left:0;right:0;background-size:cover;background-position:center}
.preview-text{position:absolute;left:5%;right:5%;text-align:center;font-weight:normal;line-height:1.2;overflow-wrap:anywhere;text-shadow:-1px -1px 1px #000,1px -1px 1px #000,-1px 1px 1px #000,1px 1px 1px #000}
@media(max-width:1000px){.subtitle-layout{grid-template-columns:minmax(0,1fr) 180px}}
@media(max-width:1000px){.cover-studio{grid-template-columns:minmax(0,1fr) 160px}}
@media(max-width:720px){.aspect-setting{grid-template-columns:1fr}.cover-studio{grid-template-columns:1fr}.cover-options{grid-template-columns:1fr}.platform-layout{grid-template-columns:1fr}.subtitle-layout{grid-template-columns:1fr}.subtitle-settings{grid-template-columns:1fr 1fr}.subtitle-preview{max-width:180px}}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
</style>

<style>
:root{--studio-bg:#efede6;--studio-surface:#faf9f5;--studio-border:#e1ded4;--studio-text:#242824;--studio-muted:#77746b;--studio-accent:#ca8969;--el-color-primary:#ca8969;--el-color-primary-light-3:#d8a994;--el-color-primary-light-9:#faf0eb;color:var(--studio-text);background:var(--studio-bg)}
body{background:var(--studio-bg)}.video-box{height:127px;border:0;border-radius:14px}.placeholder{padding:5px}.placeholder p{margin:2px 0 5px}.placeholder .video-icon{font-size:19px}.materials textarea{background:#f0efe9;box-shadow:none;border-radius:14px}aside{background:#e3e2d9;color:#30352f;padding-top:25px}.brand>span{background:#242824;color:#fff;border-radius:50%}.brand small{color:#88867c}.nav{color:#686a60}.nav:hover{background:#eeede6}.nav.active{background:#faf9f5;color:#242824;font-weight:700;border-radius:23px}.side-note{border-color:#cecec3;color:#79796f}header{background:transparent;border-color:var(--studio-border);height:55px}.badge{background:#e7e5dc;border-color:#dedbcf;color:#77766c}.content{max-width:1160px;padding:24px 32px 55px}.heading h1{font-size:24px}.heading .eyebrow{color:#9b8b7d}.heading p,.helper{color:var(--studio-muted)}section{background:var(--studio-surface);border-color:transparent;border-radius:12px;padding:18px 20px}.section-title{margin-bottom:14px}.section-title span{background:#f0e9e1;color:#b67859}.video-box{background:#efede6;border-color:#d5d1c6}.placeholder,.placeholder b{color:#77756c}.info{background:#f0eee7;color:#77746b}.dot{background:var(--studio-accent)}.create-shell{display:grid;grid-template-columns:minmax(0,2.1fr) minmax(220px,1fr);gap:24px;align-items:start}.create-form{min-width:0;background:#faf9f5;border-radius:22px;padding:10px 8px}.create-form>section{background:transparent;border-radius:0;border-bottom:1px solid #e7e5de;margin:0}.create-form>.advanced{background:transparent;border-bottom:1px solid #e7e5de;border-radius:0;margin:0}.create-side{position:sticky;top:18px}.side-preview{background:#252926;color:#f5f2e9;border-radius:13px;padding:18px}.side-preview h2{font-size:15px;margin:5px 0}.side-preview p{font-size:11px;color:#aaa99f;line-height:1.5}.side-preview .preview-kicker{font-size:9px;letter-spacing:.12em}.preview-device{width:min(100%,208px);aspect-ratio:9/16;max-height:344px;background:#353a36;border-radius:8px;display:grid;place-items:center;margin:18px auto;text-align:center;color:#a6a79e;font-size:12px;line-height:2}.preview-device video{width:100%;height:100%;object-fit:cover}.side-create{margin-top:12px;padding:16px;background:#e6e3d9;border-radius:12px}.side-create strong{font-size:13px}.side-create p{font-size:11px;color:#7f7b71}.side-create .el-button{width:100%;margin:5px 0 0}.side-create .side-error{color:#a33d30;white-space:pre-wrap}.side-create .side-status{white-space:pre-wrap}.config-selects{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 22px;margin-bottom:10px}.advanced{margin:10px 0;background:var(--studio-surface);border-radius:12px}.advanced>summary,.cover-advanced>summary{padding:15px 20px;color:#57574f;font-size:13px;font-weight:600;cursor:pointer}.advanced>section{margin:0;padding-top:5px}.platform-pills{display:flex;gap:8px;flex-wrap:wrap}.platform-pills .el-checkbox{margin:0;padding:0 16px;border-radius:22px;background:#ecebe4;height:38px}.platform-pills .el-checkbox.is-checked{background:#252625}.platform-pills .el-checkbox__input{position:absolute;opacity:0}.platform-pills .el-checkbox__label{padding:0;color:#62635a}.platform-pills .el-checkbox.is-checked .el-checkbox__label{color:white}.task-cover-title{max-width:100%;margin-top:16px}.cover-advanced{margin-top:15px;border-top:1px solid var(--studio-border)}.cover-advanced>summary{padding-left:0}.cover-live,.subtitle-preview{background:#262a27}.el-button:focus-visible,.nav:focus-visible,summary:focus-visible{outline:2px solid #b76845;outline-offset:2px}@media(max-width:1000px){.create-shell{grid-template-columns:minmax(0,1fr) 190px}.preview-device{margin:12px auto;max-height:220px}}@media(max-height:850px){.preview-device{max-height:190px}}@media(max-width:720px){.create-shell{grid-template-columns:1fr}.create-side{position:static;grid-row:1}.side-preview{display:none}.config-selects{grid-template-columns:1fr}.content{padding:20px 14px}aside{width:110px}.nav{font-size:12px}}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
</style>

<style>
/* Compact desktop rhythm; content keeps natural height and scrolls when needed. */
header{height:42px;padding:0 26px}.content{padding:14px 26px 28px}.heading{margin-bottom:12px}.heading h1{font-size:22px;margin-bottom:3px}.heading p{font-size:12px}.heading .eyebrow{margin-bottom:3px}aside{padding-top:20px}.brand{padding-bottom:22px}.nav{padding:10px 12px}
.create-shell{gap:16px;grid-template-columns:minmax(0,2.1fr) minmax(200px,1fr)}.create-form{padding:4px 8px;border-radius:16px}.create-form>section{padding:10px 14px}.section-title{margin-bottom:7px}.section-title h2{font-size:14px}.section-title p{font-size:11px}.materials{gap:16px}.materials label,.config-selects label,.aspect-setting label,.task-cover-title label{margin-bottom:4px}.materials .helper{margin:5px 0 0}.materials .el-textarea__inner{min-height:96px!important;height:96px;resize:vertical}.video-box{height:96px}.placeholder{padding:2px}.placeholder .video-icon{font-size:16px;line-height:18px}.placeholder p{margin:0 0 3px}.placeholder .el-button{height:26px}.video-foot{margin-top:2px}.config-selects{gap:8px 16px;margin:0 0 3px}.config-selects + .el-button{height:22px}.aspect-setting{gap:12px;align-items:center}.aspect-setting p{margin:0}.platform-pills{gap:6px}.platform-pills .el-checkbox{height:29px;padding:0 13px}.task-cover-title{margin-top:8px}.cover-advanced{margin-top:7px}.advanced-group>summary,.advanced>summary,.cover-advanced>summary{cursor:pointer;color:#5e6057;font-size:12px;font-weight:600;padding:8px 14px}.advanced-group{border-top:1px solid #e7e5de}.advanced-group>.advanced{margin:0 8px}.advanced>section{margin:0;padding:8px 14px 14px}.bottom{margin-top:8px}.bottom p{margin:0;font-size:11px}
.side-preview{padding:13px 16px}.side-preview h2{font-size:14px}.side-preview p{margin:4px 0}.preview-device{margin:9px auto;max-height:240px}.side-create{padding:11px 14px;margin-top:8px}.side-create p{margin:5px 0}.side-create .el-button{height:36px}.task-row{padding:11px 16px;margin-bottom:7px}.task-row>div{min-width:0}.task-row strong,.filename{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.task-row .helper{margin:4px 0 0}
.el-input__wrapper,.el-select__wrapper,.el-textarea__inner{background:#f0efe9;box-shadow:0 0 0 1px transparent inset;border-radius:9px}.el-input__wrapper:hover,.el-select__wrapper:hover,.el-textarea__inner:hover{box-shadow:0 0 0 1px #d4d0c4 inset}.el-input__wrapper.is-focus,.el-select__wrapper.is-focused,.el-textarea__inner:focus{box-shadow:0 0 0 2px #b97050 inset}.el-input__wrapper,.el-select__wrapper{min-height:32px}.el-button:not(.is-link):not(.el-button--primary){background:#eeece5;border-color:transparent;color:#44463f;border-radius:9px}.el-button:not(.is-link):not(.el-button--primary):hover{background:#e5e1d7;color:#292a26}.el-button--primary{border-radius:10px}.el-button:focus-visible,.el-checkbox:focus-within{outline:2px solid #b76845;outline-offset:2px}
@media(max-height:850px){.preview-device{max-height:155px}.side-preview{padding:10px 14px}.side-create{padding:9px 12px}.create-form>section{padding-top:8px;padding-bottom:8px}}
@media(min-width:840px) and (max-width:950px){.materials{grid-template-columns:repeat(2,minmax(0,1fr))}.create-shell{grid-template-columns:minmax(0,1fr) 180px}.content{padding-left:18px;padding-right:18px}}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
</style>

<style>
@media(min-width:1100px){.config-selects{grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}.task-cover-title{display:flex;align-items:center;gap:10px}.task-cover-title label{margin:0;white-space:nowrap}.task-cover-title .el-input{flex:1;min-width:0}}
@media(max-height:850px){header{height:34px}.content{padding-top:8px}.heading{margin-bottom:8px}.heading .eyebrow{display:none}.heading h1{font-size:20px}.heading p{font-size:11px}.create-form>section{padding:6px 12px}.create-form .section-title{margin-bottom:5px}.create-form .section-title p{display:none}.materials .el-textarea__inner{min-height:80px!important;height:80px}.video-box{height:80px}.placeholder .video-icon{display:none}.placeholder p{font-size:10px}.placeholder .el-button{height:23px}.config-selects label,.materials label,.task-cover-title label,.aspect-setting label{font-size:12px;margin-bottom:3px}.config-selects + .el-button{height:19px}.side-preview p{font-size:10px}.side-preview{padding:9px 12px}.side-create{margin-top:6px}.cover-advanced{margin-top:3px}.cover-advanced>summary,.advanced-group>summary{padding-top:5px;padding-bottom:5px}}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
</style>

<style>
@media(min-width:840px) and (max-width:1099px){.config-selects>div{display:grid;grid-template-columns:60px minmax(0,1fr);align-items:center;gap:4px}.config-selects>div label{margin:0}.task-cover-title{display:flex;align-items:center;gap:8px}.task-cover-title label{margin:0;white-space:nowrap}.task-cover-title .el-input{flex:1;min-width:0}.aspect-setting{grid-template-columns:minmax(120px,.85fr) minmax(0,1fr);gap:8px}.aspect-setting .helper{font-size:10px;line-height:1.35}}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
</style>

<style>
/* Creation, finished video and per-platform editing remain separate workflows. */
.config-selects{grid-template-columns:repeat(2,minmax(0,1fr))}.config-actions{display:flex;flex-wrap:wrap;gap:6px 12px}.config-actions .el-button+.el-button{margin-left:0}.create-form .aspect-setting{margin-top:9px}.create-form .aspect-setting label{margin-bottom:4px}.preview-device{overflow:hidden}.preview-device video{object-fit:contain;background:#000}.heading-actions{display:flex;gap:8px;flex-wrap:wrap}.heading-actions .el-button+.el-button{margin-left:0}
.deliverable-grid,.cover-edit-grid{display:grid;grid-template-columns:minmax(280px,1fr) minmax(0,1.2fr);gap:16px;align-items:stretch}.final-video,.source-panel{background:#242524;color:#f7f5ec;border-radius:16px;padding:20px;margin:0}.final-video h2,.source-panel h2,.final-covers h2,.cover-edit-panel h2{font-size:16px;margin:5px 0}.final-video p,.source-panel p{font-size:12px;line-height:1.5;color:#b5b5a9}.final-video video{display:block;width:auto;height:auto;max-width:100%;max-height:min(42vh,350px);background:#353834;border-radius:10px;object-fit:contain;margin:14px auto}.final-video .final-meta{margin:5px 0}.final-covers,.cover-edit-panel{background:#faf9f5;border-radius:16px;padding:20px;margin:0}.final-header{display:flex;justify-content:space-between;gap:10px;align-items:start}.final-header .helper{margin:4px 0 12px}.final-cover-content,.cover-edit-content{display:grid;grid-template-columns:minmax(120px,200px) minmax(0,1fr);gap:20px;align-items:start}.final-cover-frame{width:100%;max-height:330px;background:#e7e5dc;border-radius:12px;display:grid;place-items:center;overflow:hidden;color:#7c7c72;font-size:12px}.final-cover-frame img{width:100%;height:100%;object-fit:contain}.final-cover-info h3{font-size:15px;margin:4px 0}.cover-status{font-size:12px;color:#af7557}.final-cover-info .el-button{display:block;margin:10px 0;max-width:100%}.no-platform{padding:36px 12px;color:#77766d;font-size:13px}.return-create{margin-top:14px}.task-id{margin-left:14px}.source-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.source-panel video{width:100%;height:min(38vh,310px);object-fit:contain;background:#353834;border-radius:10px}.source-panel .el-button{width:100%;margin-top:10px}.source-missing{display:grid;place-items:center;min-height:180px;background:#353834;border-radius:10px;color:#c7c7ba;font-size:12px}.cover-edit-form label{margin-top:12px;margin-bottom:6px}.cover-edit-form label:first-child{margin-top:0}.cover-edit-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-top:14px}.cover-edit-actions .el-button+.el-button{margin-left:0}.cover-editor-page>.helper{margin-top:8px}.cover-edit-form .el-input-number{width:150px;max-width:100%}.cover-edit-form .el-button{max-width:100%}.cover-edit-grid .final-cover-frame{max-width:200px}.el-dialog .cover-studio{margin-top:0}.el-dialog .advanced{margin:6px 0}
@media(max-width:950px){.deliverable-grid,.cover-edit-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.final-cover-content,.cover-edit-content{grid-template-columns:minmax(100px,140px) minmax(0,1fr);gap:12px}.config-selects{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:720px){.deliverable-grid,.cover-edit-grid{grid-template-columns:1fr}.heading-actions{margin-top:8px}.result-heading{align-items:start;flex-direction:column}.final-video video,.source-panel video{height:240px}.final-cover-content,.cover-edit-content{grid-template-columns:120px minmax(0,1fr)}.task-id{display:block;margin:8px 0}.config-selects>div{display:block}}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
</style>
<style>
.creation-heading-side{display:flex;align-items:center;gap:8px}.creation-mascot{width:68px;height:68px;object-fit:contain}@media(max-height:850px){.creation-mascot{width:48px;height:48px}}@media(max-width:720px){.creation-mascot{width:38px;height:38px}}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
</style>
<style>
.platform-pills .el-checkbox__input{pointer-events:none}.platform-pills .el-checkbox{cursor:pointer}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
</style>
<style>
@media(max-width:950px){.cover-edit-content{grid-template-columns:1fr}.cover-edit-grid .final-cover-frame{max-width:140px}.cover-edit-form .el-input{width:100%}.final-header{flex-wrap:wrap}.final-header .helper{margin-bottom:4px}}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
</style>
<style>
.nav{display:flex;align-items:center;gap:10px}.nav .el-icon{font-size:18px;flex:none}.el-button .el-icon{font-size:16px;margin-right:5px}.el-button .el-icon:last-child:not(:first-child){margin:0 0 0 5px}.video-icon .el-icon{font-size:24px;color:#807e74}.preview-empty .el-icon{font-size:28px}.tasks-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(225px,1fr));gap:14px}.task-card{background:#faf9f5;border:1px solid #e7e4db;border-radius:14px;padding:9px;min-width:0}.task-thumbnail{height:130px;background:#e8e6de;border-radius:9px;position:relative;overflow:hidden}.task-thumbnail img{width:100%;height:100%;object-fit:cover}.task-placeholder{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;color:#777a70;font-size:12px}.task-placeholder .el-icon{font-size:26px}.task-status{position:absolute;right:8px;top:8px;background:#faf9f5;color:#4e514a;border-radius:12px;padding:3px 8px;font-size:11px}.task-card-body{padding:8px 3px 2px}.task-name{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px}.task-card-body .helper{margin:4px 0 8px}.task-card-actions{display:flex;align-items:center;justify-content:space-between;border-top:1px solid #eceae3;padding-top:5px}.task-card-actions .el-button+.el-button{margin:0}.el-color-picker__color{border:1px solid #aaa79d!important}.el-select__caret{font-size:16px}.el-button:disabled{opacity:.6}@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}
.export-destination{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#faf9f5;border-radius:12px;padding:10px 16px;margin-bottom:12px}.export-destination>div:first-child{min-width:0}.export-destination p{margin:3px 0 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.export-destination>div:last-child{display:flex;flex-wrap:wrap;gap:8px}.export-destination .el-button+.el-button{margin-left:0}@media(max-width:720px){.export-destination{align-items:flex-start;flex-direction:column}}
.cover-quick-style{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}.cover-color-indicator{width:17px;height:17px;border:1px solid #aaa79d;border-radius:4px;flex:none}
</style>

<style src="./studio-theme.css"></style>
<style src="./creation-page.css"></style>
<style src="./result-page.css"></style>
<style src="./cover/stage3.css"></style>

<style>
.template-picker-row{display:flex;align-items:end;gap:16px;margin:0 0 10px}.template-picker-row>div{flex:1;min-width:0}.template-picker-row label{display:block;margin-bottom:5px;font-weight:600}.template-picker-row .el-select{width:100%}.template-draft-help,.template-draft-notice{font-size:var(--font-small,14px);line-height:1.5;color:var(--color-muted,#68625a);margin:6px 0 12px}.template-draft-notice{color:var(--color-accent,#c45822)}@media(max-width:900px){.template-picker-row{align-items:stretch;flex-direction:column;gap:8px}.template-picker-row>.el-button{align-self:flex-start}}
</style>

<style>
.app.stage5-mode{height:100dvh;min-height:0;color:var(--v12-text-primary);background:radial-gradient(ellipse 50% 75% at 100% 0%,color-mix(in srgb,var(--v12-glow-butter) 58%,transparent),transparent),linear-gradient(135deg,var(--v12-bg-base),var(--v12-bg-mist));}
.app.stage5-mode .stage1-home-content{min-height:0;padding:0;overflow:hidden;}
</style>
