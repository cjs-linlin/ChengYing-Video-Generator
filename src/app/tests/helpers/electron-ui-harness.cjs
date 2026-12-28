'use strict';

// Explicit CLI test helper. It never attaches to an existing Electron window.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { fileURLToPath } = require('node:url');

const appRoot = path.resolve(__dirname, '../..');
const cacheRoot = path.join(appRoot, 'tests', '.cache', 'stage2', 'ui');
const stage7CacheRoot = path.join(appRoot, 'tests', '.cache', 'stage7');
const delay = milliseconds => new Promise(resolve => { const timer = setTimeout(resolve, milliseconds); timer.unref?.(); });
function within(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
}
function isolatedCacheParent(root) {
  // Explicit CLI-only shorter fixture parent avoids Win32 FFmpeg MAX_PATH.
  // The same root/realpath/write guards still confine every app write.
  const shortParent=process.env.STUDIO_UI_SHORT_CACHE_PARENT;
  return [cacheRoot, stage7CacheRoot, ...(shortParent?[path.resolve(shortParent)]:[])].find(parent => root !== parent && within(parent, root));
}
function inRoot(root, target) {
  if (target instanceof URL) target = fileURLToPath(target);
  if (Buffer.isBuffer(target)) target = target.toString();
  if (typeof target !== 'string' || !within(root, target)) throw new Error(`UI fixture path escapes its isolated root: ${String(target)}`);
  // Resolve the nearest existing ancestor too, so a symlink cannot escape.
  let existing = path.resolve(target);
  while (!fs.existsSync(existing)) existing = path.dirname(existing);
  if (!within(fs.realpathSync(root), fs.realpathSync(existing))) throw new Error(`UI fixture symlink escapes its isolated root: ${target}`);
  return path.resolve(target);
}

