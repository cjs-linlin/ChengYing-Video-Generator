const { app, BrowserWindow, dialog, ipcMain, protocol, net, shell, nativeImage } = require('electron');
const { spawn, execFile } = require('node:child_process');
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
// Preserve the development version's logo and mask settings in the packaged build.
app.setPath('userData', path.join(app.getPath('appData'), 'short-video-desktop'));
const library = createLibrary(app.getPath('userData'));

protocol.registerSchemesAsPrivileged([{ scheme: 'studio-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }]);
const files = new Map();
const videoSourceTokens = new Set();
const pendingVideoPreviews = new Map();
let selectedVideo = null, selectedMusic = null, lastFolder = null, running = false, worker = null, cancelRequested = false, platformBusy = false;
let selectedLogo = null, selectedMask = null, selectedFont = null, selectedSubtitleMask = null;
let librarySelectedMusic = null;
const platformDrafts = new Map();
const coverFonts = { 'Microsoft YaHei': ['微软雅黑', 'msyh.ttc'], SimHei: ['黑体', 'simhei.ttf'], SimSun: ['宋体', 'simsun.ttc'], KaiTi: ['楷体', 'simkai.ttf'], FangSong: ['仿宋', 'simfang.ttf'], LiSu: ['隶书', 'SIMLI.TTF'], YouYuan: ['幼圆', 'SIMYOU.TTF'], STCaiyun: ['华文彩云', 'STCAIYUN.TTF'], STHupo: ['华文琥珀', 'STHUPO.TTF'], STLiti: ['华文隶书', 'STLITI.TTF'], STXinwei: ['华文新魏', 'STXINWEI.TTF'], STXingkai: ['华文行楷', 'STXINGKA.TTF'] };
const platformNames = { xiaohongshu: '小红书', douyin: '抖音', shipinhao: '视频号' };
const taskRoot = () => path.join(app.getPath('documents'), '短视频工作台', '任务');
const pendingThumbnails = new Map();
let thumbnailQueue = Promise.resolve();
async function acquireTaskLock(id) {
  if (!validTaskId(id)) throw new Error('任务编号无效。');
  const dir = path.join(app.getPath('userData'), 'task-locks'); await fs.mkdir(dir, {recursive:true});
  const lock = path.join(dir, id);
  try { await fs.mkdir(lock); } catch (err) { if (['EEXIST','EPERM','EACCES'].includes(err.code)) throw new Error('该任务正在由其他工作台处理，请等待完成后重试。'); throw err; }
  return () => fs.rmdir(lock);
}
async function saveTask(folder, data) {
  const temp = path.join(folder, 'task.json.tmp');
  await fs.writeFile(temp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(temp, path.join(folder, 'task.json'));
}
async function readTask(id) {
  if (!validTaskId(id)) throw new Error('任务编号无效');
  const folder = path.join(taskRoot(), id);
  const data = JSON.parse(await fs.readFile(path.join(folder, 'task.json'), 'utf8'));
  if (data.id !== id) throw new Error('任务记录无效');
  return { folder, data };
}
async function snapshotAsset(folder, name, source) {
  if (!source) return null;
  const stat = await fs.stat(source).catch(() => null);
  if (!stat?.isFile()) throw new Error(`任务素材不可用：${name}，请重新选择。`);
  const relative = path.join('任务素材', `${name}${path.extname(source).toLowerCase()}`);
  await fs.mkdir(path.join(folder, '任务素材'), { recursive: true });
  await fs.copyFile(source, path.join(folder, relative));
  return relative;
}
function taskAsset(folder, relative) {
  if (typeof relative !== 'string' || !/^任务素材[\\/](logo|mask|font|music|subtitle-mask)\.[a-z0-9]+$/i.test(relative)) return null;
  return path.join(folder, relative);
}
function stopWorker() {
  cancelRequested = true;
  if (worker && worker.pid && worker.exitCode === null) {
    if (process.platform === 'win32') execFile('taskkill', ['/pid', String(worker.pid), '/t', '/f'], { windowsHide: true }, () => {});
    else worker.kill('SIGTERM');
  }
}
const fallbackVoices = ['zh-CN-XiaoxiaoNeural', 'zh-CN-XiaoyiNeural', 'zh-CN-YunxiNeural', 'zh-CN-YunyangNeural'].map(id => ({ id, gender: '', locale: 'zh-CN' }));
let availableVoices = fallbackVoices;
const projectSongs = 'D:\\vscode\\02项目\\MoneyPrinterTurbo\\resource\\songs';
function mediaUrl(file) { const id = randomUUID(); files.set(id, file); return `studio-media://local/${id}`; }
function sourceVideoUrl(file) { const url = mediaUrl(file); videoSourceTokens.add(new URL(url).pathname.slice(1)); return url; }
function backendCommand(kind, args) {
  const env = { ...process.env, PYTHONUTF8: '1' };
  if (app.isPackaged) {
    const bin = path.join(process.resourcesPath, 'ffmpeg');
    env.PATH = `${bin}${path.delimiter}${env.PATH || ''}`;
    return { command: path.join(process.resourcesPath, 'backend', 'studio-backend.exe'), args: [kind, ...args], env };
  }
  const scripts = { media: 'media_prototype.py', voice: 'voice_service.py', platform: 'platform_assets.py', font: 'font_service.py' };
  return { command: path.join(__dirname, '..', '.venv', 'Scripts', 'python.exe'), args: [path.join(__dirname, '..', scripts[kind]), ...args], env };
}
function voiceProcess(args) {
  return new Promise((resolve, reject) => {
    const backend = backendCommand('voice', args);
    const process = spawn(backend.command, backend.args, { windowsHide: true, env: backend.env });
    let stdout = '', stderr = '';
    process.stdout.on('data', c => { stdout += c.toString('utf8'); });
    process.stderr.on('data', c => { stderr += c.toString('utf8'); });
    process.on('error', reject);
    process.on('close', code => code === 0 ? resolve(stdout) : reject(new Error(stderr.trim() || '配音服务不可用')));
  });
}
function makeWindow() {
  const win = new BrowserWindow({ width: 1300, height: 900, minWidth: 840, minHeight: 650, autoHideMenuBar: true, backgroundColor: '#f6f2eb', title: '短视频工作台', webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  win.loadFile(path.join(__dirname, '../dist/index.html'));
}
app.whenReady().then(() => {
  const libraryCall = fn => async (_event, ...args) => {
    try { return await fn(...args); } catch (error) { return { error: error.message }; }
  };
  ipcMain.handle('library-list', libraryCall(async () => {
    const migration = await library.migrateLegacy();
    await library.ensureBuiltinPresets();
    const data = await library.list();
    data.warnings = migration.warnings;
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
      return { ...item, missingAssets, ...(item.type === 'music' ? { previewUrl } : {}) };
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
      await new Promise((resolve, reject) => {
        const child = spawn(backend.command, backend.args, {windowsHide:true,env:backend.env});
        let stderr=''; const timer=setTimeout(()=>child.kill(),60000);
        child.stderr.on('data', chunk => { stderr=(stderr+chunk.toString('utf8')).slice(-4000); });
        child.on('error', error=>{clearTimeout(timer);reject(error)});
        child.on('close', code=>{clearTimeout(timer);code===0 ? resolve() : reject(new Error(stderr.trim() || '预览生成失败'));});
        child.stdin.on('error',()=>{}); child.stdin.end(JSON.stringify({platform:request.platform,data:row}));
      });
      const bytes = await fs.readFile(path.join(temp,'平台素材',platformNames[request.platform],'封面.jpg'));
      return { url:`data:image/jpeg;base64,${bytes.toString('base64')}` };
    } catch (error) { return { error:`封面预览失败：${error.message}` }; }
    finally { if (temp) await fs.rm(temp,{recursive:true,force:true}).catch(()=>{}); }
  });
  ipcMain.handle('library-save-config', libraryCall(async data => {
    if (data?.type === 'music' && data.settings?.sourcePath === 'selected') {
      if (!librarySelectedMusic) throw new Error('请先选择背景音乐。');
      data = { ...data, settings: { ...data.settings, sourcePath: librarySelectedMusic } };
    }
    if (data?.type === 'music' && data.settings?.sourcePath) {
      const stored = (await library.list()).configs.some(x => x.type === 'music' && x.settings.sourcePath === data.settings.sourcePath);
      if (data.settings.sourcePath !== librarySelectedMusic && !stored) throw new Error('请先选择有效的背景音乐。');
    }
    return library.saveConfig(data);
  }));
  ipcMain.handle('library-delete-config', libraryCall(id => library.removeConfig(id)));
  ipcMain.handle('library-use-music', libraryCall(async id => {
    const item = (await library.list()).configs.find(x => x.id === id && x.type === 'music');
    const file = item?.settings?.sourcePath;
    if (!file || !await fs.stat(file).then(x => x.isFile()).catch(() => false)) throw new Error('背景音乐文件缺失，请重新选择。');
    selectedMusic = file;
    return { name: path.basename(file), url: mediaUrl(file) };
  }));
  ipcMain.handle('library-use-cover', libraryCall(async id => {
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
  ipcMain.handle('library-use-image', libraryCall(async (id, role) => {
    if (!['logo','mask'].includes(role)) throw new Error('图片用途无效。');
    const item = (await library.list()).images.find(x => x.id === id);
    if (!item || item.category !== (role === 'logo' ? 'ip' : 'background')) throw new Error('图片分类与用途不符。');
    const file = await library.imagePath(id);
    if (role === 'logo') selectedLogo = file; else selectedMask = file;
    return { name: item.name, url: mediaUrl(file) };
  }));
  ipcMain.handle('library-use-subtitle-mask', libraryCall(async id => {
    if (!id) { selectedSubtitleMask = null; return { ok: true }; }
    const item = (await library.list()).images.find(x => x.id === id && x.category === 'background');
    if (!item || item.missing) throw new Error('字幕蒙版图片缺失，请重新选择。');
    const file = await library.imagePath(id);
    selectedSubtitleMask = file;
    return { name: item.name, url: mediaUrl(file) };
  }));
  ipcMain.handle('library-clear-asset', libraryCall(async role => {
    if (role === 'logo') selectedLogo = null;
    else if (role === 'mask') selectedMask = null;
    else if (role === 'font') selectedFont = null;
    else throw new Error('素材用途无效。');
    return { ok: true };
  }));
  ipcMain.handle('library-use-font', libraryCall(async id => {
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
    await new Promise((resolve, reject) => {
      const backend = backendCommand('font', ['--font', source]);
      const child = spawn(backend.command, backend.args, { windowsHide: true, env: backend.env });
      let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
      child.on('error', reject); child.on('close', code => code === 0 ? resolve() : reject(new Error(stderr.trim() || '字体无法使用')));
    });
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
  ipcMain.handle('select-video', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '视频', extensions: ['mp4', 'mov', 'mkv', 'avi'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    selectedVideo = result.filePaths[0];
    return { name: path.basename(selectedVideo), url: sourceVideoUrl(selectedVideo), size: (await fs.stat(selectedVideo)).size };
  });
  ipcMain.handle('clear-video', () => {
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
              const ffmpeg = app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg') : 'ffmpeg';
              await new Promise((resolve, reject) => execFile(ffmpeg, ['-nostdin','-v','error','-i',source,'-map','0:v:0','-map','0:a:0?','-vf',"scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",'-c:v','libx264','-preset','veryfast','-crf','23','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',temp], {windowsHide:true,timeout:300000}, error => error ? reject(error) : resolve()));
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
  ipcMain.handle('get-logo', async () => {
    try {
      const conf = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'logo-settings.json'), 'utf8'));
      if (typeof conf.file !== 'string' || !/^[0-9a-f-]{36}\.png$/.test(conf.file)) return null;
      const file = path.join(app.getPath('userData'), 'logos', conf.file);
      if (!(await fs.stat(file)).isFile()) return null;
      selectedLogo = file;
      return { name: conf.name || '个人 Logo', url: mediaUrl(file), opaque: !!conf.opaque };
    } catch { selectedLogo = null; return null; }
  });
  ipcMain.handle('select-logo', async () => {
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
  ipcMain.handle('clear-logo', async () => {
    try { await fs.writeFile(path.join(app.getPath('userData'), 'logo-settings.json'), '{}', 'utf8'); selectedLogo = null; return { ok: true }; }
    catch (err) { return { error: err.message }; }
  });
  ipcMain.handle('get-mask', async () => {
    try {
      const conf = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'mask-settings.json'), 'utf8'));
      if (typeof conf.file !== 'string' || !/^[0-9a-f-]{36}\.png$/.test(conf.file)) return null;
      const file = path.join(app.getPath('userData'), 'masks', conf.file);
      if (!(await fs.stat(file)).isFile()) return null;
      selectedMask = file;
      return { name: conf.name || '自定义蒙版', url: mediaUrl(file) };
    } catch { selectedMask = null; return null; }
  });
  ipcMain.handle('select-mask', async () => {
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
  ipcMain.handle('clear-mask', async () => {
    try { await fs.writeFile(path.join(app.getPath('userData'), 'mask-settings.json'), '{}', 'utf8'); selectedMask = null; return { ok: true }; }
    catch (err) { return { error: err.message }; }
  });
  ipcMain.handle('list-cover-fonts', async () => {
    const fontsPath = path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
    const items = await Promise.all(Object.entries(coverFonts).map(async ([id, [name, file]]) => (await fs.stat(path.join(fontsPath, file)).then(s => s.isFile()).catch(() => false)) ? { id, name } : null));
    return items.filter(Boolean);
  });
  ipcMain.handle('get-cover-font', async () => {
    try {
      const config = JSON.parse(await fs.readFile(path.join(app.getPath('userData'), 'cover-font-settings.json'), 'utf8'));
      if (typeof config.file !== 'string' || !/^[0-9a-f-]{36}\.(ttf|otf)$/.test(config.file)) return null;
      const file = path.join(app.getPath('userData'), 'cover-fonts', config.file);
      const stat = await fs.stat(file); if (!stat.isFile() || stat.size > 20 * 1024 * 1024) return null;
      const bytes = await fs.readFile(file); selectedFont = file;
      return { name: config.name || '自定义字体', bytes };
    } catch { selectedFont = null; return null; }
  });
  ipcMain.handle('select-cover-font', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '字体文件', extensions: ['ttf', 'otf'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    try {
      const source = result.filePaths[0], stat = await fs.stat(source);
      if (stat.size < 12 || stat.size > 20 * 1024 * 1024) throw new Error('字体文件大小无效，请选择不超过 20 MB 的 TTF 或 OTF 文件');
      const bytes = await fs.readFile(source), header = bytes.subarray(0, 4).toString('hex');
      if (!['00010000', '4f54544f', '74727565'].includes(header)) throw new Error('字体格式不受支持，请选择 TTF 或 OTF 文件');
      await new Promise((resolve, reject) => {
        const backend = backendCommand('font', ['--font', source]);
        const child = spawn(backend.command, backend.args, { windowsHide: true, env: backend.env });
        let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
        child.on('error', reject); child.on('close', code => code === 0 ? resolve() : reject(new Error(stderr.trim() || '字体无法使用')));
      });
      const dir = path.join(app.getPath('userData'), 'cover-fonts'); await fs.mkdir(dir, { recursive: true });
      const ext = path.extname(source).toLowerCase(), file = `${randomUUID()}${ext}`, target = path.join(dir, file);
      await fs.writeFile(target, bytes);
      await fs.writeFile(path.join(app.getPath('userData'), 'cover-font-settings.json'), JSON.stringify({ file, name: path.basename(source) }), 'utf8');
      selectedFont = target;
      return { name: path.basename(source), bytes };
    } catch (err) { return { error: err.message }; }
  });
  ipcMain.handle('select-music', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: '音频', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg'] }] });
    if (result.canceled || !result.filePaths[0]) return null;
    selectedMusic = result.filePaths[0];
    return { name: path.basename(selectedMusic), url: mediaUrl(selectedMusic) };
  });
  ipcMain.handle('list-music', async () => {
    try { return (await fs.readdir(projectSongs, { withFileTypes: true })).filter(item => item.isFile() && /\.(mp3|wav|m4a|aac|ogg)$/i.test(item.name)).map(item => item.name).sort(); }
    catch { return []; }
  });
  ipcMain.handle('select-project-music', async (_event, name) => {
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
      return { voices: availableVoices, live: true };
    } catch { availableVoices = fallbackVoices; return { voices: availableVoices, live: false }; }
  });
  ipcMain.handle('preview-voice', async (_event, voice, rate) => {
    if (!availableVoices.some(v => v.id === voice) || !Number.isFinite(rate) || rate < .75 || rate > 1.5) return { error: '音色或语速无效' };
    try {
      const folder = path.join(app.getPath('temp'), 'short-video-studio-previews');
      await fs.mkdir(folder, { recursive: true });
      const file = path.join(folder, `${randomUUID()}.mp3`);
      await voiceProcess(['preview', '--voice', voice, '--rate', String(rate), '--output', file]);
      return { url: mediaUrl(file) };
    } catch (error) { return { error: error.message }; }
  });
  ipcMain.handle('start-job', async (event, job) => {
    if (running || platformBusy) return { error: '已有任务正在处理' };
    if (!selectedVideo || typeof job?.script !== 'string' || !job.script.trim() || job.script.length > 30000) return { error: '请选择视频并输入不超过 30000 字的口播稿' };
    if (typeof job.coverTitle !== 'string' || job.coverTitle.length > 40 || !Array.isArray(job.platforms) || job.platforms.some(x => !Object.hasOwn(platformNames, x)) || (job.platforms.length && !job.coverTitle.trim())) return { error: '请选择平台并填写不超过 40 字的封面标题。' };
    if (!['9:16', '16:9', '4:3', '1:1', '3:4'].includes(job.videoAspect)) return { error: '视频画面比例无效，请重新选择。' };
    if (!availableVoices.some(v => v.id === job.voice) || !Number.isFinite(job.rate) || job.rate < .75 || job.rate > 1.5 || typeof job.subtitle !== 'boolean' || typeof job.subtitleMask !== 'boolean' || typeof job.music !== 'boolean' || !Number.isFinite(job.volume) || job.volume < 0 || job.volume > .5 || !Number.isFinite(job.musicSpeed) || job.musicSpeed < .5 || job.musicSpeed > 4 || (job.music && !selectedMusic) || !['Microsoft YaHei','SimHei','SimSun'].includes(job.subtitleFont) || ![12,14,17,20,24,28,32].includes(job.subtitleSize) || !['white','yellow'].includes(job.subtitleColor) || !['low','bottom','raised','higher'].includes(job.subtitlePosition)) return { error: '生成参数无效' };
    const maskStyle = job.subtitleMaskStyle;
    if (maskStyle != null && (typeof maskStyle !== 'object' || !['color','image'].includes(maskStyle.mode) || typeof maskStyle.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(maskStyle.color) || !Number.isFinite(maskStyle.opacity) || maskStyle.opacity < 0 || maskStyle.opacity > 100 || (job.subtitle && job.subtitleMask && maskStyle.mode === 'image' && !selectedSubtitleMask))) return { error: '字幕蒙版设置无效或图片未选择。' };
    running = true;
    cancelRequested = false;
    let folder, record;
    try {
      const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
      folder = path.join(taskRoot(), id);
      await fs.mkdir(folder, { recursive: true });
      const scriptFile = path.join(folder, '口播稿.txt'); await fs.writeFile(scriptFile, job.script, 'utf8');
      record = { id, created: new Date().toISOString(), status: 'running', ownerPid: process.pid, inputVideo: selectedVideo, inputMusic: job.music ? selectedMusic : null, settings: { ...job, script: undefined }, name: job.script.trim().slice(0, 32) };
      await saveTask(folder, record);
      const hasCover = job.platforms.length > 0;
      const assets = {
        logo: await snapshotAsset(folder, 'logo', hasCover ? selectedLogo : null),
        mask: await snapshotAsset(folder, 'mask', hasCover && (!job.coverStyle || job.coverStyle.mask_mode === 'custom') ? selectedMask : null),
        font: await snapshotAsset(folder, 'font', hasCover && (!job.coverStyle || job.coverStyle.title_font === 'custom') ? selectedFont : null),
        music: await snapshotAsset(folder, 'music', job.music ? selectedMusic : null),
        subtitleMask: await snapshotAsset(folder, 'subtitle-mask', job.subtitle && job.subtitleMask && maskStyle?.mode === 'image' ? selectedSubtitleMask : null)
      };
      const taskMusic = assets.music ? taskAsset(folder, assets.music) : null;
      record.inputMusic = taskMusic; record.assets = assets;
      await saveTask(folder, record);
      const output = path.join(folder, '成片');
      const args = ['--video', selectedVideo, '--text', scriptFile, '--output', output, '--voice', job.voice, '--rate', String(job.rate), '--aspect', job.videoAspect];
      if (!job.subtitle) args.push('--no-subtitle');
      if (!job.subtitleMask) args.push('--no-subtitle-mask');
      if (maskStyle) {
        args.push('--subtitle-mask-mode', maskStyle.mode, '--subtitle-mask-color', maskStyle.color, '--subtitle-mask-opacity', String(maskStyle.opacity));
        if (assets.subtitleMask) args.push('--subtitle-mask-image', taskAsset(folder, assets.subtitleMask));
      }
      args.push('--subtitle-font', job.subtitleFont, '--subtitle-size', String(job.subtitleSize), '--subtitle-color', job.subtitleColor, '--subtitle-position', job.subtitlePosition);
      if (job.music) args.push('--bgm', taskMusic, '--bgm-volume', String(job.volume), '--bgm-speed', String(job.musicSpeed));
      if (cancelRequested) throw new Error('任务已取消');
      const backend = backendCommand('media', args);
      await fs.access(backend.command).catch(() => { throw new Error('未找到本地处理组件，请检查安装或按 README 安装开发依赖。'); });
      const result = await new Promise((resolve, reject) => {
        let stdout = '', stderr = '';
        worker = spawn(backend.command, backend.args, { windowsHide: true, env: backend.env });
        worker.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
        worker.stderr.on('data', chunk => { const msg = chunk.toString('utf8'); stderr += msg; event.sender.send('progress', msg); });
        worker.on('error', reject);
        worker.on('close', code => { worker = null; cancelRequested ? reject(new Error('任务已取消')) : code === 0 ? resolve(stdout) : reject(new Error(stderr.trim() || `处理失败（${code}）`)); });
      });
      const report = JSON.parse(result); lastFolder = folder; platformDrafts.clear();
      if (assets.logo) selectedLogo = taskAsset(folder, assets.logo);
      if (assets.mask) selectedMask = taskAsset(folder, assets.mask);
      if (assets.font) selectedFont = taskAsset(folder, assets.font);
      if (assets.subtitleMask) selectedSubtitleMask = taskAsset(folder, assets.subtitleMask);
      record.status = 'completed'; record.report = report; await saveTask(folder, record);
      return { id, report, video: mediaUrl(path.join(output, 'final.mp4')), folder };
    } catch (err) {
      if (record && folder) { record.status = cancelRequested ? 'cancelled' : 'failed'; record.error = err.message; try { await saveTask(folder, record); } catch {} }
      return { error: err.message, cancelled: cancelRequested };
    } finally { running = false; }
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
              const ffmpeg = app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg') : 'ffmpeg';
              await new Promise((resolve, reject) => execFile(ffmpeg, ['-nostdin','-v','error','-ss','0','-i',source,'-frames:v','1','-vf','scale=480:270:force_original_aspect_ratio=decrease','-q:v','4',temp], {windowsHide:true,timeout:15000}, error => error ? reject(error) : resolve()));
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
  ipcMain.handle('load-task', async (_event, id) => {
    if (running || platformBusy) return { error: '请先等待当前任务结束。' };
    try {
      const { folder, data } = await readTask(id);
      const script = await fs.readFile(path.join(folder, '口播稿.txt'), 'utf8');
      const videoExists = await fs.stat(data.inputVideo).then(x => x.isFile()).catch(() => false);
      const musicExists = data.inputMusic ? await fs.stat(data.inputMusic).then(x => x.isFile()).catch(() => false) : false;
      selectedVideo = videoExists ? data.inputVideo : null; selectedMusic = musicExists ? data.inputMusic : null; lastFolder = folder; platformDrafts.clear();
      let taskAssets;
      if (data.assets && typeof data.assets === 'object') {
        const resolveAsset = async key => {
          const file = taskAsset(folder, data.assets[key]);
          return file && await fs.stat(file).then(x => x.isFile()).catch(() => false) ? file : null;
        };
        selectedLogo = await resolveAsset('logo'); selectedMask = await resolveAsset('mask'); selectedFont = await resolveAsset('font'); selectedSubtitleMask = await resolveAsset('subtitleMask');
        taskAssets = { logo: selectedLogo ? { name: '任务 IP 图片', url: mediaUrl(selectedLogo) } : null, mask: selectedMask ? { name: '任务蒙版图片', url: mediaUrl(selectedMask) } : null, font: selectedFont ? { name: '任务字体', bytes: await fs.readFile(selectedFont) } : null, subtitleMask: selectedSubtitleMask ? { name: '任务字幕蒙版', url: mediaUrl(selectedSubtitleMask) } : null };
      }
      const video = selectedVideo ? { name: path.basename(selectedVideo), url: sourceVideoUrl(selectedVideo) } : null;
      const music = selectedMusic ? { name: path.basename(selectedMusic), url: mediaUrl(selectedMusic) } : null;
      const finalPath = path.join(folder, '成片', 'final.mp4');
      const result = data.status === 'completed' && data.report && await fs.stat(finalPath).then(x => x.isFile()).catch(() => false) ? { report: data.report, video: mediaUrl(finalPath), folder } : null;
      const missingAssets = data.assets ? ['logo', 'mask', 'font', 'subtitleMask'].filter(key => data.assets[key] && !({ logo: selectedLogo, mask: selectedMask, font: selectedFont, subtitleMask: selectedSubtitleMask })[key]) : [];
      return { id: data.id, script, video, music, settings: data.settings, result, status: data.status, taskAssets, warning: [!videoExists ? '原始视频已移动或不可用，请重新选择。' : '', data.inputMusic && !musicExists ? '背景音乐已移动或不可用，请重新选择。' : '', missingAssets.length ? `任务素材缺失：${missingAssets.join('、')}，请重新选择。` : ''].filter(Boolean).join(' ') };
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
  ipcMain.handle('capture-platform-draft', (_event, key) => {
    if (running || platformBusy || !lastFolder || !Object.hasOwn(platformNames, key)) return { error: '当前平台不可编辑。' };
    platformDrafts.set(key, { logo:selectedLogo, mask:selectedMask, font:selectedFont });
    return { ok: true };
  });
  ipcMain.handle('activate-platform-assets', async (_event, key) => {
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
    if (platformBusy || running) return { error: '正在处理任务，请稍候。' };
    if (!lastFolder || !Object.hasOwn(platformNames, key)) return { error: '请先打开有效的成片和平台。' };
    if (!row || typeof row !== 'object' || !Number.isFinite(row.frame_seconds) || row.frame_seconds < 0 || typeof row.cover_text !== 'string' || !row.cover_text.trim() || row.cover_text.length > 40 || !Number.isFinite(row.mask_opacity) || row.mask_opacity < 0 || row.mask_opacity > 100 || !['white','custom'].includes(row.mask_mode) || (row.mask_mode === 'custom' && !selectedMask) || !['left','center','right'].includes(row.logo_position) || !Number.isInteger(row.logo_size) || row.logo_size < 5 || row.logo_size > 50 || !['top','middle','bottom'].includes(row.title_position) || typeof row.title_color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(row.title_color) || !['left','center','right'].includes(row.title_align) || !(Object.hasOwn(coverFonts, row.title_font) || (row.title_font === 'custom' && selectedFont)) || !Number.isInteger(row.title_size) || row.title_size < 48 || row.title_size > 240 || !['normal','bold'].includes(row.title_weight) || typeof row.title_outline !== 'boolean' || !['plain','shadow','stereo','double','gradient'].includes(row.title_effect)) return { error: '请检查标题字体、颜色、蒙版或位置设置。' };
    platformBusy = true;
    let release;
    try {
      const folder = lastFolder;
      const record = JSON.parse(await fs.readFile(path.join(folder, 'task.json'), 'utf8'));
      release = await acquireTaskLock(record.id);
      if (!await fs.stat(path.join(folder,'task.json')).then(x => x.isFile()).catch(() => false)) throw new Error('任务已不存在，请返回任务列表刷新。');
      const video = record.inputVideo;
      if (!video || !await fs.stat(video).then(x => x.isFile()).catch(() => false)) throw new Error('原视频不可用，无法选帧。请恢复原视频后重试。');
      const final = path.join(folder, '成片', 'final.mp4');
      if (!await fs.stat(final).then(x => x.isFile()).catch(() => false)) throw new Error('没有找到成片，请先生成视频。');
      const assetDir = path.join(folder, '平台素材', platformNames[key], '配置素材');
      const refs = {};
      async function snapshotPlatformAsset(kind, source) {
        if (!source) { refs[kind] = null; return null; }
        if (!await fs.stat(source).then(x => x.isFile()).catch(() => false)) throw new Error(`封面${kind}素材缺失，请重新选择。`);
        const ext = path.extname(source).toLowerCase();
        if (!(kind === 'font' ? ['.ttf','.otf'] : ['.png']).includes(ext)) throw new Error('封面素材格式无效。');
        await fs.mkdir(assetDir, { recursive: true });
        const name = `${randomUUID()}${ext}`, dest = path.join(assetDir, name);
        await fs.copyFile(source, dest); refs[kind] = name; return dest;
      }
      const logoFile = await snapshotPlatformAsset('logo', selectedLogo);
      const maskFile = await snapshotPlatformAsset('mask', row.mask_mode === 'custom' ? selectedMask : null);
      const fontFile = await snapshotPlatformAsset('font', row.title_font === 'custom' ? selectedFont : null);
      await new Promise((resolve, reject) => {
        const args = ['--video', video, '--folder', folder];
        if (logoFile) args.push('--logo', logoFile);
        if (maskFile) args.push('--mask', maskFile);
        if (fontFile) args.push('--font-file', fontFile);
        const backend = backendCommand('platform', args);
        const child = spawn(backend.command, backend.args, { windowsHide: true, env: backend.env });
        let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
        child.on('error', reject); child.on('close', code => code === 0 ? resolve() : reject(new Error(stderr.trim() || '平台素材生成失败')));
        const data = { cover_text: row.cover_text, frame_seconds: row.frame_seconds, mask_mode: row.mask_mode, mask_opacity: row.mask_opacity, logo_position: row.logo_position, logo_size: row.logo_size, title_position: row.title_position, title_color: row.title_color, title_align: row.title_align, title_font: row.title_font, title_size: row.title_size, title_weight: row.title_weight, title_outline: row.title_outline, title_effect: row.title_effect, asset_snapshot: refs };
        child.stdin.on('error', () => {}); child.stdin.end(JSON.stringify({ platform: key, data }));
      });
      platformDrafts.delete(key);
      return { coverUrl: mediaUrl(path.join(folder, '平台素材', platformNames[key], '封面.jpg')) };
    } catch (err) { return { error: err.message }; } finally { if (release) await release().catch(() => {}); platformBusy = false; }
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
app.on('window-all-closed', () => { if (running) stopWorker(); if (process.platform !== 'darwin') app.quit(); });
