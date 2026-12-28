const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, net, shell, nativeImage, clipboard } = require('electron');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { Readable } = require('node:stream');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { createLibrary } = require('./material-library.cjs');
const { validId: validTaskId, trashTask } = require('./task-safety.cjs');
const { createExportService } = require('./core/export-service.cjs');
const { createWorkspaceSettings } = require('./core/workspace-settings.cjs');
const { createTaskRepository } = require('./core/task-repository.cjs');
const { createArchiveService } = require('./core/archive-service.cjs');
const { createRuntimeLocator } = require('./core/runtime-locator.cjs');
const { runBackend, abortError } = require('./core/backend-runner.cjs');
const { createTaskService } = require('./core/task-service.cjs');
const { hashFile } = require('./core/asset-integrity.cjs');
const { createTemplateResolver, templateError, emptyAssets } = require('./core/template-resolver.cjs');
const { createTtsConnections } = require('./tts-connections.cjs');
const { normalizeVoiceSettings, normalizeSelection, selectionFromVoice, requireImplemented, EDGE_VOICE } = require('./core/tts-selection.cjs');
const { createTtsMutation } = require('./core/tts-mutation.cjs');
const { createNarrationService, validateArtifact } = require('./core/narration-service.cjs');
const { flushTimings } = require('./core/performance-timing.cjs');
const { splitStage, normalizeProject, canonicalNarrationRequest } = require('./core/project-model.cjs');
const { createStageSession } = require('./stage-session.cjs');
const { createPreviewService } = require('./core/preview-service.cjs');
const { createFrontendPreviewService } = require('./core/frontend-preview-service.cjs');
const { createLabelService } = require('./core/label-service.cjs');
const { statSync } = require('node:fs');
const { videoPath, readVideoClipboard } = require('./core/video-clipboard.cjs');
const { configureProfile } = require('./core/profile-root.cjs');
const launchProfile = configureProfile(app);
// Preserve the development version's logo and mask settings in the packaged build.
app.setPath('userData', path.join(app.getPath('appData'), 'short-video-desktop'));
const library = createLibrary(app.getPath('userData'));
const ttsConnections = createTtsConnections(app.getPath('userData'));
const ttsMutation = createTtsMutation(app.getPath('userData'));
async function validateConnectionVoice(settings) {
  const voice = normalizeVoiceSettings(settings);
  if (voice.provider === 'connection' && !(await ttsConnections.list()).some(item => item.id === voice.connectionId)) throw Object.assign(new Error('配音服务连接不存在，请在素材库中重新选择。'), { code: 'CONNECTION_NOT_FOUND' });
}
async function bindConnectionVoice(settings) {
  const voice = normalizeVoiceSettings(settings);
  if (voice.provider !== 'connection') return voice;
  const item = (await ttsConnections.list()).find(item => item.id === voice.connectionId);
  if (!item || !item.implemented) throw Object.assign(new Error('请先配置硅基流动服务连接。'), { code:'CONNECTION_UNAVAILABLE' });
  return { ...voice, connectionRevision: item.revision };
}
async function connectionIssue(settings) {
  if (settings?.provider !== 'connection') return '';
  const item = (await ttsConnections.list()).find(item => item.id === settings.connectionId);
  return !item ? '服务连接已删除' : !item.implemented ? '服务连接尚未接入' : !item.hasKey ? '请先配置 API Key' : '';
}

