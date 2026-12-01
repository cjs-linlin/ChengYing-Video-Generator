const { app, BrowserWindow, dialog, ipcMain, protocol, net, shell, nativeImage } = require('electron');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const { Readable } = require('node:stream');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { createLibrary } = require('./material-library.cjs');
const { validId: validTaskId, trashTask } = require('./task-safety.cjs');
const { exportName, createUniqueExportDirectory } = require('./export-name.cjs');
const { createRuntimeLocator } = require('./core/runtime-locator.cjs');
const { runBackend, abortError } = require('./core/backend-runner.cjs');
const { createTaskService, taskAsset } = require('./core/task-service.cjs');
const { hashFile } = require('./core/asset-integrity.cjs');
const { createTemplateResolver, templateError, emptyAssets } = require('./core/template-resolver.cjs');
const { createTtsConnections } = require('./tts-connections.cjs');
const { normalizeVoiceSettings, selectionFromVoice, requireImplemented } = require('./core/tts-selection.cjs');
const { createTtsMutation } = require('./core/tts-mutation.cjs');
// Preserve the development version's logo and mask settings in the packaged build.
app.setPath('userData', path.join(app.getPath('appData'), 'short-video-desktop'));
const library = createLibrary(app.getPath('userData'));
const ttsConnections = createTtsConnections(app.getPath('userData'));
const ttsMutation = createTtsMutation(app.getPath('userData'));
async function validateConnectionVoice(settings) {
  const voice = normalizeVoiceSettings(settings);
  if (voice.provider === 'connection' && !(await ttsConnections.list()).some(item => item.id === voice.connectionId)) throw Object.assign(new Error('配音服务连接不存在，请在素材库中重新选择。'), { code: 'CONNECTION_NOT_FOUND' });
}

