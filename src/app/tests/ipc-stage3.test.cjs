const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const { makeMediaFixture, offlineRuntime } = require('./helpers/media-fixture.cjs');

test('真实IPC/媒体链路：新任务不生成平台素材，旧任务缺旧封面可恢复并随成片附带导出', { timeout: 120000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-stage3-ipc-')); t.after(() => removeTimedFixture(root, { recursive: true, force: true }));
  const fixture = await makeMediaFixture(path.join(root, 'media')), dirs = { appData: root, documents: path.join(root, 'docs'), temp: root };
  const handlers = new Map(), selections = [], opened = [];
  const electron = {
    app: { isPackaged: false, getPath: key => dirs[key], setPath: (key, value) => { dirs[key] = value; }, setAppUserModelId() {}, whenReady: () => Promise.resolve(), on() {}, quit() {} },
    Menu: { setApplicationMenu() {} }, BrowserWindow: class { loadFile() {} on() {} removeMenu() {} setMenuBarVisibility() {} }, ipcMain: { handle: (key, fn) => handlers.set(key, fn) }, protocol: { registerSchemesAsPrivileged() {}, handle() {} }, net: {}, shell: { openPath: async value => { opened.push(value); return ''; } },
    dialog: { showOpenDialog: async () => { const value = selections.shift(); return value ? { canceled: false, filePaths: [value] } : { canceled: true, filePaths: [] }; } },
    nativeImage: { createFromPath: value => ({ isEmpty: () => false, getSize: () => ({ width: 64, height: 96 }), toPNG: () => Buffer.alloc(0) }) }
  };
  const original = Module._load;
  Module._load = function(request, ...args) {
    if (request === 'electron') return electron;
    if (request === './core/runtime-locator.cjs') return { createRuntimeLocator: options => offlineRuntime(options, fixture.voice) };
    return original.call(this, request, ...args);
  };
  try { require('../desktop/main.cjs'); } finally { Module._load = original; }
  await new Promise(resolve => setImmediate(resolve));
  const event = { sender: { id: 1, isDestroyed: () => false, send() {} } }, call = (name, ...args) => handlers.get(name)(event, ...args);
  for (const retired of ['library-cover-preview', 'library-use-cover', 'save-platform', 'load-platforms', 'capture-platform-draft', 'activate-platform-assets', 'select-cover-image', 'list-cover-fonts', 'builtin-cover-font', 'library-import-font', 'library-preview-font', 'library-delete-font', 'get-logo', 'select-logo', 'get-mask', 'select-mask', 'export-platform', 'export-all-platforms'])
    assert.equal(handlers.has(retired), false, `${retired} 应已随阶段 B 退役`);
  const job = { script: '阶段三真实导出稿件', voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: false, subtitleMask: false, music: false, volume: .1, musicSpeed: 1, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', videoAspect: '9:16', exportScript: true };
  selections.push(fixture.source); await call('select-video');
  const first = await call('start-job', job);
  assert.ok(first.id, first.error);
  const recordFile = path.join(first.folder, 'meta.json'), beforeRead = await fs.readFile(recordFile), record = JSON.parse(beforeRead);
  assert.equal(record.schemaVersion, 1); assert.ok(record.source.relative.startsWith('原片/'));
  assert.deepEqual(await fs.readFile(path.join(first.folder, record.source.relative)), await fs.readFile(fixture.source));
  assert.equal(await fs.stat(path.join(first.folder, '平台素材')).then(() => true, () => false), false);
  assert.equal(Object.hasOwn(record.settings, 'platforms'), false);
  assert.equal(Object.hasOwn(record.settings, 'coverSource'), false);
  assert.equal(record.settings.exportScript, true);
  const loaded = await call('load-task', first.id);
  assert.ok(loaded.id, loaded.error); assert.equal(loaded.coverImage, undefined); assert.equal(loaded.platforms, undefined);
  assert.deepEqual(await fs.readFile(recordFile), beforeRead);
  // Simulate an old task: legacy cover metadata points at missing/corrupt files.
  const legacy = JSON.parse(beforeRead);
  legacy.settings = { ...legacy.settings, coverTitle: '旧封面', platforms: ['douyin'], coverStyle: { mask_mode: 'white' }, coverSource: { version: 1, kind: 'image', source_id: 'single-source', original_seconds: 0, image_ref: '任务素材/cover-image-missing.png', snapshot: {} } };
  legacy.assets = { ...legacy.assets, logo: '任务素材/logo.png', font: '任务素材/big-font.otf' };
  const legacyBytes = Buffer.from(JSON.stringify(legacy, null, 2), 'utf8');
  await fs.writeFile(recordFile, legacyBytes);
  await fs.mkdir(path.join(first.folder, '平台素材', '抖音'), { recursive: true });
  await fs.writeFile(path.join(first.folder, '平台素材', '抖音', '封面.jpg'), 'legacy-cover-bytes');
  const reopened = await call('load-task', first.id);
  assert.ok(reopened.id, reopened.error); assert.ok(reopened.result?.video);
  assert.equal(reopened.warning.includes('任务素材缺失'), false, '旧封面/旧字体素材缺失不应提示或阻断打开');
  assert.deepEqual(await fs.readFile(recordFile), legacyBytes, '打开旧任务不改写任务目录字节');
  const output = path.join(root, 'export'); await fs.mkdir(output);
  selections.push(output); const directory = await call('select-export-directory'); assert.equal(directory.directory, output); assert.equal((await call('get-export-directory')).directory, '');
  assert.ok((await call('save-export-directory', { directory: output })).ok);
  const bundle = await call('export-deliverables');
  assert.ok(bundle.ok, bundle.error); assert.deepEqual(bundle.files.sort(), ['成片.mp4', '抖音-封面.jpg', '口播稿.txt'].sort());
  assert.deepEqual(bundle.files.sort(), (await fs.readdir(bundle.folder)).sort());
  assert.deepEqual(await fs.readFile(path.join(bundle.folder, '成片.mp4')), await fs.readFile(path.join(first.folder, '成片', 'final.mp4')));
  assert.equal(await fs.readFile(path.join(bundle.folder, '抖音-封面.jpg'), 'utf8'), 'legacy-cover-bytes');
  assert.equal(opened.length, 1);
});
