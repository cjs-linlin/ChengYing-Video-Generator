'use strict';

// Independent review regression: execute the production IPC handler with only
// its I/O boundaries replaced. No Electron window, secret store or media runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const { normalizeSelection, requireImplemented } = require('../desktop/core/tts-selection.cjs');

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function productionHandler(context) {
  const source = fs.readFileSync(path.join(__dirname, '../desktop/main.cjs'), 'utf8');
  const marker = "ipcMain.handle('start-job', ";
  const start = source.indexOf(marker);
  assert.ok(start >= 0, 'production start-job registration exists');
  const next = source.indexOf("  ipcMain.handle('get-active-job'", start);
  assert.ok(next > start, 'next IPC registration bounds the production handler');
  const registration = source.slice(start + marker.length, next).trim();
  assert.ok(registration.endsWith('});'));
  const handler = registration.slice(0, -2);
  vm.runInNewContext(`
    let draftMutationBusy=false,running=false,platformBusy=false,quitting=false;
    let activeJobController,activeJobState,activeJob,draftDirty=true;
    let selectedMusic=null,selectedLogo=null,selectedMask=null,selectedFont=null;
    let selectedSubtitleMask=null,appliedTemplateRef=null;
    globalThis.handler=${handler};
    globalThis.readState=()=>({running,jobId:activeJobState?.jobId});
  `, context);
  return context.handler;
}

test('SiliconFlow连接异步校验完成后重查门禁，并发启动只制作一次且保留首任务', {timeout:10000}, async () => {
  const connections = [], work = deferred(), started = deferred();
  let runs = 0, retiredPreviews=0;
  const context = {
    AbortController, randomUUID, normalizeSelection, requireImplemented,
    ttsConnections: { resolve: () => { const pending = deferred(); connections.push(pending); return pending.promise; } },
    stageSession: { sync() {}, resolveSources: () => ({}), cancelAll() {}, resolveNarrations: async () => ({}) },
    previewService: {retire:async()=>{retiredPreviews++;}},
    frontendPreviewService: {retire:async()=>{}},
    clearVoicePreviews:async()=>{},
    normalizeProject: value => value,
    workspaceSettings: { read: async () => ({ archiveRoot: 'fake-owned-root' }) },
    resolveCoverAuthorization: async () => ({}),
    taskService: { runTask: async () => {
      runs++; started.resolve(); await work.promise;
      return { id: 'first-task', videoPath: 'fake.mp4', folder: 'fake', report: {} };
    } },
    sendTo() {}, mediaUrl: value => value, cleanupOwners: new Map(), selectedAssetHashes: {}, availableVoices: [],
  };
  const handler = productionHandler(context);
  const job = {
    project: { stages: [{ text: '受控测试。' }] }, voice: 'alex', rate: 1,
    tts: { provider: 'connection', connectionId: randomUUID(), connectionRevision: 1 },
  };
  const event = { sender: { id: 1 } };
  const first = handler(event, job), second = handler(event, job);
  let firstResult;
  try {
    assert.ok(connections.length >= 1, 'first request waits for connection resolution');
    connections[0].resolve({ revision: 1 });
    await Promise.race([started.promise,first.then(result=>{throw new Error('首次制作未启动：'+JSON.stringify(result));})]);
    const firstJobId = context.readState().jobId;
    assert.equal(runs, 1);
    assert.equal(retiredPreviews,1,'正式制作先退出旧预览，重复启动不再次退出');
    assert.equal(context.readState().running, true);
    // A future implementation may reserve the gate before awaiting the store.
    // Both early refusal and a post-await recheck must preserve this invariant.
    connections[1]?.resolve({ revision: 1 });
    const duplicate = await second;
    assert.equal(duplicate.code, 'DRAFT_BUSY');
    assert.equal(runs, 1, 'second request never enters a render or paid synthesis');
    assert.equal(context.readState().jobId, firstJobId, 'second request preserves first job progress and cancellation identity');
    assert.equal(context.readState().running, true, 'first job remains active');
  } finally {
    for (const pending of connections) pending.resolve({ revision: 1 });
    work.resolve();
    [firstResult] = await Promise.all([first, second]);
  }
  assert.equal(firstResult.id, 'first-task');
  assert.equal(firstResult.committed, true);
  assert.equal(context.readState().running, false);
});
