const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');

test('视频选择返回真实大小；移除后取消选择不会恢复旧视频，可重新选择新文件', async t => {
  const tempRoot = os.tmpdir();
  const root = await fs.mkdtemp(path.join(tempRoot, 'studio-video-selection-test-'));
  t.after(async () => {
    const relative = path.relative(tempRoot, root);
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('studio-video-selection-test-'));
    await fs.rm(root, { recursive: true, force: true });
  });
  const first = path.join(root, '原视频.mp4'), second = path.join(root, '新视频.mov');
  const firstBytes = Buffer.alloc(127, 1), secondBytes = Buffer.alloc(4097, 2);
  await Promise.all([fs.writeFile(first, firstBytes), fs.writeFile(second, secondBytes)]);

  const dirs = { appData: root, documents: path.join(root, 'documents'), temp: root };
  const handlers = new Map(), selections = [];
  const app = {
    isPackaged: false,
    getPath: key => dirs[key],
    setPath: (key, value) => { dirs[key] = value; },
    setAppUserModelId() {}, whenReady: () => Promise.resolve(),
    on() {},
    quit() {}
  };
  const electron = {
    app,
    Menu: { setApplicationMenu() {} }, BrowserWindow: class { loadFile() {} on() {} removeMenu() {} setMenuBarVisibility() {} },
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} },
    net: {}, shell: {}, nativeImage: {},
    dialog: {
      async showOpenDialog() {
        assert.ok(selections.length, '测试必须显式指定本次文件选择结果');
        return selections.shift();
      }
    }
  };
  const childProcess = require('node:child_process');
  let mediaProcesses = 0;
  const forbidProcess = () => { mediaProcesses++; throw new Error('视频选择测试不应启动媒体处理'); };
  const modulePath = require.resolve('../desktop/main.cjs');
  const previousMain = require.cache[modulePath];
  delete require.cache[modulePath];
  const originalLoad = Module._load;
  Module._load = function (request, ...args) {
    if (request === 'electron') return electron;
    if (request === 'node:child_process') return { ...childProcess, spawn: forbidProcess, execFile: forbidProcess };
    return originalLoad.call(this, request, ...args);
  };
  try { require(modulePath); }
  finally { Module._load = originalLoad; }
  t.after(() => {
    delete require.cache[modulePath];
    if (previousMain) require.cache[modulePath] = previousMain;
  });
  await new Promise(resolve => setImmediate(resolve));
  const call = (name, ...args) => {
    assert.ok(handlers.has(name), `IPC 未注册：${name}`);
    return handlers.get(name)({ sender: { send() {} } }, ...args);
  };

  selections.push({ canceled: false, filePaths: [first] });
  const selected = await call('select-video');
  assert.equal(selected.name, path.basename(first));
  assert.equal(selected.size, (await fs.stat(first)).size);
  assert.match(selected.url, /^studio-media:\/\/local\/[0-9a-f-]+$/i);
  // An invalid request stops before rendering but confirms a source is selected.
  assert.match((await call('library-cover-preview')).error, /预览平台无效/);

  assert.deepEqual(await call('clear-video'), { ok: true });
  assert.match((await call('library-cover-preview')).error, /请先选择可用的原视频/);
  assert.match((await call('start-job', { script: '测试稿件' })).error, /请选择视频/);
  selections.push({ canceled: true, filePaths: [] });
  assert.equal(await call('select-video'), null);
  assert.match((await call('library-cover-preview')).error, /请先选择可用的原视频/);

  selections.push({ canceled: false, filePaths: [second] });
  const reselected = await call('select-video');
  assert.equal(reselected.name, path.basename(second));
  assert.equal(reselected.size, (await fs.stat(second)).size);
  assert.notEqual(reselected.size, selected.size);
  assert.match(reselected.url, /^studio-media:\/\/local\/[0-9a-f-]+$/i);
  assert.notEqual(reselected.url, selected.url);
  assert.match((await call('library-cover-preview')).error, /预览平台无效/);
  assert.deepEqual(await call('clear-video'), { ok: true });
  assert.match((await call('library-cover-preview')).error, /请先选择可用的原视频/);
  assert.equal(mediaProcesses, 0);
  assert.equal(selections.length, 0);
  assert.deepEqual(await fs.readFile(first), firstBytes);
  assert.deepEqual(await fs.readFile(second), secondBytes);
});