async function startElectronUiHarness(options = {}) {
  const { createRuntimeLocator } = require('../../desktop/core/runtime-locator.cjs');
  const { makeMediaFixture } = require('./media-fixture.cjs');
  const root = path.resolve(options.root || path.join(cacheRoot, randomUUID()));
  const cacheParent = isolatedCacheParent(root);
  if (!cacheParent) throw new Error('UI data must use a dedicated child of tests/.cache/stage2/ui or tests/.cache/stage7.');
  await fsp.mkdir(cacheParent, { recursive: true });
  inRoot(cacheParent, root);
  await fsp.mkdir(root, { recursive: true });
  const fixtureRoot = path.join(root, 'fixtures');
  const storedFixtures = { source: path.join(fixtureRoot, '示例视频.mp4'), music: path.join(fixtureRoot, '音乐.wav'), voice: path.join(fixtureRoot, 'voice.mp3') };
  const fixtures = Object.values(storedFixtures).every(file => fs.existsSync(file)) ? storedFixtures : await makeMediaFixture(fixtureRoot);
  const runtime = createRuntimeLocator({ appRoot });
  const startupMs = options.startupMs || 30000;
  let sequence = 0, closed = false, exitResult, stdout = '', stderr = '';
  const pending = new Map();
  const env = { ...process.env, STUDIO_UI_HARNESS: JSON.stringify({ root, fixtureAudio: fixtures.voice, width: options.width || 1300, height: options.height || 900, trashMode: ['relocate', 'system'].includes(options.trashMode) ? options.trashMode : 'record' }), PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1', TEMP: path.join(root, 'temp'), TMP: path.join(root, 'temp'), TMPDIR: path.join(root, 'temp') };
  // An inherited ELECTRON_RUN_AS_NODE would bypass the real app and IPC.
  delete env.ELECTRON_RUN_AS_NODE;
  await fsp.mkdir(env.TEMP, { recursive: true });
  const child = spawn(runtime.electron(), [__filename, '--ui-harness-child', `--user-data-dir=${path.join(root, 'chromium')}`], {
    cwd: appRoot, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const exited = new Promise(resolve => child.once('exit', (code, signal) => {
    exitResult = { pid: child.pid, code, signal }; closed = true;
    for (const { reject, timer } of pending.values()) { clearTimeout(timer); reject(new Error(`Test Electron exited (${code}, ${signal}): ${stderr}`)); }
    pending.clear(); resolve(exitResult);
  }));
  child.stdout.on('data', data => { stdout = (stdout + data).slice(-32000); });
  child.stderr.on('data', data => { stderr = (stderr + data).slice(-32000); });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Test Electron did not become ready: ${stderr}`)), startupMs);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', (code, signal) => { clearTimeout(timer); reject(new Error(`Test Electron exited before ready (${code}, ${signal}): ${stderr}`)); });
    child.on('message', message => {
      if (message.type === 'ready') { clearTimeout(timer); resolve(message.value); }
      if (message.type === 'fatal') { clearTimeout(timer); reject(new Error(message.error)); }
      if (message.type !== 'response') return;
      const request = pending.get(message.id);
      if (!request) return;
      pending.delete(message.id); clearTimeout(request.timer);
      if (message.error) request.reject(new Error(message.error)); else request.resolve(message.value);
    });
  });
  function request(op, payload = {}, timeoutMs = 20000) {
    if (closed) return Promise.reject(new Error('Test Electron is closed.'));
    return new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`UI operation timed out: ${op}`)); }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      child.send({ id, op, ...payload }, error => { if (error) { clearTimeout(timer); pending.delete(id); reject(error); } });
    });
  }
  async function close() {
    if (!closed) {
      try { await request('close'); } catch (error) { if (!closed) throw error; }
    }
    const result = await Promise.race([exited, delay(15000).then(() => null)]);
    if (result) return result;
    // Only the PID launched above is addressed. Never kill by application name.
    child.kill();
    const forced = await Promise.race([exited, delay(5000).then(() => null)]);
    if (!forced) throw new Error(`Owned Electron PID ${child.pid} did not exit.`);
    return { ...forced, forced: true };
  }
  try { await ready; }
  catch (error) { if (!closed) child.kill(); await Promise.race([exited, delay(5000)]); throw error; }
  function evaluate(source, ...args) {
    const expression = typeof source === 'function' ? `(${source.toString()})(...${JSON.stringify(args)})` : String(source);
    return request('evaluate', { expression });
  }
  return {
    root, fixtures: { source: fixtures.source, music: fixtures.music, voice: fixtures.voice }, pid: child.pid,
    evaluate,
    async waitFor(predicate, { timeoutMs = 10000, intervalMs = 75, message = 'DOM condition' } = {}) {
      const deadline = Date.now() + timeoutMs; let lastError;
      do {
        try { const value = await evaluate(predicate); if (value) return value; } catch (error) { lastError = error; }
        await delay(intervalMs);
      } while (Date.now() < deadline);
      throw new Error(`Timed out waiting for ${message}${lastError ? ': ' + lastError.message : ''}`);
    },
    click: (selector, index = 0) => request('click', { selector, index }),
    clickByText: (text, { selector = 'button,[role="button"]', exact = true, index = 0 } = {}) => request('clickText', { text, selector, exact, index }),
    setInput: (selector, value, index = 0) => request('setInput', { selector, value, index }),
    screenshot: (name, rect) => request('screenshot', { name, rect }),
    resize: (width, height) => request('resize', { width, height }),
    zoom: factor => request('zoom', { factor }),
    reload: () => request('reload'),
    queueOpenDialog: (...filePaths) => request('queueOpenDialog', { filePaths }),
    queueClipboardVideo: filePath => request('queueClipboardVideo', { filePath }),
    queueSaveDialog: filePath => request('queueSaveDialog', { filePath }),
    archiveControl: control => request('archiveControl', { control }),
    audit: () => request('audit'),
    async assertIsolation() {
      const audit = await request('audit');
      if (audit.outsideWrites.length || audit.windows.some(win => win.visible || !win.audioMuted) || Object.values(audit.paths).some(value => !within(root, value))) throw new Error(`UI isolation failed: ${JSON.stringify(audit)}`);
      return audit;
    },
    logs: () => ({ stdout, stderr }),
    close,
    get exitResult() { return exitResult; },
  };
}

function installWriteGuard(root, audit) {
  const check = target => {
    try { const file = inRoot(root, target); audit.writes.add(file); return file; }
    catch (error) { audit.outsideWrites.push(String(target)); throw error; }
  };
  const methods = { writeFile: [0], appendFile: [0], mkdir: [0], mkdtemp: [0], rm: [0], rmdir: [0], unlink: [0], rename: [0, 1], copyFile: [1], cp: [1], chmod: [0], chown: [0], utimes: [0], truncate: [0], link: [0, 1], symlink: [0, 1] };
  for (const [method, positions] of Object.entries(methods)) {
    for (const [owner, key] of [[fs, method], [fs, method + 'Sync'], [fsp, method]]) {
      if (typeof owner[key] !== 'function') continue;
      const original = owner[key];
      owner[key] = function(...args) { for (const position of positions) check(args[position]); return original.apply(this, args); };
    }
  }
  for (const [owner, key] of [[fs, 'open'], [fs, 'openSync'], [fsp, 'open']]) {
    const original = owner[key];
    owner[key] = function(file, flags, ...args) {
      if (typeof flags === 'number' ? (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND)) : /[wa+]/.test(flags || 'r')) check(file);
      return original.call(this, file, flags, ...args);
    };
  }
  const originalStream = fs.createWriteStream;
  fs.createWriteStream = function(file, ...args) { check(file); return originalStream.call(this, file, ...args); };
  // The app's legacy project-song directory belongs to user data. Expose an
  // empty fixture list instead of reading that directory during app mounting.
  const originalReaddir = fsp.readdir;
  const legacySongs = path.resolve('D:\\vscode\\02项目\\MoneyPrinterTurbo\\resource\\songs').toLowerCase();
  fsp.readdir = function(file, ...args) {
    if (path.resolve(file).toLowerCase() === legacySongs) { audit.skippedLegacyMusicReads++; return Promise.resolve([]); }
    return originalReaddir.call(this, file, ...args);
  };
}

async function runElectronChild() {
  const Module = require('node:module');
  const electron = require('electron');
  const { app, BrowserWindow, session } = electron;
  const config = JSON.parse(process.env.STUDIO_UI_HARNESS || '{}');
  const root = path.resolve(config.root || '');
  if (!isolatedCacheParent(root)) throw new Error('Invalid isolated UI test root.');
  const audit = { writes: new Set(), outsideWrites: [], shell: [], dialogs: [], blockedNetwork: [], skippedLegacyMusicReads: 0, errors: [], consoleMessages: [], backendCalls: [], toolCalls: [], taskIpc: [], windowOptions: [] };
  const dirs = { appData: path.join(root, 'app-data'), documents: path.join(root, 'documents'), temp: path.join(root, 'temp'), userData: path.join(root, 'app-data', 'short-video-desktop'), sessionData: path.join(root, 'chromium'), crashDumps: path.join(root, 'crashes'), logs: path.join(root, 'logs') };
  for (const folder of Object.values(dirs)) fs.mkdirSync(folder, { recursive: true });
  for (const [key, value] of Object.entries(dirs)) app.setPath(key, value);
  app.setAppLogsPath(dirs.logs);
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = dirs.temp;
  installWriteGuard(root, audit);
  // Faults and throttling are confined to this test process and its owned
  // staging files. Progress still comes from production's completed writes.
  let archiveControl = {}, archiveBytes = 0;
  const archiveOpen = fsp.open;
  fsp.open = async function(file, flags, ...args) {
    const handle = await archiveOpen.call(this, file, flags, ...args);
    if (typeof file === 'string' && file.includes(path.sep + '.studio-stage-') && /[wa+]/.test(flags || '')) {
      const write = handle.write.bind(handle);
      handle.write = async (...writeArgs) => {
        if (archiveControl.delayMs) await new Promise(resolve => setTimeout(resolve, archiveControl.delayMs));
        if (Number.isFinite(archiveControl.failAfterBytes) && archiveBytes >= archiveControl.failAfterBytes) {
          throw Object.assign(new Error('测试磁盘空间不足'), { code: 'ENOSPC' });
        }
        const result = await write(...writeArgs); archiveBytes += result.bytesWritten;
        return result;
      };
    }
    return handle;
  };
  const archiveRemove = fsp.rm;
  fsp.rm = async function(file, ...args) {
    if (archiveControl.failCleanupOnce && typeof file === 'string' && file.includes(path.sep + '.studio-stage-')) {
      archiveControl.failCleanupOnce = false;
      throw Object.assign(new Error('测试归档清理暂时被占用'), { code: 'EBUSY' });
    }
    return archiveRemove.call(this, file, ...args);
  };
  const opens = [], saves = [], windows = [];
  let clipboardVideo = null;
  // Clipboard tests never read or modify the user's OS clipboard.
  const clipboard = {
    availableFormats: () => clipboardVideo ? ['FileNameW'] : [],
    readBuffer: format => format === 'FileNameW' && clipboardVideo ? Buffer.from(clipboardVideo + '\0', 'utf16le') : Buffer.alloc(0),
    readText: () => '',
  };
  class HiddenBrowserWindow extends BrowserWindow {
    // Electron's native registry omits JS subclasses. Preserve the production
    // BrowserWindow static contract using only windows created by this harness.
    static getAllWindows() { return windows.filter(win => !win.isDestroyed()); }
    constructor(options) {
      super({ ...options, width: config.width, height: config.height, show: false, skipTaskbar: true, webPreferences: { ...options.webPreferences, backgroundThrottling: false } });
      audit.windowOptions.push({ icon: options.icon, autoHideMenuBar: options.autoHideMenuBar });
      this.webContents.setAudioMuted(true);
      this.show = this.showInactive = this.focus = () => { throw new Error('A UI test cannot show or focus a desktop window.'); };
      windows.push(this);
      this.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      this.webContents.on('console-message', (_event, ...args) => {
        const detail = typeof args[0] === 'object' ? args[0] : { level: args[0], message: args[1] };
        audit.consoleMessages.push({level:detail.level,message:detail.message});
        if (detail.level === 'error' || detail.level === 3) audit.errors.push(detail.message);
      });
      this.webContents.on('render-process-gone', (_event, detail) => audit.errors.push(`Renderer gone: ${detail.reason}`));
    }
  }
  const dialog = {
    showOpenDialog: async (...args) => { audit.dialogs.push({ type: 'open', title: args.at(-1)?.title || '' }); const filePaths = opens.shift(); return { canceled: !filePaths, filePaths: filePaths || [] }; },
    showSaveDialog: async (...args) => { audit.dialogs.push({ type: 'save', title: args.at(-1)?.title || '' }); const filePath = saves.shift(); return { canceled: !filePath, filePath }; },
    showMessageBox: async () => ({ response: 0 }),
    showErrorBox: (title, content) => audit.errors.push(`${title}: ${content}`),
  };
  const shell = new Proxy({}, { get: (_target, method) => async (...args) => {
    audit.shell.push({ method, args });
    if (method === 'trashItem' && config.trashMode === 'relocate') {
      // A real filesystem side effect, confined to this test root; never invoke
      // the user's OS recycle bin or remove an external source file.
      const source = inRoot(root, args[0]);
      const recycle = inRoot(root, path.join(root, 'test-recycle-bin'));
      await fsp.mkdir(recycle, { recursive: true });
      await fsp.rename(source, path.join(recycle, path.basename(source) + '-' + randomUUID()));
    }
    if (method === 'trashItem' && config.trashMode === 'system') {
      // Explicit opt-in: only a fixture underneath this process's isolated
      // root can reach the real Windows recycle API. Never open Explorer.
      await electron.shell.trashItem(inRoot(root, args[0]));
    }
    return method === 'openPath' ? '' : true;
  } });
  const locatorPath = path.join(appRoot, 'desktop', 'core', 'runtime-locator.cjs');
  const realLocator = require(locatorPath);
  const locator = { createRuntimeLocator(options) {
    const real = realLocator.createRuntimeLocator(options);
    return { ...real, tool(name) { audit.toolCalls.push(name); return real.tool(name); }, backend(kind, args = []) {
      const spec = real.backend(kind, args);
      audit.backendCalls.push({ kind, args });
      const env = { ...spec.env, PYTHONDONTWRITEBYTECODE: '1', TEMP: dirs.temp, TMP: dirs.temp, TMPDIR: dirs.temp };
      if (kind === 'voice') return { ...spec, args: [path.join(appRoot, 'tests', 'fixtures', 'voice_backend.py'), '--fixture', config.fixtureAudio, '--root', root, ...args], env };
      if (kind === 'media') return { ...spec, args: [path.join(appRoot, 'tests', 'fixtures', 'offline_backend.py'), config.fixtureAudio, ...args], env };
      // New stage production rendering stays real FFmpeg; its speech provider is
      // explicitly replaced so ordinary UI suites never make network requests.
      if (kind === 'narration') return { ...spec, args: [path.join(appRoot, 'tests', 'fixtures', 'stage_narration_backend.py'), '--fixture', config.fixtureAudio, '--root', root, ...args], env };
      return { ...spec, env };
    } };
  } };
  // Register before production main's readiness callback, so even the first
  // renderer request cannot reach a remote service or request a permission UI.
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
      const blocked = /^(https?|wss?):/i.test(details.url);
      if (blocked) audit.blockedNetwork.push(details.url);
      callback({ cancel: blocked });
    });
  });
  const taskChannels = new Set(['inspect-task', 'load-task', 'load-platforms', 'prepare-frontend-preview', 'read-frontend-pcm', 'release-frontend-preview', 'warm-frontend-music', 'sync-stage-draft', 'prepare-stage-narration', 'prepare-audio-preview', 'prepare-publish-preview', 'prepare-stage-label']);
  const observedIpc = new Proxy(electron.ipcMain, { get(target, key) {
    if (key !== 'handle') return Reflect.get(target, key);
    return (channel, handler) => target.handle(channel, !taskChannels.has(channel) ? handler : async (...args) => {
      const started = performance.now(), result = await handler(...args);
      const json = JSON.stringify(result);
      const hasBinary = value => !!value && (ArrayBuffer.isView(value) || value instanceof ArrayBuffer || (typeof value === 'object' && Object.values(value).some(hasBinary)));
      const request=args[1]||{};
      const facts=channel==='prepare-frontend-preview'?{status:result?.status,mode:result?.mode,window:result?.window,timeline:result?.timeline,music:result?.music&&{status:result.music.status,key:result.music.key,sampleCount:result.music.sampleCount},stages:result?.stages?.map(row=>({id:row.id,key:row.key,sampleCount:row.sampleCount})),totalSamples:result?.timeline?.totalSamples}:channel==='read-frontend-pcm'?{sampleCount:request.sampleCount,pcmAssetKey:request.pcmAssetKey}:channel==='prepare-publish-preview'?{request:{...request,tts:{provider:request.tts?.provider||'edge'}},sampleCount:result?.sampleCount}:channel==='prepare-stage-label'?{request:{text:request.text,width:request.width,height:request.height,sourceWidth:request.sourceWidth,sourceHeight:request.sourceHeight,draftEpoch:request.draftEpoch},result:result&&{key:result.key,url:result.url,width:result.width,height:result.height,cacheHit:result.cacheHit,error:result.error}}:undefined;
      audit.taskIpc.push({ channel, started, milliseconds: performance.now() - started, bytes: Buffer.byteLength(json || ''), hasBinary: hasBinary(result), hasDataUrl: /data:[^;]+;base64,/.test(json || ''), facts });
      return result;
    });
  } });
  const originalLoad = Module._load;
  const probeProtocol=process.env.STUDIO_UI_MEDIA_GRAPH_CORS==='1'?new Proxy(electron.protocol,{get(target,key){
    if(key==='registerSchemesAsPrivileged')return schemes=>target.registerSchemesAsPrivileged(schemes.map(row=>row.scheme==='studio-media'?{...row,privileges:{...row.privileges,corsEnabled:true}}:row));
    if(key==='handle')return (scheme,handler)=>target.handle(scheme,scheme!=='studio-media'?handler:async request=>{const response=await handler(request),headers=new Headers(response.headers);headers.set('Access-Control-Allow-Origin','*');return new Response(response.body,{status:response.status,statusText:response.statusText,headers});});
    return Reflect.get(target,key);
  }}):electron.protocol;
  Module._load = function(request, parent, ...args) {
    if (request === 'electron') return new Proxy(electron, { get: (target, key) => key === 'BrowserWindow' ? HiddenBrowserWindow : key === 'dialog' ? dialog : key === 'shell' ? shell : key === 'clipboard' ? clipboard : key === 'ipcMain' ? observedIpc : key==='protocol'?probeProtocol:target[key] });
    if (request === './core/runtime-locator.cjs' && parent?.filename === path.join(appRoot, 'desktop', 'main.cjs')) return locator;
    return originalLoad.call(this, request, parent, ...args);
  };
  try { require(path.join(appRoot, 'desktop', 'main.cjs')); } finally { Module._load = originalLoad; }
  await app.whenReady();
  const deadline = Date.now() + 20000;
  while (!windows.length && Date.now() < deadline) await delay(25);
  const win = windows[0];
  if (!win) throw new Error('Production main did not create a test window.');
  const contents = win.webContents;
  if (contents.isLoadingMainFrame()) await new Promise((resolve, reject) => { contents.once('did-finish-load', resolve); contents.once('did-fail-load', (_event, code, reason) => reject(new Error(`Load failed ${code}: ${reason}`))); });
  const evaluate = expression => contents.executeJavaScript(expression, true);
  async function dispatch(message) {
    const visible = `element => { const style = getComputedStyle(element); return element.getClientRects().length && style.visibility !== 'hidden' && style.display !== 'none'; }`;
    switch (message.op) {
      case 'evaluate': return evaluate(message.expression);
      case 'click':
      case 'clickText': return evaluate(`(() => { const visible=${visible}; const nodes=[...document.querySelectorAll(${JSON.stringify(message.selector)})].filter(visible); const found=${message.op === 'clickText' ? `nodes.filter(node => { const text=(node.innerText || node.textContent || '').replace(/\\s+/g,' ').trim(); return ${message.exact ? 'text ===' : 'text.includes('} ${JSON.stringify(message.text)}${message.exact ? '' : ')'}; })` : 'nodes'}[${Number(message.index)}]; if(!found) throw Error('Visible test control not found'); if(found.disabled || found.getAttribute('aria-disabled')==='true') throw Error('Test control is disabled'); found.scrollIntoView({block:'nearest'}); found.click(); return true; })()`);
      case 'setInput': return evaluate(`(() => { const nodes=[...document.querySelectorAll(${JSON.stringify(message.selector)})].filter(${visible}); const input=nodes[${Number(message.index)}]; if(!input) throw Error('Visible test input not found'); const prototype=input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype,'value').set.call(input,${JSON.stringify(message.value)}); input.dispatchEvent(new Event('input',{bubbles:true})); input.dispatchEvent(new Event('change',{bubbles:true})); return input.value; })()`);
      case 'screenshot': {
        if (!/^[a-zA-Z0-9_-]+\.png$/.test(message.name)) throw new Error('Use a plain PNG screenshot filename.');
        await evaluate('document.fonts.ready.then(async () => { await Promise.allSettled(document.getAnimations().filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation => animation.finished)); await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); })');
        const file = inRoot(root, path.join(root, 'screenshots', message.name));
        await fsp.mkdir(path.dirname(file), { recursive: true });
        const image = await contents.capturePage(message.rect);
        if (image.isEmpty()) throw new Error('Hidden test window produced an empty screenshot.');
        const png = image.toPNG(); await fsp.writeFile(file, png);
        return { file, bytes: png.length, ...image.getSize() };
      }
      case 'resize': win.setContentSize(message.width, message.height); return true;
      case 'zoom':
        if (![1, 1.25, 1.5].includes(message.factor)) throw new Error('Unsupported test zoom');
        contents.setZoomFactor(message.factor); return true;
      case 'reload': return new Promise(resolve => { contents.once('did-finish-load', () => resolve(true)); contents.reload(); });
      case 'queueOpenDialog': opens.push(message.filePaths.map(file => inRoot(root, file))); return true;
      case 'queueClipboardVideo': clipboardVideo = message.filePath ? inRoot(root, message.filePath) : null; return true;
      case 'queueSaveDialog': saves.push(inRoot(root, message.filePath)); return true;
      case 'archiveControl': {
        const next = message.control || {};
        if (Object.keys(next).some(key => !['delayMs', 'failAfterBytes', 'failCleanupOnce'].includes(key)) ||
            next.delayMs !== undefined && (!Number.isInteger(next.delayMs) || next.delayMs < 0 || next.delayMs > 100) ||
            next.failAfterBytes !== undefined && (!Number.isSafeInteger(next.failAfterBytes) || next.failAfterBytes < 0)) throw new Error('Invalid archive test control.');
        archiveControl = { ...next }; archiveBytes = 0; return true;
      }
      case 'audit': return {
        root, pid: process.pid, paths: Object.fromEntries(Object.keys(dirs).map(key => [key, app.getPath(key)])),
        menuRemoved: electron.Menu.getApplicationMenu() === null,
        windows: windows.filter(item => !item.isDestroyed()).map(item => ({ visible: item.isVisible(), audioMuted: item.webContents.isAudioMuted(), menuVisible: item.isMenuBarVisible(), nativeHandle: item.getNativeWindowHandle().toString('hex'), rendererPid: item.webContents.getOSProcessId(), title: item.getTitle(), size: item.getContentSize(), bounds:item.getBounds(), contentBounds:item.getContentBounds(), zoom:item.webContents.getZoomFactor() })),
        ...audit, writes: [...audit.writes],
      };
      case 'close': setTimeout(() => app.quit(), 25); return { pid: process.pid, quitting: true };
      default: throw new Error(`Unknown UI driver operation: ${message.op}`);
    }
  }
  process.on('message', async message => {
    try { const value = await dispatch(message); process.send?.({ type: 'response', id: message.id, value }); }
    catch (error) { process.send?.({ type: 'response', id: message.id, error: error.stack || error.message }); }
  });
  process.on('disconnect', () => app.quit());
  process.send?.({ type: 'ready', value: { root, pid: process.pid } });
}

if (process.argv.includes('--ui-harness-child')) {
  runElectronChild().catch(error => {
    process.send?.({ type: 'fatal', error: error.stack || error.message });
    require('electron').app.exit(1);
  });
}
module.exports = { startElectronUiHarness, appRoot, cacheRoot };