protocol.registerSchemesAsPrivileged([{ scheme: 'studio-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);
const files = new Map();
const videoSourceTokens = new Set();
const pendingVideoPreviews = new Map();
let selectedVideo = null, selectedMusic = null, lastFolder = null, running = false, platformBusy = false;
let selectedLogo = null, selectedMask = null, selectedFont = null, selectedSubtitleMask = null;
let selectedAssetHashes = emptyAssets(), appliedTemplateRef = null, draftEpoch = 0, draftMutationBusy = false, voiceCatalogueLive = false;
let librarySelectedMusic = null;
const platformDrafts = new Map();
const coverFonts = { 'Microsoft YaHei': ['微软雅黑', 'msyh.ttc'], SimHei: ['黑体', 'simhei.ttf'], SimSun: ['宋体', 'simsun.ttc'], KaiTi: ['楷体', 'simkai.ttf'], FangSong: ['仿宋', 'simfang.ttf'], LiSu: ['隶书', 'SIMLI.TTF'], YouYuan: ['幼圆', 'SIMYOU.TTF'], STCaiyun: ['华文彩云', 'STCAIYUN.TTF'], STHupo: ['华文琥珀', 'STHUPO.TTF'], STLiti: ['华文隶书', 'STLITI.TTF'], STXinwei: ['华文新魏', 'STXINWEI.TTF'], STXingkai: ['华文行楷', 'STXINGKA.TTF'] };
const platformNames = { xiaohongshu: '小红书', douyin: '抖音', shipinhao: '视频号' };
const taskRoot = () => path.join(app.getPath('documents'), '短视频工作台', '任务');
const runtime = createRuntimeLocator({ appRoot: path.join(__dirname, '..'), resourcesPath: process.resourcesPath, isPackaged: app.isPackaged });
const taskService = createTaskService({ taskRoot: taskRoot(), userDataDir: app.getPath('userData'), runtime, runner: ownedBackend });
const templateResolver = createTemplateResolver({ library, userDataDir: app.getPath('userData'), getVoices: () => ({ live: voiceCatalogueLive, voices: availableVoices }) });
let activeJob = null, activeJobController = null, activePlatform = null, platformController = null, quitting = false;
const ownedControllers = new Set(), ownedWork = new Set();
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
  activeJobController?.abort(); platformController?.abort();
  for (const controller of ownedControllers) controller.abort();
  await Promise.allSettled([activeJob, activePlatform, ...ownedWork].filter(Boolean));
}

const pendingThumbnails = new Map();
let thumbnailQueue = Promise.resolve();
async function acquireTaskLock(id) { return taskService.lockTask(id); }
async function readTask(id) {
  if (!validTaskId(id)) throw new Error('任务编号无效');
  const folder = path.join(taskRoot(), id);
  const data = JSON.parse(await fs.readFile(path.join(folder, 'task.json'), 'utf8'));
  if (data.id !== id) throw new Error('任务记录无效');
  return { folder, data };
}
function stopWorker() { activeJobController?.abort(); }
const fallbackVoices = ['zh-CN-XiaoxiaoNeural', 'zh-CN-XiaoyiNeural', 'zh-CN-YunxiNeural', 'zh-CN-YunyangNeural'].map(id => ({ id, gender: '', locale: 'zh-CN' }));
let availableVoices = fallbackVoices;
const projectSongs = 'D:\\vscode\\02项目\\MoneyPrinterTurbo\\resource\\songs';
function mediaUrl(file) { const id = randomUUID(); files.set(id, file); return `studio-media://local/${id}`; }
function sourceVideoUrl(file) { const url = mediaUrl(file); videoSourceTokens.add(new URL(url).pathname.slice(1)); return url; }
function backendCommand(kind, args) { return runtime.backend(kind, args); }
function voiceProcess(args) { return ownedBackend(backendCommand('voice', args)); }
function draftPaths() { return { logo: selectedLogo, mask: selectedMask, font: selectedFont, music: selectedMusic, subtitleMask: selectedSubtitleMask }; }
function assignDraftPaths(paths) { selectedLogo = paths.logo; selectedMask = paths.mask; selectedFont = paths.font; selectedMusic = paths.music; selectedSubtitleMask = paths.subtitleMask; }
function handleDraft(name, handler) {
  ipcMain.handle(name, async (...args) => {
    if (draftMutationBusy || running || platformBusy || quitting) return { error: '制作配置正在切换或任务正在处理，请稍后重试。', code: 'DRAFT_BUSY' };
    draftMutationBusy = true;
    const before = draftPaths(), hashes = { ...selectedAssetHashes }, reference = appliedTemplateRef;
    try {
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
    const unavailableReason = resolved.item.settings.voice.provider === 'connection' ? '第三方配音服务尚未接入，配置可以保存；当前不能套用或生成。' : '';
    return { ...resolved.item, missingAssets: [], invalidAssets: [], unavailableReason, previewUrl: resolved.assets.music ? mediaUrl(resolved.assets.music.file) : '' };
  } catch (error) {
    const invalid = /校验|篡改|变化|不一致|损坏|hash/i.test(error.message);
    return { ...item, missingAssets: invalid ? [] : [error.message], invalidAssets: invalid ? [error.message] : [], previewUrl: '' };
  }
}
function makeWindow() {
  const win = new BrowserWindow({ width: 1300, height: 900, minWidth: 840, minHeight: 650, autoHideMenuBar: true, backgroundColor: '#FCFBFC', title: '短视频工作台', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.loadFile(path.join(__dirname, '../dist/index.html'));
}
app.whenReady().then(() => {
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
    if (request?.id) requireImplemented(selectionFromVoice((await library.resolveTemplate(request.id)).item.settings.voice));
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
    if (epoch !== draftEpoch || quitting) throw templateError('STALE_DRAFT', '当前草稿已改变，请重试。');
    const response = publicPrepared(prepared, epoch);
    commitPrepared(prepared); return response;
  }));
  handleDraft('new-draft', templateCall(async request => {
    if (!request || request.expectedDraftEpoch !== draftEpoch) throw templateError('STALE_DRAFT', '当前草稿已改变，请重试。');
    const epoch = draftEpoch, prepared = await templateResolver.prepareNewDraft();
    if (epoch !== draftEpoch || quitting) throw templateError('STALE_DRAFT', '当前草稿已改变，请重试。');
    const response = publicPrepared(prepared, epoch + 1);
    commitPrepared(prepared); selectedVideo = null; lastFolder = null; platformDrafts.clear();
    for (const token of videoSourceTokens) files.delete(token);
    videoSourceTokens.clear(); draftEpoch++;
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
      const unavailableReason = item.type === 'voice' && item.settings.provider === 'connection' ? '第三方配音服务尚未接入，可编辑保存；当前不能试听或选用。' : '';
      return { ...item, missingAssets, unavailableReason, ...(item.type === 'music' ? { previewUrl } : {}) };
    }));
    data.images = await Promise.all(data.images.map(async item => {
      const { file, ...safe } = item;
      return { ...safe, url: item.missing ? '' : mediaUrl(await library.imagePath(item.id)) };
    }));
    data.fonts = data.fonts.map(({ file, ...safe }) => safe);
    return data;
  }));
  ipcMain.handle('library-cover-preview', async (_event, request) => {
    let temp;
    try {
      if (!selectedVideo || !await fs.stat(selectedVideo).then(s=>s.isFile()).catch(()=>false)) throw new Error('请先选择可用的原视频。');
      if (!request || typeof request !== 'object' || !Object.hasOwn(platformNames, request.platform)) throw new Error('预览平台无效。');
      const title = typeof request.title === 'string' && request.title.trim() ? request.title.trim().slice(0,40) : '封面标题预览';
      const settings = await library.validateCoverPreview(request.settings);
      const source = selectedVideo;
      const mask = settings.maskMode === 'custom' ? await library.imagePath(settings.maskImageId) : null;
      const logo = settings.ipImageId ? await library.imagePath(settings.ipImageId) : null;
      const font = settings.titleFont === 'custom' ? (await library.readFont(settings.customFontId)).file : null;
      temp = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-cover-preview-'));
      const args = ['--video', source, '--folder', temp];
      if (logo) args.push('--logo', logo); if (mask) args.push('--mask', mask); if (font) args.push('--font-file', font);
      const backend = backendCommand('platform', args);
      const row = {cover_text:title, frame_seconds:0, mask_mode:settings.maskMode, mask_opacity:settings.maskOpacity, logo_position:settings.logoPosition, logo_size:settings.logoSize, title_position:settings.titlePosition, title_color:settings.titleColor, title_align:settings.titleAlign, title_font:settings.titleFont, title_size:settings.titleSize, title_weight:settings.titleWeight, title_outline:settings.titleOutline, title_effect:settings.titleEffect};
      await ownedBackend(backend, { input: { platform: request.platform, data: row }, timeoutMs: 60000 });
      const bytes = await fs.readFile(path.join(temp,'平台素材',platformNames[request.platform],'封面.jpg'));
      return { url:`data:image/jpeg;base64,${bytes.toString('base64')}` };
    } catch (error) { return { error:`封面预览失败：${error.message}` }; }
    finally { if (temp) await fs.rm(temp,{recursive:true,force:true}).catch(()=>{}); }
  });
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
  handleDraft('library-use-cover', libraryCall(async id => {
    const data = await library.list(), item = data.configs.find(x => x.id === id && x.type === 'cover');
    if (!item) throw new Error('封面配置不存在。');
    const s = item.settings;
    const resolveImage = async (imageId, category) => {
      if (!imageId) return null;
      const image = data.images.find(x => x.id === imageId && x.category === category);
      if (!image || image.missing) throw new Error(`${category === 'ip' ? 'IP 图片' : '蒙版图片'}缺失，请重新选择。`);
      return { file: await library.imagePath(imageId), name: image.name };
    };
    const mask = await resolveImage(s.maskMode === 'custom' ? s.maskImageId : null, 'background');
    const logo = await resolveImage(s.ipImageId, 'ip');
    const font = s.titleFont === 'custom' ? await library.readFont(s.customFontId) : null;
    selectedMask = mask?.file || null; selectedLogo = logo?.file || null; selectedFont = font?.file || null;
    return { mask: mask ? { name: mask.name, url: mediaUrl(mask.file) } : null, logo: logo ? { name: logo.name, url: mediaUrl(logo.file) } : null, font: font ? { name: font.name, bytes: font.bytes } : null };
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
  handleDraft('library-use-image', libraryCall(async (id, role) => {
    if (!['logo','mask'].includes(role)) throw new Error('图片用途无效。');
    const item = (await library.list()).images.find(x => x.id === id);
    if (!item || item.category !== (role === 'logo' ? 'ip' : 'background')) throw new Error('图片分类与用途不符。');
    const file = await library.imagePath(id);
    if (role === 'logo') selectedLogo = file; else selectedMask = file;
    return { name: item.name, url: mediaUrl(file) };
  }));
  handleDraft('library-use-subtitle-mask', libraryCall(async id => {
    if (!id) { selectedSubtitleMask = null; return { ok: true }; }
    const item = (await library.list()).images.find(x => x.id === id && x.category === 'background');
    if (!item || item.missing) throw new Error('字幕蒙版图片缺失，请重新选择。');
    const file = await library.imagePath(id);
    selectedSubtitleMask = file;
    return { name: item.name, url: mediaUrl(file) };
  }));
  handleDraft('library-clear-asset', libraryCall(async role => {
    if (role === 'logo') selectedLogo = null;
    else if (role === 'mask') selectedMask = null;
    else if (role === 'font') selectedFont = null;
    else throw new Error('素材用途无效。');
    return { ok: true };
  }));
  handleDraft('library-use-font', libraryCall(async id => {
    const item = await library.readFont(id); selectedFont = item.file;
    return { name: item.name, bytes: item.bytes };
  }));
  ipcMain.handle('library-preview-font', libraryCall(async id => {
    const item = await library.readFont(id); return { name: item.name, bytes: item.bytes };
  }));
  ipcMain.handle('library-delete-font', libraryCall(id => library.removeFont(id)));
  ipcMain.handle('library-import-font', libraryCall(async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '字体文件', extensions: ['ttf', 'otf'] }] });
    if (result.canceled || !result.filePaths[0]) return { cancelled: true };
    const source = result.filePaths[0], stat = await fs.stat(source);
    if (!stat.isFile() || stat.size < 12 || stat.size > 20 * 1024 * 1024) throw new Error('字体文件大小无效。');
    await ownedBackend(backendCommand('font', ['--font', source]));
    const item = await library.importFont({ name: path.basename(source), extension: path.extname(source).slice(1).toLowerCase(), bytes: await fs.readFile(source) });
    const { file, ...safe } = item; return safe;
  }));
  ipcMain.handle('library-import-image', libraryCall(async category => {
    if (!['background', 'ip'].includes(category)) throw new Error('图片分类无效。');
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
    const types = { '.mp4':'video/mp4', '.mov':'video/quicktime', '.mkv':'video/x-matroska', '.avi':'video/x-msvideo' };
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
    if (running || platformBusy) return { error: '请等待当前任务完成后再移除视频。' };
    selectedVideo = null;
    return { ok: true };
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
  handleDraft('get-logo', async () => {
    try {
      const conf = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'logo-settings.json'), 'utf8'));
      if (typeof conf.file !== 'string' || !/^[0-9a-f-]{36}\.png$/.test(conf.file)) return null;
      const file = path.join(app.getPath('userData'), 'logos', conf.file);
      if (!(await fs.stat(file)).isFile()) return null;
      selectedLogo = file;
      return { name: conf.name || '个人 Logo', url: mediaUrl(file), opaque: !!conf.opaque };
    } catch { selectedLogo = null; return null; }
  });
  handleDraft('select-logo', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'PNG 图片', extensions: ['png'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    try {
      const source = result.filePaths[0];
      const stat = await fs.stat(source);
      if (stat.size > 20 * 1024 * 1024) throw new Error('Logo 图片请小于 20 MB');
      const image = nativeImage.createFromPath(source);
      const { width, height } = image.getSize();
      if (image.isEmpty() || !width || !height || width * height > 25000000) throw new Error('图片无效或尺寸过大');
      const pixels = image.toBitmap();
      let transparent = false;
      for (let i = 3; i < pixels.length; i += 4) { if (pixels[i] < 255) { transparent = true; break; } }
      const dir = path.join(app.getPath('userData'), 'logos'); await fs.mkdir(dir, { recursive: true });
      const file = `${randomUUID()}.png`, target = path.join(dir, file);
      await fs.writeFile(target, image.toPNG());
      await fs.writeFile(path.join(app.getPath('userData'), 'logo-settings.json'), JSON.stringify({ file, name: path.basename(source), opaque: !transparent }), 'utf8');
      selectedLogo = target;
      return { name: path.basename(source), url: mediaUrl(target), opaque: !transparent };
    } catch (err) { return { error: err.message }; }
  });
  handleDraft('clear-logo', async () => {
    try { await fs.writeFile(path.join(app.getPath('userData'), 'logo-settings.json'), '{}', 'utf8'); selectedLogo = null; return { ok: true }; }
    catch (err) { return { error: err.message }; }
  });
  handleDraft('get-mask', async () => {
    try {
      const conf = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'mask-settings.json'), 'utf8'));
      if (typeof conf.file !== 'string' || !/^[0-9a-f-]{36}\.png$/.test(conf.file)) return null;
      const file = path.join(app.getPath('userData'), 'masks', conf.file);
      if (!(await fs.stat(file)).isFile()) return null;
      selectedMask = file;
      return { name: conf.name || '自定义蒙版', url: mediaUrl(file) };
    } catch { selectedMask = null; return null; }
  });
  handleDraft('select-mask', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    try {
      const source = result.filePaths[0], stat = await fs.stat(source);
      if (stat.size > 20 * 1024 * 1024) throw new Error('蒙版图片请小于 20 MB');
      const image = nativeImage.createFromPath(source), { width, height } = image.getSize();
      if (image.isEmpty() || !width || !height || width * height > 25000000) throw new Error('图片无效或尺寸过大');
      const dir = path.join(app.getPath('userData'), 'masks'); await fs.mkdir(dir, { recursive: true });
      const file = `${randomUUID()}.png`, target = path.join(dir, file);
      await fs.writeFile(target, image.toPNG());
      await fs.writeFile(path.join(app.getPath('userData'), 'mask-settings.json'), JSON.stringify({ file, name: path.basename(source) }), 'utf8');
      selectedMask = target;
      return { name: path.basename(source), url: mediaUrl(target) };
    } catch (err) { return { error: err.message }; }
  });
  handleDraft('clear-mask', async () => {
    try { await fs.writeFile(path.join(app.getPath('userData'), 'mask-settings.json'), '{}', 'utf8'); selectedMask = null; return { ok: true }; }
    catch (err) { return { error: err.message }; }
  });
  ipcMain.handle('list-cover-fonts', async () => {
    const fontsPath = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
    const items = await Promise.all(Object.entries(coverFonts).map(async ([id, [name, file]]) => (await fs.stat(path.join(fontsPath, file)).then(s => s.isFile()).catch(() => false)) ? { id, name } : null));
    return items.filter(Boolean);
  });
  handleDraft('get-cover-font', async () => {
    try {
      const config = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'cover-font-settings.json'), 'utf8'));
      if (typeof config.file !== 'string' || !/^[0-9a-f-]{36}\.(ttf|otf)$/.test(config.file)) return null;
      const file = path.join(app.getPath('userData'), 'cover-fonts', config.file);
      const stat = await fs.stat(file); if (!stat.isFile() || stat.size > 20 * 1024 * 1024) return null;
      const bytes = await fs.readFile(file); selectedFont = file;
      return { name: config.name || '自定义字体', bytes };
    } catch { selectedFont = null; return null; }
  });
  handleDraft('select-cover-font', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '字体文件', extensions: ['ttf', 'otf'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    try {
      const source = result.filePaths[0], stat = await fs.stat(source);
      if (stat.size < 12 || stat.size > 20 * 1024 * 1024) throw new Error('字体文件大小无效，请选择不超过 20 MB 的 TTF 或 OTF 文件');
      const bytes = await fs.readFile(source), header = bytes.subarray(0, 4).toString('hex');
      if (!['00010000', '4f54544f', '74727565'].includes(header)) throw new Error('字体格式不受支持，请选择 TTF 或 OTF 文件');
      await ownedBackend(backendCommand('font', ['--font', source]));
      const dir = path.join(app.getPath('userData'), 'cover-fonts'); await fs.mkdir(dir, { recursive: true });
      const ext = path.extname(source).toLowerCase(), file = `${randomUUID()}${ext}`, target = path.join(dir, file);
      await fs.writeFile(target, bytes);
      await fs.writeFile(path.join(app.getPath('userData'), 'cover-font-settings.json'), JSON.stringify({ file, name: path.basename(source) }), 'utf8');
      selectedFont = target;
      return { name: path.basename(source), bytes };
    } catch (err) { return { error: err.message }; }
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
      availableVoices = result.filter(v => /^zh-(CN|HK|TW)-[A-Za-z0-9-]+Neural$/.test(v.id));
      if (!availableVoices.length) throw new Error('未找到中文音色');
      voiceCatalogueLive = true;
      return { voices: availableVoices, live: true };
    } catch { voiceCatalogueLive = false; availableVoices = fallbackVoices; return { voices: availableVoices, live: false }; }
  });
  ipcMain.handle('preview-voice', async (_event, voice, rate, tts) => {
    try { requireImplemented(tts); } catch (error) { return { error: error.message, code: error.code }; }
    if (!availableVoices.some(v => v.id === voice) || !Number.isFinite(rate) || rate < .75 || rate > 1.5) return { error: '音色或语速无效' };
    try {
      const folder = path.join(app.getPath('temp'), 'short-video-studio-previews');
      await fs.mkdir(folder, { recursive: true });
      const file = path.join(folder, `${randomUUID()}.mp3`);
      await voiceProcess(['preview', '--provider', 'edge', '--voice', voice, '--rate', String(rate), '--output', file]);
      return { url: mediaUrl(file) };
    } catch (error) { return { error: error.message }; }
  });
  ipcMain.handle('start-job', async (event, job) => {
    if (draftMutationBusy || running || platformBusy || quitting) return { error: '已有任务正在处理或制作配置正在切换', code: 'DRAFT_BUSY' };
    try { requireImplemented(job?.tts); } catch (error) { return { error: error.message, code: error.code }; }
    if (!selectedVideo || typeof job?.script !== 'string' || !job.script.trim() || job.script.length > 30000) return { error: '请选择视频并输入不超过 30000 字的口播稿' };
    if (!availableVoices.some(v => v.id === job.voice)) return { error: '生成参数无效：音色暂不可用。' };
    const controller = new AbortController(); activeJobController = controller; running = true;
    try {
      const request = { sourceVideo: selectedVideo, sourceMusic: selectedMusic, script: job.script,
        settings: JSON.parse(JSON.stringify(job)), assets: { logo: selectedLogo, mask: selectedMask, font: selectedFont, subtitleMask: selectedSubtitleMask },
        templateRef: appliedTemplateRef ? { ...appliedTemplateRef } : undefined, expectedAssetHashes: { ...selectedAssetHashes } };
      activeJob = taskService.runTask(request, { signal: controller.signal, onProgress: msg => event.sender.send('progress', msg) });
      const result = await activeJob;
      lastFolder = result.folder; platformDrafts.clear();
      if (result.assets.logo) selectedLogo = taskAsset(result.folder, result.assets.logo);
      if (result.assets.mask) selectedMask = taskAsset(result.folder, result.assets.mask);
      if (result.assets.font) selectedFont = taskAsset(result.folder, result.assets.font);
      if (result.assets.subtitleMask) selectedSubtitleMask = taskAsset(result.folder, result.assets.subtitleMask);
      if (result.assets.music) selectedMusic = taskAsset(result.folder, result.assets.music);
      for (const role of Object.keys(emptyAssets())) if (result.assets[role]) selectedAssetHashes[role] = result.assetHashes?.[role] || selectedAssetHashes[role];
      return { id: result.id, report: result.report, folder: result.folder, video: mediaUrl(result.videoPath), coverWarnings: result.coverWarnings, coverCancelled: result.coverCancelled, templateRef: appliedTemplateRef, assetHashes: result.assetHashes };
    } catch (error) { return { error: error.message, cancelled: controller.signal.aborted || error.name === 'AbortError' }; }
    finally { running = false; activeJob = null; activeJobController = null; }
  });
  ipcMain.handle('cancel-job', () => { if (!running) return false; stopWorker(); return true; });
  ipcMain.handle('list-tasks', async () => {
    try {
      const dirs = (await fs.readdir(taskRoot(), { withFileTypes: true })).filter(x => x.isDirectory() && validTaskId(x.name));
      const tasks = await Promise.all(dirs.map(async d => { try {
        const { folder, data } = await readTask(d.name);
        return { id: data.id, created: data.created, name: data.name, status: data.status };
      } catch { return null; } }));
      return tasks.filter(Boolean).sort((a,b) => b.created.localeCompare(a.created));
    } catch { return []; }
  });
  ipcMain.handle('task-thumbnail', async (_event, id) => {
    if (!validTaskId(id)) return { error: '任务编号无效。' };
    if (pendingThumbnails.has(id)) return pendingThumbnails.get(id);
    const work = thumbnailQueue.then(async () => {
      try {
        const { folder, data } = await readTask(id);
        if (data.status === 'running') return { unavailable: true };
        const folderStat = await fs.lstat(folder); if (!folderStat.isDirectory() || folderStat.isSymbolicLink()) return { unavailable: true };
        let final = path.join(folder, '成片', 'final.mp4');
        const finalDir = await fs.lstat(path.dirname(final)).catch(() => null);
        const finalStat = await fs.lstat(final).catch(() => null);
        if (!finalDir?.isDirectory() || finalDir.isSymbolicLink() || !finalStat?.isFile() || finalStat.isSymbolicLink()) final = null;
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
  ipcMain.handle('delete-task', async (_event, id) => {
    if (running || platformBusy) return { error:'当前有任务正在处理，请先等待或取消后再删除。' };
    let release;
    try {
      release = await acquireTaskLock(id);
      const deleted = await trashTask(taskRoot(), id, target => shell.trashItem(target));
      if (lastFolder && path.resolve(lastFolder).toLowerCase() === path.resolve(taskRoot(),id).toLowerCase()) { lastFolder = null; platformDrafts.clear(); }
      return deleted;
    } catch (err) { return { error:err.message }; }
    finally { if (release) await release().catch(() => {}); }
  });
  ipcMain.handle('task-exists', async (_event, id) => {
    if (!validTaskId(id)) return false;
    try { const stat = await fs.lstat(path.join(taskRoot(), id)); if (!stat.isDirectory() || stat.isSymbolicLink()) return false; await readTask(id); return true; }
    catch (error) { return error.code === 'ENOENT' ? false : null; }
  });
  handleDraft('load-task', async (_event, id) => {
    if (running || platformBusy) return { error: '请先等待当前任务结束。' };
    try {
      const { folder, data } = await readTask(id);
      const script = await fs.readFile(path.join(folder, '口播稿.txt'), 'utf8');
      const videoExists = await fs.stat(data.inputVideo).then(x => x.isFile()).catch(() => false);
      const musicExists = data.inputMusic ? await fs.stat(data.inputMusic).then(x => x.isFile()).catch(() => false) : false;
      const paths = { ...draftPaths(), music: musicExists ? data.inputMusic : null };
      let taskAssets;
      if (data.assets && typeof data.assets === 'object') {
        const resolveAsset = async key => {
          const file = taskAsset(folder, data.assets[key]);
          return file && await fs.stat(file).then(x => x.isFile()).catch(() => false) ? file : null;
        };
        paths.logo = await resolveAsset('logo'); paths.mask = await resolveAsset('mask'); paths.font = await resolveAsset('font'); paths.subtitleMask = await resolveAsset('subtitleMask');
        taskAssets = { logo: paths.logo ? { name: '任务 IP 图片', url: mediaUrl(paths.logo) } : null, mask: paths.mask ? { name: '任务蒙版图片', url: mediaUrl(paths.mask) } : null, font: paths.font ? { name: '任务字体', bytes: await fs.readFile(paths.font) } : null, subtitleMask: paths.subtitleMask ? { name: '任务字幕蒙版', url: mediaUrl(paths.subtitleMask) } : null };
      }
      const video = videoExists ? { name: path.basename(data.inputVideo), url: sourceVideoUrl(data.inputVideo) } : null;
      const music = paths.music ? { name: path.basename(paths.music), url: mediaUrl(paths.music) } : null;
      const finalPath = path.join(folder, '成片', 'final.mp4');
      const result = data.status === 'completed' && data.report && await fs.stat(finalPath).then(x => x.isFile()).catch(() => false) ? { report: data.report, video: mediaUrl(finalPath), folder, coverWarnings: data.coverWarnings || [], coverCancelled: !!data.coverCancelled } : null;
      const missingAssets = data.assets ? ['logo', 'mask', 'font', 'subtitleMask'].filter(key => data.assets[key] && !paths[key]) : [];
      const hashes = emptyAssets();
      for (const role of Object.keys(hashes)) if (paths[role]) hashes[role] = data.assetHashes?.[role] || (paths[role] === draftPaths()[role] ? selectedAssetHashes[role] : null) || await hashFile(paths[role]);
      const reference = data.templateRef ? { id: data.templateRef.id, revision: data.templateRef.revision, name: data.templateRef.name } : null;
      const response = { id: data.id, draftEpoch: draftEpoch + 1, templateRef: reference, script, video, music, settings: data.settings, result, status: data.status, taskAssets, warning: [!videoExists ? '原始视频已移动或不可用，请重新选择。' : '', data.inputMusic && !musicExists ? '背景音乐已移动或不可用，请重新选择。' : '', missingAssets.length ? `任务素材缺失：${missingAssets.join('、')}，请重新选择。` : ''].filter(Boolean).join(' ') };
      assignDraftPaths(paths); selectedAssetHashes = hashes; appliedTemplateRef = reference;
      selectedVideo = videoExists ? data.inputVideo : null; lastFolder = folder; platformDrafts.clear(); draftEpoch++;
      return response;
    } catch (err) { return { error: `无法打开任务：${err.message}` }; }
  });
  ipcMain.handle('load-platforms', async () => {
    if (!lastFolder) return { error: '请先生成或打开成片。' };
    try {
      const record = JSON.parse(await fs.readFile(path.join(lastFolder, 'task.json'), 'utf8'));
      const title = typeof record.settings?.coverTitle === 'string' ? record.settings.coverTitle : '';
      const data = {};
      for (const [key, name] of Object.entries(platformNames)) {
        const dir = path.join(lastFolder, '平台素材', name);
        let row;
        try { row = JSON.parse(await fs.readFile(path.join(dir, '编辑数据.json'), 'utf8')); }
        catch { row = { cover_text: title, frame_seconds: 0 }; }
        const cover = path.join(dir, '封面.jpg');
        const exists = await fs.stat(cover).then(x => x.isFile()).catch(() => false);
        data[key] = { ...row, coverUrl: exists ? mediaUrl(cover) : '' };
      }
      return { data };
    } catch (err) { return { error: err.message }; }
  });
  handleDraft('capture-platform-draft', (_event, key) => {
    if (running || platformBusy || !lastFolder || !Object.hasOwn(platformNames, key)) return { error: '当前平台不可编辑。' };
    platformDrafts.set(key, { logo:selectedLogo, mask:selectedMask, font:selectedFont });
    return { ok: true };
  });
  handleDraft('activate-platform-assets', async (_event, key) => {
    if (running || platformBusy || !lastFolder || !Object.hasOwn(platformNames, key)) return { error: '请先打开有效任务并等待当前操作完成。' };
    try {
      const folder = lastFolder, base = path.join(folder, '平台素材', platformNames[key]);
      let row = null;
      try { row = JSON.parse(await fs.readFile(path.join(base, '编辑数据.json'), 'utf8')); }
      catch (err) { if (err.code !== 'ENOENT') throw new Error('平台编辑数据无法读取。'); }
      const record = JSON.parse(await fs.readFile(path.join(folder, 'task.json'), 'utf8'));
      let sources = platformDrafts.get(key) || null;
      if (sources) {
        for (const kind of ['logo','mask','font']) if (sources[kind] && !await fs.stat(sources[kind]).then(x => x.isFile()).catch(() => false)) throw new Error(`平台${kind}草稿素材缺失，请重新选择。`);
      } else if (row && Object.hasOwn(row, 'asset_snapshot')) {
        const refs = row.asset_snapshot;
        if (!refs || typeof refs !== 'object' || Array.isArray(refs)) throw new Error('平台素材快照无效。');
        sources = {};
        for (const kind of ['logo','mask','font']) {
          const name = refs[kind];
          if (name == null) { sources[kind] = null; continue; }
          if (typeof name !== 'string' || !/^[0-9a-f-]{36}\.(png|ttf|otf)$/i.test(name)) throw new Error('平台素材快照路径无效。');
          const file = path.join(base, '配置素材', name);
          if (!await fs.stat(file).then(x => x.isFile()).catch(() => false)) throw new Error(`平台${kind}素材缺失，请重新选择。`);
          sources[kind] = file;
        }
      } else if (record.assets && typeof record.assets === 'object') {
        sources = {};
        for (const kind of ['logo','mask','font']) {
          const relative = record.assets[kind], file = relative ? taskAsset(folder, relative) : null;
          if (relative && (!file || !await fs.stat(file).then(x => x.isFile()).catch(() => false))) throw new Error(`任务${kind}素材缺失，请重新选择。`);
          sources[kind] = file;
        }
      }
      if (!sources) return { legacy: true };
      const fontBytes = sources.font ? await fs.readFile(sources.font) : null;
      selectedLogo = sources.logo; selectedMask = sources.mask; selectedFont = sources.font;
      return { logo: sources.logo ? { name:'平台 IP 图片', url:mediaUrl(sources.logo) } : null, mask: sources.mask ? { name:'平台蒙版图片', url:mediaUrl(sources.mask) } : null, font: fontBytes ? { name:'平台字体', bytes:fontBytes } : null };
    } catch (err) { return { error: err.message }; }
  });
  ipcMain.handle('save-platform', async (_event, key, row) => {
    if (draftMutationBusy || platformBusy || running || quitting) return { error: '正在处理任务或切换配置，请稍候。', code: 'DRAFT_BUSY' };
    if (!lastFolder || !Object.hasOwn(platformNames, key)) return { error: '请先打开有效的成片和平台。' };
    const controller = new AbortController(); platformController = controller; platformBusy = true;
    const folder = lastFolder, sources = { logo: selectedLogo, mask: selectedMask, font: selectedFont };
    try {
      const settings = JSON.parse(JSON.stringify(row));
      activePlatform = (async () => {
        const record = JSON.parse(await fs.readFile(path.join(folder, 'task.json'), 'utf8'));
        return taskService.savePlatform({ taskId: record.id, platform: key, row: settings, assets: sources }, { signal: controller.signal });
      })();
      const saved = await activePlatform; platformDrafts.delete(key);
      return { coverUrl: mediaUrl(saved.coverPath) };
    } catch (error) { return { error: error.message }; }
    finally { platformBusy = false; activePlatform = null; platformController = null; }
  });
  ipcMain.handle('open-folder', () => lastFolder ? shell.openPath(lastFolder) : null);
  async function openExportFolder(folder) {
    try { return (await shell.openPath(folder)) || ''; }
    catch (error) { return error.message || '无法打开文件夹'; }
  }
  ipcMain.handle('export-platform', async (_event, key, kind) => {
    if (!lastFolder || !Object.hasOwn(platformNames, key) || kind !== 'cover') return { error: '平台或文件类型无效。' };
    const name = platformNames[key], filename = '封面.jpg';
    const source = path.join(lastFolder, '平台素材', name, filename);
    try {
      if (!await fs.stat(source).then(x => x.isFile()).catch(() => false)) return { error: '请先生成并保存该平台的封面。' };
      const selection = await dialog.showSaveDialog({ title: `导出${name}${filename}`, defaultPath: `${name}-${filename}`, filters: [{ name: 'JPEG 图片', extensions: ['jpg'] }] });
      if (selection.canceled || !selection.filePath) return { cancelled: true };
      if (path.resolve(selection.filePath).toLowerCase() === path.resolve(source).toLowerCase()) return { error: '目标文件与原文件相同。' };
      await fs.copyFile(source, selection.filePath);
      return { ok: true, folder: path.dirname(selection.filePath), openError: await openExportFolder(path.dirname(selection.filePath)) };
    } catch (err) { return { error: err.message }; }
  });
  const exportDirectoryFile = path.join(app.getPath('userData'), 'export-directory.json');
  async function readExportDirectory() {
    try { const data = JSON.parse(await fs.readFile(exportDirectoryFile, 'utf8')); return typeof data.path === 'string' && path.isAbsolute(data.path) ? data.path : ''; } catch { return ''; }
  }
  async function chooseExportDirectory() {
    const selected = await dialog.showOpenDialog({ title:'选择成品导出目录', properties:['openDirectory','createDirectory'], defaultPath:await readExportDirectory() || undefined });
    if (selected.canceled || !selected.filePaths[0]) return { cancelled:true };
    const directory = path.resolve(selected.filePaths[0]);
    const stat = await fs.stat(directory); if (!stat.isDirectory()) throw new Error('导出位置不是文件夹。');
    await fs.mkdir(path.dirname(exportDirectoryFile), { recursive:true });
    const temp = `${exportDirectoryFile}.${randomUUID()}.tmp`;
    try { await fs.writeFile(temp, JSON.stringify({path:directory}), {encoding:'utf8',flag:'wx'}); await fs.rename(temp, exportDirectoryFile); }
    finally { await fs.rm(temp, {force:true}).catch(() => {}); }
    return { directory };
  }
  ipcMain.handle('get-export-directory', async () => ({ directory:await readExportDirectory() }));
  ipcMain.handle('select-export-directory', async () => { try { return await chooseExportDirectory(); } catch (error) { return { error:`无法设置导出目录：${error.message}` }; } });
  ipcMain.handle('export-deliverables', async () => {
    if (!lastFolder || running || platformBusy) return { error:'请先打开成片并等待当前操作完成。' };
    platformBusy = true;
    let release, target;
    try {
      const folder = lastFolder;
      release = await acquireTaskLock(path.basename(folder));
      const video = path.join(folder, '成片', 'final.mp4');
      if (!await fs.stat(video).then(s=>s.isFile()).catch(()=>false)) throw new Error('成片视频不存在，请重新打开任务。');
      let directory = await readExportDirectory();
      if (!directory) { const chosen = await chooseExportDirectory(); if (chosen.cancelled) return chosen; directory = chosen.directory; }
      const realFolder = await fs.realpath(folder), realDirectory = await fs.realpath(directory);
      const relative = path.relative(realFolder, realDirectory);
      if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) throw new Error('请选择任务文件夹以外的导出目录，避免导出文件随任务删除。');
      const available = [];
      for (const name of Object.values(platformNames)) {
        const cover = path.join(folder, '平台素材', name, '封面.jpg');
        if (await fs.stat(cover).then(s=>s.isFile()).catch(()=>false)) available.push(name);
      }
      const record = JSON.parse(await fs.readFile(path.join(folder, 'task.json'), 'utf8'));
      target = await createUniqueExportDirectory(fs, path, directory, exportName(record));
      await fs.copyFile(video, path.join(target, '成片.mp4'), require('node:fs').constants.COPYFILE_EXCL);
      for (const name of available) {
        await fs.copyFile(path.join(folder, '平台素材', name, '封面.jpg'), path.join(target, `${name}-封面.jpg`), require('node:fs').constants.COPYFILE_EXCL);
      }
      return { ok:true, folder:target, platforms:available, directory, openError: await openExportFolder(target) };
    } catch (error) { return { error:`导出未完成：${error.message}${target ? `；已创建的目录：${target}` : ''}` }; }
    finally { if (release) await release().catch(()=>{}); platformBusy = false; }
  });
  ipcMain.handle('export-all-platforms', async () => {
    if (!lastFolder) return { error: '请先生成平台素材。' };
    const folder = lastFolder;
    try {
      const available = [];
      for (const name of Object.values(platformNames)) {
        const base = path.join(folder, '平台素材', name);
        const exists = await Promise.all(['封面.jpg'].map(f => fs.stat(path.join(base, f)).then(s => s.isFile()).catch(() => false)));
        if (exists.every(Boolean)) available.push(name);
      }
      if (!available.length) return { error: '请先保存至少一个平台的素材。' };
      const selected = await dialog.showOpenDialog({ title: '选择导出位置', properties: ['openDirectory', 'createDirectory'] });
      if (selected.canceled || !selected.filePaths[0]) return { cancelled: true };
      const target = path.join(selected.filePaths[0], `短视频平台素材-${Date.now()}-${randomUUID().slice(0, 4)}`);
      await fs.mkdir(target);
      for (const name of available) {
        await fs.copyFile(path.join(folder, '平台素材', name, '封面.jpg'), path.join(target, `${name}-封面.jpg`), require('node:fs').constants.COPYFILE_EXCL);
      }
      return { ok: true, folder: target, platforms: available, openError: await openExportFolder(target) };
    } catch (err) { return { error: `导出未完成：${err.message}` }; }
  });
  makeWindow();
});
app.on('before-quit', event => {
  if (!quitting && (activeJob || activePlatform || ownedWork.size)) {
    event.preventDefault(); quitting = true; stopOwnedWork().finally(() => app.quit());
  }
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    if (!quitting) { quitting = true; stopOwnedWork().finally(() => app.quit()); }
  } else { stopOwnedWork(); }
});
