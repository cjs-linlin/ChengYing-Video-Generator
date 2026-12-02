'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
test('关闭窗口等待设置落盘与归档回收，释放持久锁后才退出', { timeout: 15000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-quit-stage4-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const handlers = new Map(), events = new Map(), dirs = { appData: root, documents: path.join(root, 'docs'), temp: root };
  let quitCount = 0, releaseTrash, releaseSave, notifyTrash, notifySave;
  const trashGate = new Promise(r => { releaseTrash = r; }), saveGate = new Promise(r => { releaseSave = r; });
  const trashStarted = new Promise(r => { notifyTrash = r; }), saveStarted = new Promise(r => { notifySave = r; });
  const id = '2026-12-01T01-00-00-000Z-12345678', taskRoot = path.join(dirs.documents, '短视频工作台', '任务'), folder = path.join(taskRoot, id);
  const archive = path.join(root, 'new-archive');
  await fs.mkdir(folder, { recursive: true }); await fs.mkdir(archive);
  await fs.writeFile(path.join(folder, 'task.json'), JSON.stringify({ id, status: 'completed', name: '退出回收夹具', created: new Date().toISOString(), settings: {} }));
  const app = { isPackaged: false, getPath: key => dirs[key], setPath: (key, val) => { dirs[key] = val; },
    setAppUserModelId() {}, whenReady: () => Promise.resolve(), on: (name, fn) => events.set(name, fn), quit: () => { quitCount++; } };
  const mock = { app, Menu: { setApplicationMenu() {} }, BrowserWindow: class { loadFile() {} on() {} removeMenu() {} setMenuBarVisibility() {} }, ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    protocol: { registerSchemesAsPrivileged() {}, handle() {} }, net: {}, nativeImage: {},
    shell: { trashItem: async source => { notifyTrash(); await trashGate; await fs.rename(source, path.join(root, 'recycled')); } },
    dialog: {} };
  const originalLoad = Module._load, originalOpen = fs.open;
  Module._load = function(request, ...args) { return request === 'electron' ? mock : originalLoad.call(this, request, ...args); };
  try { require('../desktop/main.cjs'); } finally { Module._load = originalLoad; }
  await new Promise(resolve => setImmediate(resolve));
  fs.open = async function(file, ...args) {
    const handle = await originalOpen.call(this, file, ...args);
    if (String(file).includes('studio-settings.json.') && String(file).endsWith('.tmp')) {
      const write = handle.writeFile.bind(handle);
      handle.writeFile = async (...values) => { notifySave(); await saveGate; return write(...values); };
    }
    return handle;
  };
  t.after(() => { fs.open = originalOpen; releaseSave(); releaseTrash(); });
  const event = { sender: { id: 1, isDestroyed: () => false, send() {} } };
  const deleting = handlers.get('delete-task')(event, id);
  await trashStarted;
  const saving = handlers.get('save-workspace-settings')(event, { archiveRoot: archive, exportDirectory: '' });
  await saveStarted;
  let prevented = false;
  events.get('before-quit')({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true); assert.equal(quitCount, 0);
  assert.equal((await handlers.get('save-workspace-settings')(event, { archiveRoot: archive, exportDirectory: '' })).code, 'APP_QUITTING');
  releaseSave(); assert.equal((await saving).ok, true); await new Promise(r => setImmediate(r));
  assert.equal(quitCount, 0, '系统回收尚未完成时不能退出');
  releaseTrash(); assert.equal((await deleting).ok, true);
  await new Promise(r => setImmediate(r));
  assert.equal(quitCount, 1);
  const stored = JSON.parse(await fs.readFile(path.join(dirs.userData, 'studio-settings.json'), 'utf8'));
  assert.equal(stored.archiveRoot, archive);
  await assert.rejects(fs.stat(folder), { code: 'ENOENT' }); assert.ok(await fs.stat(path.join(root, 'recycled')));
  assert.deepEqual(await fs.readdir(path.join(dirs.userData, 'task-locks')), []);
  await assert.rejects(fs.stat(path.join(dirs.userData, 'studio-settings.json.lock')), { code: 'ENOENT' });
});
