const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { makeMediaFixture, offlineRuntime } = require('./helpers/media-fixture.cjs');
const { templateDefaults } = require('../desktop/material-library.cjs');
const { createTaskService } = require('../desktop/core/task-service.cjs');
const { normalizeVoiceSettings, normalizeSelection, requireImplemented } = require('../desktop/core/tts-selection.cjs');
const backend = require('../desktop/core/backend-runner.cjs');

test('旧配音保持规范，秘密字段与未知选择明确拒绝', () => {
  assert.deepEqual(normalizeVoiceSettings({}), { voice: 'zh-CN-XiaoxiaoNeural', rate: 1 });
  assert.deepEqual(normalizeVoiceSettings({ provider: 'edge', voice: 'zh-CN-YunxiNeural', rate: 1.2 }), { voice: 'zh-CN-YunxiNeural', rate: 1.2 });
  assert.deepEqual(normalizeSelection(), { provider: 'edge' });
  for (const input of [false, 0, '', { provider: 'unknown' }, { provider: 'edge', apiKey: 'never-echo-this' }, { provider: 'connection', connectionId: '../../secret' }]) {
    assert.throws(() => requireImplemented(input), error => error.code === 'INVALID_TTS' && !error.message.includes('never-echo-this'));
  }
  assert.throws(() => normalizeVoiceSettings({ apiKey: 'never-echo-this' }), { code: 'INVALID_TTS' });
});