protocol.registerSchemesAsPrivileged([{ scheme: 'studio-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);
const files = new Map();
const videoSourceTokens = new Set();
const {createLibraryMusicPreview}=require('./core/library-music-preview.cjs');
const libraryMusicPreview=createLibraryMusicPreview({root:path.join(app.getPath('temp'),'chengying-library-preview'),runtime:createRuntimeLocator({appRoot:path.join(__dirname,'..'),isPackaged:app.isPackaged,resourcesPath:process.resourcesPath}),runner:ownedBackend,
  resolveUrl(value){try{const url=new URL(value),file=url.protocol==='studio-media:'&&url.hostname==='local'&&!url.search&&!url.hash?files.get(url.pathname.slice(1)):null;return file&&['.mp3','.wav','.m4a','.aac','.ogg','.flac'].includes(path.extname(file).toLowerCase())?file:null;}catch{return null;}},
  mediaUrl,revokeUrl(url){files.delete(new URL(url).pathname.slice(1));}});
const pendingVideoPreviews = new Map();
let selectedVideo = null, selectedMusic = null, lastFolder = null, running = false, exportBusy = false;
let selectedSubtitleMask = null;
let selectedAssetHashes = emptyAssets(), appliedTemplateRef = null, draftEpoch = 0, draftMutationBusy = false, voiceCatalogueLive = false;
let librarySelectedMusic = null;
const taskRoot = () => path.join(app.getPath('documents'), '短视频工作台', '任务');
const labelCacheDir = path.join(app.getPath('userData'), 'label-cache');
const workspaceSettings = createWorkspaceSettings({ userDataDir: app.getPath('userData'), defaultArchiveRoot: taskRoot() });
const taskRepository = createTaskRepository({ settings: workspaceSettings, userDataDir: app.getPath('userData') });
const archiveService = createArchiveService({ repository: taskRepository });
const runtime = createRuntimeLocator({ appRoot: path.join(__dirname, '..'), resourcesPath: process.resourcesPath, isPackaged: app.isPackaged });
const narrationService = createNarrationService({ userDataDir: app.getPath('userData'), runtime, runner: ownedBackend, resolveConnection: id => ttsConnections.resolve(id) });
const stageSession = createStageSession({ userDataDir: app.getPath('userData'), runtime, runner: ownedBackend, narration: narrationService,
  mediaUrl, sourceUrl: sourceVideoUrl, revokeUrl: url => { const token = new URL(url).pathname.slice(1); files.delete(token); videoSourceTokens.delete(token); },
  getEpoch: () => draftEpoch, send: (owner, channel, value) => sendTo(BrowserWindow.getAllWindows().find(win => win.webContents.id === owner)?.webContents, channel, value) });
const {authorizePreviewAssets}=require('./preview-assets.cjs');
const {createSamplePreview}=require('./core/sample-preview.cjs');
const samplePreview=createSamplePreview({narration:narrationService,getEpoch:()=>draftEpoch});
const previewService = createPreviewService({ userDataDir:app.getPath('userData'),runtime,runner:ownedBackend,
  labelCacheDir, mediaUrl, revokeUrl:url=>{files.delete(new URL(url).pathname.slice(1));}, getEpoch:()=>draftEpoch,
  isBusy:()=>running||exportBusy||draftMutationBusy||quitting,
  send:(owner,event)=>sendTo(BrowserWindow.getAllWindows().find(win=>win.webContents.id===owner)?.webContents,'preview-progress',event),
  resolveSnapshot:async(request,owner,options)=>{
    if(request.basis==='sample'&&request.mode!=='music'){
      requireImplemented(request.tts);
      if(normalizeSelection(request.tts).provider==='edge'&&!availableVoices.some(row=>row.id===request.voice))throw new Error('此配音音色暂不可用，请重新选择。');
    }
    const snapshot=request.basis==='sample'?await samplePreview(request,owner,options):await stageSession.previewSnapshot(request,owner);
    try{return await authorizePreviewAssets({request,snapshot,hashFile,getAssets:()=>({musicPath:selectedMusic,subtitleMaskPath:selectedSubtitleMask,musicHash:selectedAssetHashes.music,subtitleMaskHash:selectedAssetHashes.subtitleMask})});}
    catch(error){snapshot.release?.();throw error;}
  },
});
const frontendPreviewService=createFrontendPreviewService({userDataDir:app.getPath('userData'),runtime,runner:ownedBackend,getEpoch:()=>draftEpoch,
  isBusy:()=>running||exportBusy||draftMutationBusy||quitting,resolveSnapshot:(request,owner)=>stageSession.frontendSnapshot(request,owner),
  getAssets:()=>({musicPath:selectedMusic,subtitleMaskPath:selectedSubtitleMask,musicHash:selectedAssetHashes.music,subtitleMaskHash:selectedAssetHashes.subtitleMask}),
  mediaUrl,revokeUrl:url=>files.delete(new URL(url).pathname.slice(1))});
const labelService=createLabelService({userDataDir:app.getPath('userData'),runtime,runner:ownedBackend,getEpoch:()=>draftEpoch,
  isBusy:()=>running||exportBusy||draftMutationBusy||quitting,mediaUrl,revokeUrl:url=>files.delete(new URL(url).pathname.slice(1))});
const voicePreviewUrls=new Map(),voicePreviewTurns=new Map();
function clearVoicePreviews(owner){for(const [id,item]of voicePreviewUrls)if(owner===undefined||id===owner){files.delete(new URL(item.url).pathname.slice(1));item.release?.();voicePreviewUrls.delete(id);}}
const taskService = createTaskService({ settings: workspaceSettings, repository: taskRepository, archiveService, narration: narrationService, userDataDir: app.getPath('userData'), runtime, runner: ownedBackend, labelCacheDir });
const templateResolver = createTemplateResolver({ library, userDataDir: app.getPath('userData'), getVoices: () => ({ live: voiceCatalogueLive, voices: availableVoices }) });
let activeJob = null, activeJobController = null, quitting = false;
let activeJobState = null;
const cleanupOwners = new Map();
let draftDirty = false;
const ownedControllers = new Set(), ownedWork = new Set();
function handleOwned(name, handler) {
  ipcMain.handle(name, (...args) => {
    if (quitting) return { error: '应用正在退出，请稍后重试。', code: 'APP_QUITTING' };
    const work = Promise.resolve().then(() => handler(...args));
    ownedWork.add(work);
    return work.finally(() => ownedWork.delete(work));
  });
}
function ownedBackend(spec, options = {}) {
  if (quitting) return Promise.reject(abortError());
  const controller = new AbortController(), relay = () => controller.abort();
  options.signal?.addEventListener('abort', relay, { once: true });
  if (options.signal?.aborted) controller.abort();
  ownedControllers.add(controller);
  const work = runBackend(spec, { ...options, signal: controller.signal }).finally(() => {
    ownedControllers.delete(controller); ownedWork.delete(work); options.signal?.removeEventListener('abort', relay);
  });
  ownedWork.add(work); return work;
}
async function stopOwnedWork() {
  try {
  activeJobController?.abort();
  await libraryMusicPreview.close();
  await previewService.close();
  await frontendPreviewService.close();clearVoicePreviews();
  labelService.close();
  await stageSession.retire(-1);
  for (const controller of ownedControllers) controller.abort();
  await narrationService.close();
  await Promise.allSettled([activeJob, ...ownedWork].filter(Boolean));
  } finally { await flushTimings(1000); }
}

const pendingThumbnails = new Map();
let thumbnailQueue = Promise.resolve();
async function acquireTaskLock(id) { return taskService.lockTask(id); }
async function readTask(id, action = 'view') {
  if (!validTaskId(id)) throw new Error('任务编号无效');
  const entry = await taskRepository.locate(id);
  await taskRepository.assertCapability(entry, action);
  return { folder: entry.folder, data: entry.data, entry };
}
async function readTaskFolder(folder, action = 'view') {
  if (!folder) throw new Error('请先打开任务。');
  const resolved = await readTask(path.basename(folder), action);
  if (path.resolve(resolved.folder).toLowerCase() !== path.resolve(folder).toLowerCase()) throw new Error('任务位置已改变，请重新打开。');
  return resolved;
}
async function optionalTaskFile(entry, relative) {
  try { return await taskRepository.safeFile(entry, relative); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function sendTo(sender, channel, value) {
  if (!sender || sender.isDestroyed?.()) return;
  try { sender.send(channel, value); } catch {}
}
async function inspectTask(event, id) {
  const { entry, data, folder } = await readTask(id);
  const [scriptFile, final] = await Promise.all([
    optionalTaskFile(entry, '口播稿.txt'), optionalTaskFile(entry, '成片/final.mp4'),
  ]);
  return { id, kind: entry.kind, capabilities: entry.capabilities, name: data.name || id, status: data.status,
    script: scriptFile ? await fs.readFile(scriptFile, 'utf8') : '',
    result: final ? { video: mediaUrl(final), report: data.report || {}, folder } : null,
    warning: entry.warning || (entry.kind === 'future' ? '此任务来自较新版本，当前只读。' : '') };
}
function stopWorker() { activeJobController?.abort(); }
const fallbackVoices = ['zh-CN-XiaoxiaoNeural', 'zh-CN-XiaoyiNeural', 'zh-CN-YunxiNeural', 'zh-CN-YunyangNeural'].map(id => ({ id, gender: '', locale: 'zh-CN' }));
let availableVoices = fallbackVoices;
const projectSongs = 'D:\\vscode\\02项目\\MoneyPrinterTurbo\\resource\\songs';
function mediaUrl(file) { const id = randomUUID(); files.set(id, file); return `studio-media://local/${id}`; }
function sourceVideoUrl(file) { const url = mediaUrl(file); videoSourceTokens.add(new URL(url).pathname.slice(1)); return url; }
function backendCommand(kind, args) { return runtime.backend(kind, args); }
function voiceProcess(args) { return ownedBackend(backendCommand('voice', args)); }
function draftPaths() { return { music: selectedMusic, subtitleMask: selectedSubtitleMask }; }
function assignDraftPaths(paths) { selectedMusic = paths.music; selectedSubtitleMask = paths.subtitleMask; }
function handleDraft(name, handler) {
  ipcMain.handle(name, async (...args) => {
    if (draftMutationBusy || running || exportBusy || quitting) return { error: '制作配置正在切换或任务正在处理，请稍后重试。', code: 'DRAFT_BUSY' };
    draftMutationBusy = true;
    const before = draftPaths(), hashes = { ...selectedAssetHashes }, reference = appliedTemplateRef;
    try {
      await previewService.retire();
      await frontendPreviewService.retire();clearVoicePreviews();
      const response = await handler(...args);
      if (response?.error) { assignDraftPaths(before); selectedAssetHashes = hashes; appliedTemplateRef = reference; return response; }
      if (!['library-use-template', 'new-draft', 'load-task'].includes(name)) {
        const after = draftPaths(), next = { ...selectedAssetHashes };
        const musicChosen = ['select-music', 'select-project-music', 'library-use-music'].includes(name) && !!response?.url;
        for (const role of Object.keys(after)) if (after[role] !== before[role] || role === 'music' && musicChosen) next[role] = after[role] ? await hashFile(after[role]) : null;
        selectedAssetHashes = next;
      }
      return response;
    } catch (error) {
      assignDraftPaths(before); selectedAssetHashes = hashes; appliedTemplateRef = reference;
      return { error: error.message, code: error.code || 'ASSET_UNAVAILABLE' };
    } finally { draftMutationBusy = false; }
  });
}
function publicPrepared(prepared, epoch) {
  const assets = {};
  for (const [role, item] of Object.entries(prepared.assets)) assets[role] = !item ? null : role === 'font'
    ? { id: item.id || null, name: item.name, bytes: item.bytes }
    : { ...(role === 'music' ? {} : { id: item.id || null }), name: item.name, url: mediaUrl(item.file) };
  return { draftEpoch: epoch, templateRef: prepared.templateRef, settings: prepared.settings, assets, assetHashes: prepared.assetHashes, warning: prepared.warning || '' };
}
function commitPrepared(prepared) {
  assignDraftPaths(Object.fromEntries(Object.keys(emptyAssets()).map(role => [role, prepared.assets[role]?.file || null])));
  selectedAssetHashes = { ...prepared.assetHashes }; appliedTemplateRef = prepared.templateRef ? { ...prepared.templateRef } : null;
}
async function templateView(item) {
  try {
    const resolved = await library.resolveTemplate(item.id);
    const unavailableReason = await connectionIssue(resolved.item.settings.voice);
    return { ...resolved.item, missingAssets: [], invalidAssets: [], unavailableReason, previewUrl: resolved.assets.music ? mediaUrl(resolved.assets.music.file) : '' };
  } catch (error) {
    const invalid = /校验|篡改|变化|不一致|损坏|hash/i.test(error.message);
    return { ...item, missingAssets: invalid ? [] : [error.message], invalidAssets: invalid ? [error.message] : [], previewUrl: '' };
  }
}
function makeWindow() {
  const win = new BrowserWindow({ width: 1300, height: 900, minWidth: 840, minHeight: 650, ...(launchProfile?.headless ? { show: false, skipTaskbar: true } : {}), autoHideMenuBar: true, icon: path.join(__dirname, 'assets/icons/video-studio.ico'), backgroundColor: '#FCFBFC', title: '成映', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  if (launchProfile?.headless) win.webContents.setAudioMuted(true);
  const musicPreviewOwner=win.webContents?.id;
  win.on('closed',()=>{if(musicPreviewOwner!==undefined){libraryMusicPreview.release(musicPreviewOwner).catch(()=>{});frontendPreviewService.retire(musicPreviewOwner).catch(()=>{});labelService.retire(musicPreviewOwner);clearVoicePreviews(musicPreviewOwner);}});
  win.removeMenu();
  win.setMenuBarVisibility(false);
  let confirmingClose = false, allowClose = false;
  win.on('close', event => {
    if (!draftDirty || quitting || allowClose) return;
    event.preventDefault();
    if (confirmingClose) return;
    confirmingClose = true;
    dialog.showMessageBox(win, { type: 'question', title: '关闭工作台', message: '当前阶段编辑尚未生成，确认关闭？',
      buttons: ['继续编辑', '关闭'], defaultId: 0, cancelId: 0, noLink: true }).then(({ response }) => {
      if (response === 1) { allowClose = true; win.close(); }
    }).finally(() => { confirmingClose = false; });
  });
  win.loadFile(path.join(__dirname, '../dist/index.html'));
}
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  if (process.platform === 'win32') app.setAppUserModelId('local.shortvideostudio.desktop');
  const libraryCall = fn => async (_event, ...args) => {
    try { return await fn(...args); } catch (error) { return { error: error.message }; }
  };
  const templateCall = fn => async (_event, ...args) => {
    try { return await fn(...args); } catch (error) { return { error: error.message, code: error.code || 'INVALID_TEMPLATE' }; }
  };
  const knownMusic = async file => {
    const data = await library.list();
    return file === librarySelectedMusic || data.configs.some(item => item.type === 'music' && item.settings.sourcePath === file)
      || data.templates.some(item => item.settings.music.sourcePath === file);
  };
  ipcMain.handle('library-save-template', templateCall(request => ttsMutation(async () => {
    const input = JSON.parse(JSON.stringify(request));
    if (input?.settings?.music?.sourcePath === 'selected') {
      if (!librarySelectedMusic) throw templateError('ASSET_UNAVAILABLE', '请先选择背景音乐。');
      input.settings.music.sourcePath = librarySelectedMusic;
    }
    if (input?.settings?.music?.sourcePath && !await knownMusic(input.settings.music.sourcePath)) throw templateError('ASSET_UNAVAILABLE', '请选择已知的背景音乐后保存。');
    await validateConnectionVoice(input?.settings?.voice);
    return { item: await templateView(await library.saveTemplate(input)) };
  })));
  ipcMain.handle('library-delete-template', templateCall(request => ttsMutation(() => library.removeTemplate(request))));
  ipcMain.handle('library-set-default-template', templateCall(request => ttsMutation(async () => {
    if (request?.id) {
      const voice = (await library.resolveTemplate(request.id)).item.settings.voice;
      await bindConnectionVoice(voice);
      if (await connectionIssue(voice)) throw Object.assign(new Error('请先配置可用的配音服务连接。'), { code:'CONNECTION_UNAVAILABLE' });
    }
    return library.setDefaultTemplate(request?.id);
  })));
  ipcMain.handle('tts-list-connections', templateCall(async () => ({ items: await ttsConnections.list() })));
  ipcMain.handle('tts-save-connection', templateCall(data => ttsMutation(async () => ({ item: await ttsConnections.save(data) }))));
  ipcMain.handle('tts-delete-connection', templateCall(data => ttsMutation(async () => {
    const input = { ...data, id: typeof data?.id === 'string' ? data.id.toLowerCase() : data?.id };
    const matches = value => typeof value === 'string' && value.toLowerCase() === input.id;
    const current = await library.list();
    if (current.configs.some(item => item.type === 'voice' && item.settings?.provider === 'connection' && matches(item.settings.connectionId))
      || current.templates.some(item => item.settings?.voice?.provider === 'connection' && matches(item.settings.voice.connectionId))) throw Object.assign(new Error('服务连接仍被配音预设或成套模板引用，请先修改或删除相关配置。'), { code: 'CONNECTION_IN_USE' });
    return ttsConnections.remove(input);
  })));
  ipcMain.handle('get-draft-state', () => ({ draftEpoch }));
  handleDraft('library-use-template', templateCall(async request => {
    if (!request || request.draftEpoch !== draftEpoch) throw templateError('STALE_DRAFT', '当前草稿已改变，请重新套用模板。');
    const epoch = draftEpoch, prepared = await templateResolver.prepareTemplate(request);
    prepared.settings.voice = await bindConnectionVoice(prepared.settings.voice);
    if (epoch !== draftEpoch || quitting) throw templateError('STALE_DRAFT', '当前草稿已改变，请重试。');
    const response = publicPrepared(prepared, epoch);
    commitPrepared(prepared); return response;
  }));
  handleDraft('new-draft', templateCall(async request => {
    if (!request || request.expectedDraftEpoch !== draftEpoch) throw templateError('STALE_DRAFT', '当前草稿已改变，请重试。');
    const epoch = draftEpoch, prepared = await templateResolver.prepareNewDraft();
    prepared.settings.voice = await bindConnectionVoice(prepared.settings.voice);
    if (epoch !== draftEpoch || quitting) throw templateError('STALE_DRAFT', '当前草稿已改变，请重试。');
    const response = publicPrepared(prepared, epoch + 1);
    commitPrepared(prepared); selectedVideo = null; lastFolder = null;
    for (const token of videoSourceTokens) files.delete(token);
    videoSourceTokens.clear(); draftEpoch++;
    draftDirty = false; await stageSession.retire(draftEpoch);
    return response;
  }));
  ipcMain.handle('library-list', libraryCall(async () => {
    const migration = await library.migrateLegacy();
    await library.ensureBuiltinPresets();
    const data = await library.list();
    data.warnings = [...(data.warnings || []), ...(migration.warnings || [])];
    data.templates = await Promise.all(data.templates.map(templateView));
    const defaultItem = data.templates.find(item => item.id === data.defaultTemplateId);
    if (data.defaultTemplateId && (!defaultItem || defaultItem.missingAssets.length || defaultItem.invalidAssets.length || defaultItem.unavailableReason)) data.warnings.push('默认模板不可用，新建任务将使用基础配置，请检查成套模板。');
    data.configs = await Promise.all(data.configs.map(async item => {
      const missingAssets = [];
      for (const [key, label] of [['maskImageId', '蒙版图片'], ['ipImageId', 'IP 图片']]) {
        const id = item.settings[key];
        if (id && !data.images.some(x => x.id === id && !x.missing)) missingAssets.push(label);
      }
      if (item.settings.customFontId && !data.fonts.some(x => x.id === item.settings.customFontId && !x.missing)) missingAssets.push('字体');
      let previewUrl = '';
      if (item.type === 'music' && item.settings.sourcePath) {
        const available = await fs.stat(item.settings.sourcePath).then(x => x.isFile()).catch(() => false);
        if (!available) missingAssets.push('背景音乐'); else previewUrl = mediaUrl(item.settings.sourcePath);
      }
      const unavailableReason = item.type === 'voice' ? await connectionIssue(item.settings) : '';
      return { ...item, missingAssets, unavailableReason, ...(item.type === 'music' ? { previewUrl } : {}) };
    }));
    data.images = await Promise.all(data.images.map(async item => {
      const { file, ...safe } = item;
      return { ...safe, url: item.missing ? '' : mediaUrl(await library.imagePath(item.id)) };
    }));
    data.fonts = data.fonts.map(({ file, ...safe }) => safe);
    return data;
  }));
  ipcMain.handle('library-save-config', templateCall(data => ttsMutation(async () => {
    if (data?.type === 'voice') await validateConnectionVoice(data.settings);
    if (data?.type === 'music' && data.settings?.sourcePath === 'selected') {
      if (!librarySelectedMusic) throw new Error('请先选择背景音乐。');
      data = { ...data, settings: { ...data.settings, sourcePath: librarySelectedMusic } };
    }
    if (data?.type === 'music' && data.settings?.sourcePath) {
      const stored = (await library.list()).configs.some(x => x.type === 'music' && x.settings.sourcePath === data.settings.sourcePath);
      if (data.settings.sourcePath !== librarySelectedMusic && !stored) throw new Error('请先选择有效的背景音乐。');
    }
    return library.saveConfig(data);
  })));
  ipcMain.handle('library-delete-config', libraryCall(id => ttsMutation(() => library.removeConfig(id))));
  handleDraft('library-use-music', libraryCall(async id => {
    const item = (await library.list()).configs.find(x => x.id === id && x.type === 'music');
    const file = item?.settings?.sourcePath;
    if (!file || !await fs.stat(file).then(x => x.isFile()).catch(() => false)) throw new Error('背景音乐文件缺失，请重新选择。');
    selectedMusic = file;
    return { name: path.basename(file), url: mediaUrl(file) };
  }));
  ipcMain.handle('library-select-music', libraryCall(async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '音频', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg'] }] });
    if (result.canceled || !result.filePaths[0]) return { cancelled: true };
    librarySelectedMusic = result.filePaths[0];
    return { name: path.basename(librarySelectedMusic), url: mediaUrl(librarySelectedMusic) };
  }));
  ipcMain.handle('library-select-project-music', libraryCall(async name => {
    if (typeof name !== 'string' || name !== path.basename(name) || !/\.(mp3|wav|m4a|aac|ogg)$/i.test(name)) throw new Error('音乐名称无效。');
    const file = path.join(projectSongs, name);
    if (!await fs.stat(file).then(x => x.isFile()).catch(() => false)) throw new Error('项目音乐不可用。');
    librarySelectedMusic = file; return { name, url: mediaUrl(file) };
  }));
  ipcMain.handle('library-rename-image', libraryCall((id, name) => library.renameImage(id, name)));
  ipcMain.handle('library-delete-image', libraryCall(id => library.removeImage(id)));
  handleDraft('library-use-subtitle-mask', libraryCall(async id => {
    if (!id) { selectedSubtitleMask = null; return { ok: true }; }
    const item = (await library.list()).images.find(x => x.id === id && x.category === 'background');
    if (!item || item.missing) throw new Error('字幕蒙版图片缺失，请重新选择。');
    const file = await library.imagePath(id);
    selectedSubtitleMask = file;
    return { name: item.name, url: mediaUrl(file) };
  }));
  ipcMain.handle('library-import-image', libraryCall(async category => {
    if (category !== 'background') throw new Error('图片分类无效。');
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (result.canceled || !result.filePaths[0]) return { cancelled: true };
    const source = result.filePaths[0], stat = await fs.stat(source);
    if (!stat.isFile() || stat.size > 20 * 1024 * 1024) throw new Error('图片必须小于 20 MB。');
    const image = nativeImage.createFromPath(source), { width, height } = image.getSize();
    if (image.isEmpty() || !width || !height || width * height > 25000000) throw new Error('图片无效或尺寸过大。');
    const item = await library.importImage({ name: path.basename(source), category, bytes: image.toPNG() });
    const { file, ...safe } = item;
    return { ...safe, url: mediaUrl(await library.imagePath(item.id)) };
  }));
  protocol.handle('studio-media', async request => {
    const id = new URL(request.url).pathname.slice(1);
    const file = files.get(id);
    if (!file) return new Response('Not found', { status: 404 });
    const types = { '.mp4':'video/mp4', '.mov':'video/quicktime', '.mkv':'video/x-matroska', '.avi':'video/x-msvideo', '.wav':'audio/wav' };
    const type = types[path.extname(file).toLowerCase()];
    if (!type) return net.fetch(pathToFileURL(file).toString(), { headers: request.headers });
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile() || !stat.size) return new Response('Not found', { status: 404 });
      let start = 0, end = stat.size - 1, status = 200;
      const range = request.headers.get('range');
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!match || (!match[1] && !match[2])) return new Response(null, { status:416, headers:{'Content-Range':`bytes */${stat.size}`} });
        if (!match[1]) { const suffix = Number(match[2]); start = Math.max(0, stat.size - suffix); }
        else { start = Number(match[1]); if (match[2]) end = Math.min(Number(match[2]), end); }
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= stat.size) return new Response(null, { status:416, headers:{'Content-Range':`bytes */${stat.size}`} });
        status = 206;
      }
      const headers = {'Content-Type':type, 'Accept-Ranges':'bytes', 'Content-Length':String(end - start + 1)};
      if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
      return new Response(request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(file, {start, end})), { status, headers });
    } catch { return new Response('Not found', { status:404 }); }
  });
  handleDraft('select-video', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '视频', extensions: ['mp4', 'mov', 'mkv', 'avi'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    selectedVideo = result.filePaths[0];
    return { name: path.basename(selectedVideo), url: sourceVideoUrl(selectedVideo), size: (await fs.stat(selectedVideo)).size };
  });
  handleDraft('clear-video', () => {
    if (running || exportBusy) return { error: '请等待当前任务完成后再移除视频。' };
    selectedVideo = null;
    return { ok: true };
  });
  handleDraft('select-stage-video', async (event, request) => {
    if (request?.draftEpoch !== draftEpoch) throw templateError('STALE_DRAFT', '当前稿件已改变，请重试。');
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '视频', extensions: ['mp4', 'mov', 'mkv', 'avi'] }] });
    if (result.canceled || !result.filePaths[0]) return { cancelled: true };
    const chosen = await stageSession.authorize(result.filePaths[0], event.sender.id);
    if (!selectedVideo) selectedVideo = result.filePaths[0];
    return { source: chosen, draftEpoch };
  });
  handleDraft('paste-stage-video', async (event, request) => {
    if (request?.draftEpoch !== draftEpoch) throw templateError('STALE_DRAFT', '当前稿件已改变，请重试。');
    const file = request.file === undefined ? readVideoClipboard(clipboard) : videoPath(request.file);
    if (!file) return { empty: true };
    const chosen = await stageSession.authorize(file, event.sender.id, request.draftEpoch);
    if (request.draftEpoch !== draftEpoch) throw templateError('STALE_DRAFT', '当前稿件已改变，请重试。');
    if (!selectedVideo) selectedVideo = file;
    return { source: chosen, draftEpoch };
  });
  const stageCall = handler => async (event, request) => {
    try {
      if (running || exportBusy || draftMutationBusy) throw templateError('DRAFT_BUSY', '正在处理任务，请稍后操作。');
      return await handler(event, request);
    } catch (error) { return { error: error.message, code: error.code, ...(request ? { draftEpoch: request.draftEpoch, stageId: request.stageId, speechRevision: request.speechRevision, requestId: request.requestId, previewRevision: request.previewRevision } : {}) }; }
  };
  handleOwned('prepare-audio-preview', stageCall((event,request)=>previewService.prepareAudio(request,event.sender.id)));
  handleOwned('prepare-boundary-preview', stageCall((event,request)=>previewService.prepareBoundary(request,event.sender.id)));
  handleOwned('prepare-publish-preview', stageCall((event,request)=>previewService.preparePublish(request,event.sender.id)));
  handleOwned('prepare-stage-label', stageCall((event,request)=>labelService.prepare(request,event.sender.id)));
  handleOwned('prepare-frontend-preview',stageCall((event,request)=>frontendPreviewService.prepare(request,event.sender.id)));
  handleOwned('read-frontend-pcm',stageCall((event,request)=>frontendPreviewService.readPcm(request,event.sender.id)));
  handleOwned('warm-frontend-music',stageCall((event,request)=>frontendPreviewService.warmMusic(request,event.sender.id)));
  handleOwned('release-frontend-preview',async(event,request)=>{try{return await frontendPreviewService.release(request,event.sender.id);}catch(error){return{error:error.message,code:error.code};}});
  void labelService.prune().catch(()=>{});
  // Cancellation must remain available during generation and epoch changes.
  handleOwned('cancel-preview', async(event,request)=>{try{return await previewService.cancel(request,event.sender.id);}catch(error){return{error:error.message,code:error.code};}});
  handleOwned('sync-stage-draft', stageCall((event, request) => stageSession.sync(request, event.sender.id)));
  handleOwned('prepare-stage-narration', stageCall((event, request) => {
    requireImplemented(request?.tts);
    if (normalizeSelection(request.tts).provider === 'edge' && !availableVoices.some(row => row.id === request.voice)) throw new Error('此配音音色暂不可用，请重新选择。');
    return stageSession.prepare(request, event.sender.id);
  }));
  handleOwned('cancel-stage-narration', async (event, request) => {
    try { return stageSession.cancel(request, event.sender.id); }
    catch (error) { return { error: error.message, code: error.code }; }
  });
  handleOwned('stage-timeline', stageCall((event, request) => stageSession.timeline(request, event.sender.id)));
  handleOwned('split-stage', stageCall(async (event, request) => {
    stageSession.sync(request, event.sender.id);
    const stage = request.project.stages.find(row => row.id === request.stageId);
    if (!stage) throw new Error('此阶段已被删除。');
    const artifact = await stageSession.resolveArtifact({ text: stage.text, voice: request.voice, rate: request.rate, tts: request.tts }, event.sender.id);
    if (!artifact) throw new Error('请先生成当前阶段配音，再按真实句界拆分。');
    return { project: splitStage(request.project, { stageId: stage.id, playbackSample: request.playbackSample, artifact, newId: randomUUID() }), draftEpoch };
  }));
  ipcMain.handle('set-draft-dirty', (event, request) => {
    if (request?.draftEpoch !== draftEpoch || typeof request.dirty !== 'boolean') return { ok: false };
    draftDirty = request.dirty; return { ok: true };
  });
  ipcMain.handle('video-preview', async (_event, url) => {
    try {
      const parsed = new URL(url);
      const id = parsed.pathname.slice(1);
      if (parsed.protocol !== 'studio-media:' || parsed.hostname !== 'local' || !videoSourceTokens.has(id)) throw new Error('视频来源无效。');
      const source = files.get(id);
      const stat = await fs.stat(source);
      if (!stat.isFile()) throw new Error('原视频不可用。');
      const key = createHash('sha256').update(`${source}\0${stat.size}\0${stat.mtimeMs}\0preview-v1`).digest('hex');
      if (!pendingVideoPreviews.has(key)) {
        const work = (async () => {
          const dir = path.join(app.getPath('userData'), 'video-previews'); await fs.mkdir(dir, { recursive:true });
          const target = path.join(dir, `${key}.mp4`);
          if (!await fs.stat(target).then(x => x.isFile() && x.size > 0).catch(() => false)) {
            const temp = path.join(dir, `${randomUUID()}.mp4`);
            try {
              const ffmpeg = runtime.tool('ffmpeg');
              await ownedBackend({ command: ffmpeg, args: ['-nostdin','-v','error','-i',source,'-map','0:v:0','-map','0:a:0?','-vf',"scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",'-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',temp] }, { timeoutMs: 300000 });
              await fs.rename(temp, target);
            } finally { await fs.rm(temp, {force:true}).catch(() => {}); }
          }
          return target;
        })();
        pendingVideoPreviews.set(key, work);
        work.finally(() => pendingVideoPreviews.delete(key)).catch(() => {});
      }
      return { url: mediaUrl(await pendingVideoPreviews.get(key)) };
    } catch (error) { return { error:'无法创建视频预览：' + error.message }; }
  });
  handleDraft('select-music', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '音频', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    selectedMusic = result.filePaths[0];
    return { name: path.basename(selectedMusic), url: mediaUrl(selectedMusic) };
  });
  ipcMain.handle('list-music', async () => {
    try { return (await fs.readdir(projectSongs, { withFileTypes: true })).filter(item => item.isFile() && /\.(mp3|wav|m4a|aac|ogg)$/i.test(item.name)).map(item => item.name).sort(); }
    catch { return []; }
  });
  handleDraft('select-project-music', async (_event, name) => {
    if (typeof name !== 'string' || name !== path.basename(name) || !/\.(mp3|wav|m4a|aac|ogg)$/i.test(name)) return null;
    const file = path.join(projectSongs, name);
    try { const stat = await fs.stat(file); if (!stat.isFile()) return null; selectedMusic = file; return { name, url: mediaUrl(file) }; } catch { return null; }
  });
  ipcMain.handle('list-voices', async () => {
    try {
      const result = JSON.parse(await voiceProcess(['list']));
      if (!Array.isArray(result) || !result.length) throw new Error('未找到中文音色');
      availableVoices = result.filter(v => EDGE_VOICE.test(v.id));
      if (!availableVoices.length) throw new Error('未找到中文音色');
      voiceCatalogueLive = true;
      return { voices: availableVoices, live: true };
    } catch { voiceCatalogueLive = false; availableVoices = fallbackVoices; return { voices: availableVoices, live: false }; }
  });
  handleOwned('preview-library-music', async (event,request)=>{try{return await libraryMusicPreview.prepare(request,event.sender.id);}catch(error){return{error:error.message,code:error.code};}});
  handleOwned('release-library-music', (event,id)=>libraryMusicPreview.release(event.sender.id,id));
  handleOwned('preview-voice', async (event, voice, rate, tts) => {
    try {
      const epoch=draftEpoch;
      const turn=(voicePreviewTurns.get(event.sender.id)||0)+1;voicePreviewTurns.set(event.sender.id,turn);
      const selection = requireImplemented(tts);
      normalizeVoiceSettings({ ...selection, voice, rate });
      if (selection.provider === 'edge' && !availableVoices.some(v => v.id === voice)) return { error: '音色暂不可用，请刷新音色列表。' };
      const artifact=await narrationService.prepare({text:'这是我的声音。',voice,rate,tts:selection});
      if(quitting||event.sender.isDestroyed?.()||epoch!==draftEpoch||voicePreviewTurns.get(event.sender.id)!==turn)return{error:'试听内容已切换。',code:'STALE_DRAFT'};
      let saved=voicePreviewUrls.get(event.sender.id);
      if(!saved||saved.key!==artifact.key||saved.epoch!==draftEpoch){
        clearVoicePreviews(event.sender.id);
        saved={key:artifact.key,epoch:draftEpoch,url:mediaUrl(artifact.pcmPath),release:narrationService.hold([artifact.key])};voicePreviewUrls.set(event.sender.id,saved);
      }
      return {url:saved.url,cacheHit:artifact.cacheHit,sampleText:'这是我的声音。'};
    } catch (error) { return { error: error.message, code: error.code }; }
  });
  ipcMain.handle('start-job', async (event, job) => {
    if (draftMutationBusy || running || exportBusy || quitting) return { error: '已有任务正在处理或制作配置正在切换', code: 'DRAFT_BUSY' };
    try { requireImplemented(job?.tts); } catch (error) { return { error: error.message, code: error.code }; }
    if (normalizeSelection(job.tts).provider === 'connection') {
      try {
        const connection = await ttsConnections.resolve(job.tts.connectionId);
        if (connection.revision !== normalizeSelection(job.tts).connectionRevision) throw new Error('服务连接已更新，请重新选用配音配置。');
      } catch (error) { return { error:error.message, code:error.code || 'CONNECTION_UNAVAILABLE' }; }
    }
    // Resolving a connection yields to other IPC handlers. Claim the job only
    // after rechecking the same gate, so two launches cannot overlap.
    if (draftMutationBusy || running || exportBusy || quitting) return { error: '已有任务正在处理或制作配置正在切换', code: 'DRAFT_BUSY' };
    let project, sources;
    if (job?.project) {
      try {
        stageSession.sync({ ...job, draftEpoch: job.draftEpoch }, event.sender.id);
        sources = stageSession.resolveSources(job.project, event.sender.id);
        project = normalizeProject(job.project, { sources });
      } catch (error) { return { error: error.message, code: error.code, stageId: error.stageId }; }
    } else if (!selectedVideo || typeof job?.script !== 'string' || !job.script.trim() || job.script.length > 30000) return { error: '请选择视频并输入不超过 30000 字的口播稿' };
    if (normalizeSelection(job.tts).provider === 'edge' && !availableVoices.some(v => v.id === job.voice)) return { error: '生成参数无效：音色暂不可用。' };
    const jobId = randomUUID(), taskId = new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8);
    const controller = new AbortController();
    stageSession.cancelAll();
    activeJobController = controller; running = true;
    activeJobState = { jobId, taskId, owner: event.sender.id, phase: 'preparing', copiedBytes: 0, totalBytes: 0, currentFile: '' };
    const archiveProgress = update => {
      if (activeJobState?.jobId !== jobId) return;
      Object.assign(activeJobState, update, { jobId, taskId });
      const { owner, ...snapshot } = activeJobState;
      sendTo(event.sender, 'archive-progress', snapshot);
    };
    archiveProgress({ phase: 'preparing', message: '正在准备任务归档…' });
    // The entire operation, including authorization and rollback, belongs to this promise.
    activeJob = (async () => {
      await previewService.retire();
      await frontendPreviewService.retire();clearVoicePreviews();
      const request = { ...(project ? { project, sources, narration: await stageSession.resolveNarrations(project, job, event.sender.id), name: job.name } : { sourceVideo: selectedVideo }), sourceMusic: selectedMusic, script: project ? project.stages.map(stage => stage.text.trim()).join('\n\n') : job.script,
        settings: JSON.parse(JSON.stringify(job)),
        assets: { subtitleMask: selectedSubtitleMask },
        templateRef: appliedTemplateRef ? { ...appliedTemplateRef } : undefined, expectedAssetHashes: { ...selectedAssetHashes } };
      const settingsSnapshot = await workspaceSettings.read();
      activeJobState.root = settingsSnapshot.archiveRoot;
      return taskService.runTask(request, { root: settingsSnapshot.archiveRoot, taskId, jobId, signal: controller.signal,
        onArchiveProgress: archiveProgress,
        onProgress: message => { if (activeJobState?.jobId === jobId) sendTo(event.sender, 'progress', message); } });
    })();
    try {
      const result = await activeJob;
      draftDirty = false;
      archiveProgress({ phase: 'completed', message: '视频已生成并归档。' });
      // Completing a background job never activates its draft or overwrites the visible task.
      return { jobId, id: result.id, report: result.report, folder: result.folder, video: mediaUrl(result.videoPath),
        assetHashes: result.assetHashes, committed: true };
    } catch (error) {
      if (error.code === 'ARCHIVE_CLEANUP_FAILED') cleanupOwners.set(jobId, event.sender.id);
      archiveProgress({ phase: error.code !== 'ARCHIVE_CLEANUP_FAILED' && (controller.signal.aborted || error.name === 'AbortError') ? 'cancelled' : 'failed',
        message: error.message, code: error.code, cleanupPending: error.code === 'ARCHIVE_CLEANUP_FAILED' });
      return { error: error.message, code: error.code, jobId, id: taskId,
        cancelled: error.code !== 'ARCHIVE_CLEANUP_FAILED' && (controller.signal.aborted || error.name === 'AbortError'),
        committed: error.committed === true || activeJobState?.phase === 'rendering', ...(error.residue ? { residue: error.residue } : {}) };
    } finally {
      running = false; activeJob = null; activeJobController = null;
      if (activeJobState?.jobId === jobId) activeJobState = null;
    }
  });
  ipcMain.handle('get-active-job', event => {
    if (!activeJobState || activeJobState.owner !== event.sender.id) return { active: null };
    const { owner, ...active } = activeJobState; return { active };
  });
  ipcMain.handle('cancel-job', (event, request) => {
    const jobId = request?.jobId;
    if (!running || !activeJobState || activeJobState.owner !== event.sender.id || (request !== undefined && (typeof jobId !== 'string' || jobId !== activeJobState.jobId))) return { accepted: false, jobId };
    const acceptedId = activeJobState.jobId;
    if (activeJobState.phase !== 'committing') {
      activeJobState.phase = 'cancelling';
      const { owner, ...snapshot } = activeJobState; sendTo(event.sender, 'archive-progress', snapshot);
    }
    stopWorker(); return { accepted: true, jobId: acceptedId };
  });
  handleOwned('retry-archive-cleanup', async (event, request) => {
    if (!request || cleanupOwners.get(request.jobId) !== event.sender.id) return { error: '清理操作已失效，请重新检查归档位置。', code: 'INVALID_CLEANUP' };
    try {
      const result = await taskService.retryCleanup(request.jobId);
      cleanupOwners.delete(request.jobId);
      return result || { ok: true };
    } catch (error) { return { error: error.message, code: error.code, ...(error.residue ? { residue: error.residue } : {}) }; }
  });
  ipcMain.handle('list-tasks', async () => {
    try { return await taskRepository.list(); }
    catch (error) { return { error: '无法读取任务位置：' + error.message, code: error.code }; }
  });
  ipcMain.handle('inspect-task', async (event, id) => {
    try {
      if (activeJobState?.taskId === id) throw new Error('该任务正在制作，请等待完成后查看。');
      return await inspectTask(event, id);
    } catch (error) { return { error: '无法查看任务：' + error.message, code: error.code }; }
  });

  ipcMain.handle('task-thumbnail', async (_event, id) => {
    if (!validTaskId(id)) return { error: '任务编号无效。' };
    if (pendingThumbnails.has(id)) return pendingThumbnails.get(id);
    const work = thumbnailQueue.then(async () => {
      try {
        const { folder, data, entry } = await readTask(id);
        if (data.status === 'running') return { unavailable: true };
        const folderStat = await fs.lstat(folder); if (!folderStat.isDirectory() || folderStat.isSymbolicLink()) return { unavailable: true };
        const final = await optionalTaskFile(entry, '成片/final.mp4');
        const original = typeof data.inputVideo === 'string' && path.isAbsolute(data.inputVideo) ? data.inputVideo : null;
        const dir = path.join(app.getPath('userData'), 'task-thumbnails'); await fs.mkdir(dir, { recursive:true });
        for (const [source, kind] of [[final, '成片'], [original, '原视频']]) {
          if (!source) continue;
          const stat = await fs.stat(source).catch(() => null); if (!stat?.isFile()) continue;
          const hash = createHash('sha256').update(`${id}\0${source}\0${stat.size}\0${stat.mtimeMs}`).digest('hex');
          const target = path.join(dir, `${hash}.jpg`);
          if (!await fs.stat(target).then(s => s.isFile() && s.size > 0).catch(() => false)) {
            const temp = path.join(dir, `${randomUUID()}.jpg`);
            try {
              const ffmpeg = runtime.tool('ffmpeg');
              await ownedBackend({ command: ffmpeg, args: ['-nostdin','-v','error','-ss','0','-i',source,'-frames:v','1','-vf','scale=480:270:force_original_aspect_ratio=decrease','-q:v','4',temp] }, { timeoutMs: 15000 });
              await fs.rename(temp,target);
            } catch { continue; } finally { await fs.rm(temp,{force:true}).catch(()=>{}); }
          }
          return { url:mediaUrl(target), source:kind };
        }
        return { unavailable:true };
      } catch { return { unavailable:true }; }
    });
    thumbnailQueue = work.catch(() => {}); pendingThumbnails.set(id, work);
    try { return await work; } finally { pendingThumbnails.delete(id); }
  });
  handleOwned('delete-task', async (_event, id) => {
    if (running || exportBusy) return { error: '当前有任务正在处理，请先等待或取消后再删除。', code: 'TASK_BUSY' };
    try {
      const { folder } = await readTask(id, 'delete');
      // trashTask owns the lock, rechecks the version and verifies actual disappearance.
      const deleted = await trashTask(taskRepository, id, target => shell.trashItem(target));
      if (lastFolder && path.resolve(lastFolder).toLowerCase() === path.resolve(folder).toLowerCase()) {
        lastFolder = null;
      }
      for (const [token, file] of files) {
        const relative = path.relative(folder, file);
        if (!relative || relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
          files.delete(token); videoSourceTokens.delete(token);
        }
      }
      return deleted;
    } catch (error) { return { error: error.message, code: error.code, retryable: true }; }
  });
  ipcMain.handle('task-exists', async (_event, id) => {
    if (!validTaskId(id)) return false;
    try { const entry = await taskRepository.locate(id); return !!entry.folder; }
    catch (error) { return ['ENOENT', 'TASK_NOT_FOUND', 'NOT_FOUND'].includes(error.code) ? false : null; }
  });

  handleDraft('load-task', async (event, id) => {
    if (running || exportBusy) return { error: '请先等待当前任务结束。' };
    try {
      const { folder, data, entry } = await readTask(id, 'edit');
      const script = await fs.readFile(await taskRepository.safeFile(entry, '口播稿.txt'), 'utf8');
      const videoExists = await fs.stat(data.inputVideo).then(x => x.isFile()).catch(() => false);
      const musicExists = data.inputMusic ? await fs.stat(data.inputMusic).then(x => x.isFile()).catch(() => false) : false;
      const paths = { ...draftPaths(), music: musicExists ? data.inputMusic : null };
      let taskAssets;
      if (data.assets && typeof data.assets === 'object') {
        // Legacy cover assets (logo/mask/font) are intentionally ignored: a
        // missing or corrupt old cover must never block opening a task.
        paths.subtitleMask = data.assets.subtitleMask
          ? await optionalTaskFile(entry, data.assets.subtitleMask).catch(() => null)
          : null;
        taskAssets = { subtitleMask: paths.subtitleMask ? { name: '任务字幕蒙版', url: mediaUrl(paths.subtitleMask) } : null };
      }
      const video = videoExists ? { name: data.source?.name || path.basename(data.inputVideo), url: sourceVideoUrl(data.inputVideo) } : null;
      const music = paths.music ? { name: path.basename(paths.music), url: mediaUrl(paths.music) } : null;
      const finalPath = await optionalTaskFile(entry, '成片/final.mp4');
      const result = data.status === 'completed' && finalPath ? { report: data.report || {}, video: mediaUrl(finalPath), folder } : null;
      const missingAssets = data.assets?.subtitleMask && !paths.subtitleMask ? ['字幕蒙版'] : [];
      const hashes = emptyAssets();
      for (const role of Object.keys(hashes)) if (paths[role]) hashes[role] = data.assetHashes?.[role] || (paths[role] === draftPaths()[role] ? selectedAssetHashes[role] : null) || await hashFile(paths[role]).catch(() => null);
      const reference = data.templateRef ? { id: data.templateRef.id, revision: data.templateRef.revision, name: data.templateRef.name } : null;
      const settings = { ...data.settings, exportScript: data.settings?.exportScript === true };
      const restoredStages = await stageSession.restore({ entry, repository: taskRepository, owner: event.sender.id, epoch: draftEpoch + 1, script });
      const failureWarning = data.status === 'failed' && typeof data.error === 'string' && data.error ? `上次生成失败：${data.error}` : '';
      const response = { id: data.id, name: data.name, kind: entry.kind, capabilities: entry.capabilities, draftEpoch: draftEpoch + 1, templateRef: reference, script, video, music, settings, result, status: data.status, taskAssets,
        project: restoredStages.project, sources: restoredStages.sources, narrations: {},
        resultProject: data.project || null,
        resultSources: Object.fromEntries(Object.entries(restoredStages.remap).map(([oldId, token]) => [oldId, restoredStages.sources[token]])),
        warning: [failureWarning, ...restoredStages.warnings, !videoExists ? '原始视频已移动或不可用，请重新选择。' : '', data.inputMusic && !musicExists ? '背景音乐已移动或不可用，请重新选择。' : '', missingAssets.length ? `任务素材缺失：${missingAssets.join('、')}，请重新选择。` : ''].filter(Boolean).join(' ') };
      assignDraftPaths(paths); selectedAssetHashes = hashes; appliedTemplateRef = reference;
      selectedVideo = videoExists ? data.inputVideo : null; lastFolder = folder; draftEpoch++;
      draftDirty = false; await stageSession.retire(draftEpoch);
      for (const [stageId, artifact] of Object.entries(restoredStages.narrationArtifacts)) {
        stageSession.adopt(artifact, event.sender.id);
        response.narrations[stageId] = stageSession.describeArtifact(artifact);
      }
      return response;
    } catch (err) { return { error: `无法打开任务：${err.message}` }; }
  });
  ipcMain.handle('open-folder', async (_event, id) => {
    try {
      const { entry } = id ? await readTask(id, 'openFolder') : await readTaskFolder(lastFolder, 'openFolder');
      const error = await shell.openPath(entry.folder);
      if (error) throw new Error(error);
      return { ok: true, id: entry.id };
    } catch (error) { return { error: '无法打开归档目录：' + error.message, code: error.code, retryable: true }; }
  });
  async function openExportFolder(folder) {
    try { return (await shell.openPath(folder)) || ''; }
    catch (error) { return error.message || '无法打开文件夹'; }
  }
  const exportService = createExportService({ settings: workspaceSettings, repository: taskRepository,
    userDataDir: app.getPath('userData'), openFolder: openExportFolder,
    chooseDirectory: async defaultPath => {
      const selected = await dialog.showOpenDialog({ title: '选择成品导出目录', properties: ['openDirectory', 'createDirectory'], defaultPath: defaultPath || undefined });
      return selected.canceled || !selected.filePaths[0] ? { cancelled: true } : { directory: selected.filePaths[0] };
    } });
  handleOwned('get-workspace-settings', async () => {
    try { return { ok: true, ...await workspaceSettings.inspect() }; }
    catch (error) { return { error: '无法读取设置：' + error.message, code: error.code, readOnly: true }; }
  });
  handleOwned('select-workspace-directory', async (_event, request) => {
    const field = request?.field;
    if (!['archiveRoot', 'exportDirectory'].includes(field)) return { error: '目录类型无效。' };
    try {
      const current = await workspaceSettings.read();
      const chosen = await dialog.showOpenDialog({ title: field === 'archiveRoot' ? '选择任务归档目录' : '选择默认导出目录',
        properties: ['openDirectory', 'createDirectory'], defaultPath: current[field] || undefined });
      if (chosen.canceled || !chosen.filePaths[0]) return { cancelled: true };
      return { directory: await workspaceSettings.validateDirectory(chosen.filePaths[0], field) };
    } catch (error) { return { error: error.message, code: error.code, field }; }
  });
  handleOwned('save-workspace-settings', async (_event, request) => {
    if (!request || typeof request.archiveRoot !== 'string' || typeof request.exportDirectory !== 'string') return { error: '目录设置无效。' };
    try {
      const saved = await workspaceSettings.save({ archiveRoot: request.archiveRoot, exportDirectory: request.exportDirectory });
      try { return { ok: true, ...await workspaceSettings.inspect() }; }
      catch (error) { return { ok: true, ...saved, notice: '设置已保存；目录状态暂无法刷新：' + error.message }; }
    }
    catch (error) { return { error: '无法保存设置：' + error.message, code: error.code, field: error.field }; }
  });
  ipcMain.handle('get-export-directory', () => exportService.getDirectory());
  ipcMain.handle('select-export-directory', async () => {
    try { return await exportService.selectDirectory(); } catch (error) { return { error: '无法选择导出目录：' + error.message, code: error.code }; }
  });
  handleOwned('save-export-directory', async (_event, request) => {
    try { return await exportService.saveDirectory(request); } catch (error) { return { error: '无法保存导出目录：' + error.message, code: error.code }; }
  });
  async function exportSaved(options) {
    if (exportBusy || draftMutationBusy || quitting) return { error: '请先等待当前操作完成。', code: 'DRAFT_BUSY' };
    if (options != null && (typeof options !== 'object' || Array.isArray(options))) return { error: '导出选项无效。' };
    const taskId = options?.taskId || (lastFolder ? path.basename(lastFolder) : null);
    if (!validTaskId(taskId) || activeJobState?.taskId === taskId) return { error: '请先打开有效成片并等待该任务完成。', code: 'TASK_BUSY' };
    exportBusy = true;
    const work = exportService.exportArtifacts({ taskId, kind: options?.kind ?? 'bundle', directoryMode: options?.directoryMode ?? 'default' });
    ownedWork.add(work);
    try { return await work; }
    finally { ownedWork.delete(work); exportBusy = false; }
  }
  ipcMain.handle('export-deliverables', (_event, options) => exportSaved(options));

  makeWindow();
});
app.on('before-quit', event => {
  if (quitting) return;
  event.preventDefault(); quitting = true; stopOwnedWork().finally(() => app.quit());
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (!quitting) { quitting = true; stopOwnedWork().finally(() => app.quit()); }
  } else { stopOwnedWork(); }
});
