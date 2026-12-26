const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');
const { makeMediaFixture, offlineRuntime } = require('./helpers/media-fixture.cjs');
const coverSource = (kind = 'original', extra = {}) => ({ version: 1, kind, source_id: 'single-source', original_seconds: .2, final_seconds: .4, image_ref: null, snapshot: {}, ...extra });

test('真实IPC/媒体链路：图片授权、重开/新任务副本、缺原片final、平台只读及三导出', { timeout: 120000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-stage3-ipc-')); t.after(() => removeTimedFixture(root, { recursive: true, force: true }));
  const fixture = await makeMediaFixture(path.join(root, 'media')), dirs = { appData: root, documents: path.join(root, 'docs'), temp: root };
  const png = path.join(root, '上传红图.png'), spec = fixture.runtime.backend('platform');
  execFileSync(spec.command, ['-B', '-c', 'from PIL import Image;import sys;Image.new("RGB",(64,96),(240,20,20)).save(sys.argv[1])', png], { windowsHide: true, env: spec.env });
  const handlers = new Map(), selections = [], opened = [];
  const electron = {
    app: { isPackaged: false, getPath: key => dirs[key], setPath: (key, value) => { dirs[key] = value; }, setAppUserModelId() {}, whenReady: () => Promise.resolve(), on() {}, quit() {} },
    Menu: { setApplicationMenu() {} }, BrowserWindow: class { loadFile() {} on() {} removeMenu() {} setMenuBarVisibility() {} }, ipcMain: { handle: (key, fn) => handlers.set(key, fn) }, protocol: { registerSchemesAsPrivileged() {}, handle() {} }, net: {}, shell: { openPath: async value => { opened.push(value); return ''; } },
    dialog: { showOpenDialog: async () => { const value = selections.shift(); return value ? { canceled: false, filePaths: [value] } : { canceled: true, filePaths: [] }; } },
    // Native decode is covered by the actual Electron UI run; this harness passes a known valid PNG.
    nativeImage: { createFromPath: value => ({ isEmpty: () => false, getSize: () => ({ width: 64, height: 96 }), toPNG: () => readFileSync(value) }) }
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
  const job = { script: '阶段三真实封面稿件', voice: 'zh-CN-XiaoxiaoNeural', rate: 1, subtitle: false, subtitleMask: false, music: false, volume: .1, musicSpeed: 1, subtitleFont: 'Microsoft YaHei', subtitleSize: 14, subtitleColor: 'white', subtitlePosition: 'bottom', videoAspect: '9:16', coverTitle: '封面来源', coverStyle: { mask_opacity: 0 }, platforms: ['xiaohongshu', 'douyin', 'shipinhao'], exportScript: true };
  selections.push(fixture.source); await call('select-video');
  const invalid = await call('start-job', { ...job, coverSource: coverSource('image', { image_token: 'not-authorized' }) });
  assert.match(invalid.error, /授权/); assert.deepEqual((await call('list-tasks')).items, []);
  assert.match((await call('start-job', { ...job, coverSource: coverSource('final') })).error, /生成前/);
  assert.deepEqual(await call('select-cover-image'), { cancelled: true });
  selections.push(png); let descriptor = await call('select-cover-image'); assert.ok(descriptor.token, descriptor.error); assert.match(descriptor.sha256, /^[a-f0-9]{64}$/);
  const crossWindow = await handlers.get('start-job')({ sender: { id: 2, isDestroyed: () => false, send() {} } }, { ...job, coverSource: coverSource('image', { image_token: descriptor.token }) });
  assert.match(crossWindow.error, /授权/);
  const originalOpen = fs.open;
  const failImageFreeze = t.mock.method(fs, 'open', async (file, flags, ...args) => {
    if (flags === 'wx' && String(file).includes('cover-image-')) throw Object.assign(new Error('受控封面复制失败'), { code: 'EACCES' });
    return originalOpen(file, flags, ...args);
  });
  const failedFreeze = await call('start-job', { ...job, coverSource: coverSource('image', { image_token: descriptor.token }) });
  failImageFreeze.mock.restore(); assert.match(failedFreeze.error, /受控封面复制失败/);
  assert.equal(failedFreeze.committed, false);
  assert.deepEqual((await call('list-tasks')).items, [], '归档复制失败不能留下坏任务卡片');
  assert.deepEqual(await fs.readdir(path.join(dirs.documents, '短视频工作台', '任务')), [], '归档失败清理本次临时目录');
  selections.push(png); descriptor = await call('select-cover-image'); assert.ok(descriptor.token, descriptor.error);
  const first = await call('start-job', { ...job, coverSource: coverSource('image', { image_token: descriptor.token }) });
  assert.ok(first.id, first.error); assert.equal(first.coverWarnings.length, 0); assert.equal(first.coverSource.kind, 'image');
  const activatedFirst = await call('load-task', first.id); assert.ok(activatedFirst.coverImage?.token, activatedFirst.error);
  first.coverImage = activatedFirst.coverImage;
  const recordFile = path.join(first.folder, 'meta.json'), beforeRead = await fs.readFile(recordFile), record = JSON.parse(beforeRead);
  assert.equal(record.schemaVersion, 1); assert.ok(record.source.relative.startsWith('原片/'));
  assert.deepEqual(await fs.readFile(path.join(first.folder, record.source.relative)), await fs.readFile(fixture.source));
  const imageFile = path.join(first.folder, ...record.settings.coverSource.image_ref.split('/'));
  const imageBytes = await fs.readFile(imageFile); await fs.rm(png);
  // A failed task-open must preserve the current unsaved image and its authorization.
  const unsavedFile = path.join(root, '未保存图片.png'); await fs.writeFile(unsavedFile, imageBytes);
  selections.push(unsavedFile); const unsaved = await call('select-cover-image'); assert.ok(unsaved.token, unsaved.error);
  const draftBeforeFailedOpen = await call('get-draft-state');
  await fs.writeFile(imageFile, 'tampered image bytes');
  assert.match((await call('load-task', first.id)).error, /图片已变化/);
  assert.deepEqual(await call('get-draft-state'), draftBeforeFailedOpen);
  await fs.rm(imageFile);
  assert.ok((await call('load-task', first.id)).error);
  assert.deepEqual(await call('get-draft-state'), draftBeforeFailedOpen);
  await fs.writeFile(imageFile, imageBytes);
  const preservedDraft = await call('save-platform', 'xiaohongshu', { cover_text: '未保存草稿仍可用', cover_source: coverSource('image', { image_token: unsaved.token }) });
  assert.ok(preservedDraft.row, preservedDraft.error); assert.equal(preservedDraft.row.cover_source.snapshot.sha256, unsaved.sha256);
  const loaded = await call('load-task', first.id); assert.ok(loaded.coverImage.token, loaded.error); assert.deepEqual(await fs.readFile(recordFile), beforeRead);
  assert.match((await call('start-job', { ...job, coverSource: coverSource('image', { image_token: first.coverImage.token }) })).error, /授权/);
  const second = await call('start-job', { ...job, coverSource: { ...loaded.settings.coverSource, image_token: loaded.coverImage.token } });
  assert.ok(second.id, second.error); assert.notEqual(second.coverSource.image_ref, first.coverSource.image_ref);
  const activatedSecond = await call('load-task', second.id); assert.ok(activatedSecond.result, activatedSecond.error);
  const secondImage = path.join(second.folder, ...second.coverSource.image_ref.split('/'));
  await fs.rm(imageFile); assert.deepEqual(await fs.readFile(secondImage), imageBytes);
  await fs.rm(fixture.source);
  const secondRecord = JSON.parse(await fs.readFile(path.join(second.folder, 'meta.json'), 'utf8'));
  await fs.rm(path.join(second.folder, secondRecord.source.relative));
  const rows = await call('load-platforms'); assert.equal(rows.data.xiaohongshu.cover_source.kind, 'image');
  const douyinBefore = await fs.readFile(path.join(second.folder, '平台素材', '抖音', '封面.jpg'));
  const saved = await call('save-platform', 'xiaohongshu', { ...rows.data.xiaohongshu, cover_source: coverSource('final', { snapshot: { file: 'ignored-renderer-path' } }) });
  assert.ok(saved.row, saved.error); assert.equal(saved.row.cover_source.kind, 'final'); assert.equal(saved.row.frame_seconds, .2); assert.equal(saved.row.cover_source.final_seconds, .4); assert.equal(saved.coverImage, null);
  assert.equal(saved.row.cover_source.snapshot.task_id, second.id); assert.equal(saved.row.coverUrl, undefined);
  assert.deepEqual(await fs.readFile(path.join(second.folder, '平台素材', '抖音', '封面.jpg')), douyinBefore);
  const meta = path.join(second.folder, '平台素材', '小红书', '编辑数据.json'), old = JSON.parse(await fs.readFile(meta, 'utf8'));
  await fs.writeFile(meta, JSON.stringify({ ...old, cover_source: { ...old.cover_source, version: 99 } }));
  const futureBytes = await fs.readFile(meta), future = await call('load-platforms');
  assert.equal(future.data.xiaohongshu.readOnly, true); assert.ok(future.data.xiaohongshu.coverUrl); assert.ok(future.data.douyin.coverUrl);
  assert.ok((await call('save-platform', 'xiaohongshu', saved.row)).error); assert.deepEqual(await fs.readFile(meta), futureBytes);
  const output = path.join(root, 'export'); await fs.mkdir(output);
  selections.push(output); const directory = await call('select-export-directory'); assert.equal(directory.directory, output); assert.equal((await call('get-export-directory')).directory, '');
  assert.ok((await call('save-export-directory', { directory: output })).ok);
  const bundle = await call('export-deliverables'); assert.ok(bundle.ok, bundle.error); assert.equal(bundle.files.length, 5); assert.deepEqual(bundle.files.sort(), (await fs.readdir(bundle.folder)).sort());
  assert.deepEqual(await fs.readFile(path.join(bundle.folder, '成片.mp4')), await fs.readFile(path.join(second.folder, '成片', 'final.mp4')));
  const all = await call('export-all-platforms'); assert.ok(all.ok, all.error); assert.equal(all.files.length, 3);
  const one = await call('export-platform', 'douyin', 'cover'); assert.ok(one.ok, one.error); assert.deepEqual(one.files, ['抖音-封面.jpg']);
  assert.deepEqual(await call('export-platform', 'douyin', 'cover', { directoryMode: 'choose' }), { cancelled: true });
  assert.equal(opened.length, 3);
});
