const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { createTaskService } = require('../desktop/core/task-service.cjs');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const { hashFile } = require('../desktop/core/asset-integrity.cjs');

test('外部音乐显式同路径重选冻结新字节，未重选和取消仍拒绝变化', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-music-reselect-'));
  t.after(() => removeTimedFixture(root, { recursive: true, force: true }));
  const dirs = { appData: path.join(root, 'data'), documents: path.join(root, 'docs'), temp: root };
  const handlers = new Map(), selections = []; let captured;
  const mock = {
    app: { isPackaged: false, getPath: key => dirs[key], setPath: (key, value) => { dirs[key] = value; }, setAppUserModelId() {}, whenReady: () => Promise.resolve(), on() {}, quit() {} },
    Menu: { setApplicationMenu() {} }, BrowserWindow: class { loadFile() {} on() {} removeMenu() {} setMenuBarVisibility() {} }, ipcMain: { handle: (key, fn) => handlers.set(key, fn) },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} }, net: {}, shell: {}, nativeImage: {},
    dialog: { showOpenDialog: async () => { const file = selections.shift(); return { canceled: !file, filePaths: file ? [file] : [] }; } },
  };
  const original = Module._load;
  Module._load = function(request, ...args) {
    if (request === 'electron') return mock;
    if (request === './core/task-service.cjs') return { createTaskService: () => ({ runTask: async request => { captured = request; throw new Error('capture before media'); } }) };
    return original.call(this, request, ...args);
  };
  try { require('../desktop/main.cjs'); } finally { Module._load = original; }
  await new Promise(resolve => setImmediate(resolve));
  const call = (key, ...args) => handlers.get(key)({ sender: { send() {} } }, ...args);
  const music = path.join(root, 'music.wav'), video = path.join(root, 'source.mp4');
  await fs.writeFile(music, 'first selected bytes'); await fs.writeFile(video, 'fixture video');
  selections.push(music); await call('select-music'); const oldHash = await hashFile(music);
  selections.push(video); await call('select-video');
  const job = { script: 'test', voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: false, subtitleMask: false, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', music: true, volume: .1, musicSpeed: 1, videoAspect: '9:16', coverTitle: '', platforms: [] };
  let runners = 0;
  const service = createTaskService({ taskRoot: path.join(root, 'verification'), userDataDir: dirs.userData, runtime: createRuntimeLocator({ appRoot: path.resolve(__dirname, '..') }), runner: async () => { runners++; throw new Error('reached media runner'); } });

  await fs.writeFile(music, 'new bytes before deliberate reselection'); const newHash = await hashFile(music);
  await call('start-job', job); assert.equal(captured.expectedAssetHashes.music, oldHash);
  await assert.rejects(service.runTask(captured), /hash|不一致/); assert.equal(runners, 0);
  selections.push(music); assert.ok((await call('select-music')).url);
  await call('start-job', job); assert.equal(captured.expectedAssetHashes.music, newHash);
  await assert.rejects(service.runTask(captured), /reached media runner/); assert.equal(runners, 1);

  await fs.writeFile(music, 'changed after successful explicit selection');
  selections.push(null); assert.equal(await call('select-music'), null);
  await call('start-job', job); assert.equal(captured.expectedAssetHashes.music, newHash);
  await assert.rejects(service.runTask(captured), /hash|不一致/); assert.equal(runners, 1);
});