test('连接凭据隔离、未接入零执行、旧Edge真实制作与快照兼容', { timeout: 120000 }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-tts-integration-'));
  t.after(() => removeTimedFixture(root, { recursive: true, force: true }));
  const fixture = await makeMediaFixture(path.join(root, 'fixtures'));
  const dirs = { appData: path.join(root, 'data'), documents: path.join(root, 'docs'), temp: path.join(root, 'temp') };
  const handlers = new Map(), selections = [], calls = [], progress = [];
  const mock = { app: { isPackaged: false, getPath: key => dirs[key], setPath: (key, value) => { dirs[key] = value; }, setAppUserModelId() {}, whenReady: () => Promise.resolve(), on() {}, quit() {} }, Menu: { setApplicationMenu() {} }, BrowserWindow: class { loadFile() {} on() {} removeMenu() {} setMenuBarVisibility() {} }, ipcMain: { handle: (name, fn) => handlers.set(name, fn) }, protocol: { registerSchemesAsPrivileged() {}, handle() {} }, nativeImage: {}, net: {}, shell: {}, dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [selections.shift()] }) } };
  const original = Module._load;
  Module._load = function(request, ...args) {
    if (request === 'electron') return mock;
    if (request === './core/runtime-locator.cjs') return { createRuntimeLocator: options => offlineRuntime(options, fixture.voice) };
    if (request === './core/backend-runner.cjs') return { ...backend, runBackend: async (spec, options) => { calls.push(spec); return backend.runBackend(spec, options); } };
    return original.call(this, request, ...args);
  };
  try { require('../desktop/main.cjs'); } finally { Module._load = original; }
  await new Promise(resolve => setImmediate(resolve));
  const call = (name, ...args) => handlers.get(name)({ sender: { id: 1, isDestroyed: () => false, send(_event, value) { progress.push(value); } } }, ...args);
  const canary = 'stage3-canary-credential-not-for-snapshots';
  const saved = await call('tts-save-connection', { name: '预留服务', baseUrl: 'https://api.example.com/v1', keyAction: 'set', apiKey: canary });
  assert.ok(saved.item?.hasKey, saved.error); assert.ok(!JSON.stringify(saved).includes(canary));
  const connection = saved.item, tts = { provider: 'connection', connectionId: connection.id };
  assert.ok(!JSON.stringify(await call('tts-list-connections')).includes(canary));
  const voiceSettings = { ...tts, voice: 'zh-CN-XiaoxiaoNeural', rate: 1.1 };
  const preset = await call('library-save-config', { type: 'voice', name: '第三方预设', settings: voiceSettings }); assert.ok(preset.id, preset.error);
  const settings = templateDefaults(); settings.voice = voiceSettings;
  const bundle = (await call('library-save-template', { name: '第三方整套', settings })).item; assert.ok(bundle.unavailableReason);
  const initial = await call('new-draft', { expectedDraftEpoch: 0 }); assert.equal(initial.draftEpoch, 1);
  assert.equal((await call('preview-voice', voiceSettings.voice, 1.1, tts)).code, 'CONNECTION_UNAVAILABLE');
  assert.equal((await call('library-use-template', { id: bundle.id, expectedRevision: 1, draftEpoch: 1 })).code, 'CONNECTION_UNAVAILABLE');
  assert.equal((await call('library-set-default-template', { id: bundle.id })).code, 'CONNECTION_UNAVAILABLE');
  assert.equal((await call('get-draft-state')).draftEpoch, 1); assert.equal(calls.length, 0);
  selections.push(fixture.source); await call('select-video');
  const s = settings.subtitle, c = settings.cover;
  const job = { script: '配音兼容验证', voice: voiceSettings.voice, rate: 1.1, tts, subtitle: true, subtitleMask: true, subtitleMaskStyle: { mode: s.maskMode, color: s.maskColor, opacity: s.maskOpacity }, subtitleFont: s.font, subtitleSize: s.size, subtitleColor: s.color, subtitlePosition: s.position, music: false, volume: .1, musicSpeed: 1, videoAspect: '9:16', coverTitle: 'Provider check', platforms: ['xiaohongshu','douyin','shipinhao'], coverStyle: { mask_mode: c.maskMode, mask_opacity: c.maskOpacity, logo_position: c.logoPosition, logo_size: c.logoSize, title_position: c.titlePosition, title_color: c.titleColor, title_align: c.titleAlign, title_font: c.titleFont, title_size: c.titleSize, title_weight: c.titleWeight, title_outline: c.titleOutline, title_effect: c.titleEffect } };
  assert.equal((await call('start-job', job)).code, 'CONNECTION_UNAVAILABLE');
  await assert.rejects(fs.stat(path.join(dirs.documents, '短视频工作台', '任务')), { code: 'ENOENT' }); assert.equal(calls.length, 0);
  const blockedRoot = path.join(root, 'blocked-core'); let runnerCalls = 0;
  const service = createTaskService({ taskRoot: blockedRoot, userDataDir: dirs.userData, runtime: fixture.runtime, runner: async () => { runnerCalls++; } });
  await assert.rejects(service.runTask({ settings: { tts } }), { code: 'STAGE_PROJECT_REQUIRED' });
  assert.equal(runnerCalls, 0); await assert.rejects(fs.stat(blockedRoot), { code: 'ENOENT' });
  assert.equal((await call('tts-delete-connection', { id: connection.id, expectedRevision: 1 })).code, 'CONNECTION_IN_USE');
  const libraryFile = path.join(dirs.userData, 'material-library', 'library.json'), beforeKeyChange = await fs.readFile(libraryFile);
  const keyChange = await call('tts-save-connection', { id: connection.id, expectedRevision: 1, name: connection.name, baseUrl: connection.baseUrl, keyAction: 'set', apiKey: canary + '-replaced' }); assert.equal(keyChange.item.revision, 2);
  assert.deepEqual(await fs.readFile(libraryFile), beforeKeyChange);
  assert.ok(!(await fs.readFile(libraryFile, 'utf8')).includes(canary));
  // Legacy job omits tts; the same shared Provider still produces real media.
  delete job.tts;
  const result = await call('start-job', job); assert.ok(result.video, result.error);
  assert.equal(result.coverWarnings.length, 0); assert.equal((await fs.stat(path.join(result.folder, '成片', 'final.mp4'))).size > 0, true);
  for (const platform of ['小红书','抖音','视频号']) assert.ok((await fs.stat(path.join(result.folder, '平台素材', platform, '封面.jpg'))).size > 0);
  const taskFile = path.join(result.folder, 'meta.json'), taskBefore = await fs.readFile(taskFile);
  const record = JSON.parse(taskBefore); assert.equal(record.schemaVersion, 1);
  assert.deepEqual(await fs.readFile(path.join(result.folder, record.source.relative)), await fs.readFile(fixture.source));
  assert.equal(JSON.parse(taskBefore).settings.tts, undefined);
  assert.ok(!taskBefore.toString().includes(canary)); assert.ok(!JSON.stringify(calls.map(spec => ({ args: spec.args, env: spec.env }))).includes(canary)); assert.ok(!JSON.stringify(progress).includes(canary));
  await call('library-delete-config', preset.id); await call('library-delete-template', { id: bundle.id, expectedRevision: 1 });
  assert.equal((await call('tts-delete-connection', { id: connection.id, expectedRevision: 2 })).ok, true);
  assert.ok(!(await fs.readFile(path.join(dirs.userData, 'secrets.json'), 'utf8')).includes(canary));
  assert.deepEqual(await fs.readFile(taskFile), taskBefore);
});
