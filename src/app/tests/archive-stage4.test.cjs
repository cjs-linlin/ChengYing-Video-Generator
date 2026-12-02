const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID, createHash, randomBytes } = require('node:crypto');
const { createWorkspaceSettings } = require('../desktop/core/workspace-settings.cjs');
const { createTaskRepository } = require('../desktop/core/task-repository.cjs');
const { createArchiveService } = require('../desktop/core/archive-service.cjs');
const { createExportService } = require('../desktop/core/export-service.cjs');
const { hashFile } = require('../desktop/core/asset-integrity.cjs');
const { trashTask } = require('../desktop/task-safety.cjs');

const makeId = () => '2026-08-01T12-00-00-000Z-' + randomUUID().slice(0, 8);
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 's4-core-')), root = path.join(base, 'archive'), userDataDir = path.join(base, 'user');
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const createSettings = () => createWorkspaceSettings({ userDataDir, defaultArchiveRoot: root });
  const settings = createSettings(), repository = createTaskRepository({ settings, userDataDir });
  const io = { ...fs }, archive = createArchiveService({ repository, io });
  const source = path.join(base, 'original.mp4'), taskId = makeId(), jobId = randomUUID();
  await fs.writeFile(source, randomBytes(128 * 1024));
  async function run(options = {}, id = taskId, selectedRoot = root) {
    const release = await repository.lockTask(id);
    try {
      await settings.ensureArchiveRoot(selectedRoot);
      return await archive.prepareAndCommit({ root: selectedRoot, id, jobId, script: '独立稿件',
        files: [{ role: 'source', relative: '原片/source.mp4', source }],
        buildRecord: ([{ role, ...snapshot }]) => ({ id, format: 'studio-task', schemaVersion: 1, status: 'completed', settings: {}, source: snapshot, assets: {} }),
      }, options);
    } finally { await release(); }
  }
  return { base, root, userDataDir, settings, createSettings, repository, archive, io, source, taskId, jobId, run };
}

test('设置锁合并字段，兼容旧导出目录，留存历史根，离线与未创建根分别诊断', async t => {
  const f = await fixture(t), b = path.join(f.base, 'B'), c = path.join(f.base, 'C'), exports = path.join(f.base, 'exports');
  await Promise.all([b, c, exports, f.userDataDir].map(dir => fs.mkdir(dir)));
  const config = path.join(f.userDataDir, 'studio-settings.json');
  await fs.writeFile(path.join(f.userDataDir, 'export-directory.json'), JSON.stringify({ path: exports }));
  assert.equal((await f.settings.read()).exportDirectory, exports);
  assert.equal((await f.settings.inspect()).rootStates[0].state, 'uninitialized');
  await Promise.all([f.settings.save({ archiveRoot: b }), f.createSettings().save({ exportDirectory: '' })]);
  assert.deepEqual(await f.createSettings().read(), { schemaVersion: 1, archiveRoot: b, exportDirectory: '', knownArchiveRoots: [f.root, b] });
  const before = await fs.readFile(config);
  await assert.rejects(f.settings.save({ archiveRoot: c, exportDirectory: path.join(c, 'missing') }), { field: 'exportDirectory' });
  assert.deepEqual(await fs.readFile(config), before); assert.deepEqual(await fs.readdir(c), []);
  await f.settings.ensureArchiveRoot(f.root); await fs.rmdir(f.root);
  assert.equal((await f.settings.inspect()).rootStates[0].state, 'unavailable');
  await assert.rejects(f.settings.ensureArchiveRoot(f.root));
  await fs.rmdir(b); assert.match((await f.settings.inspect()).fieldErrors.archiveRoot, /不可用/);
  await assert.rejects(f.settings.ensureArchiveRoot(b));
  for (const bytes of ['{broken', '{"schemaVersion":999}']) {
    await fs.writeFile(config, bytes);
    await assert.rejects(f.settings.save({ exportDirectory: exports }));
    assert.equal(await fs.readFile(config, 'utf8'), bytes);
  }
});

test('复制写入一个真实块后取消，仅清理本次 stage；复制期间保存新默认根只影响下次任务', async t => {
  const f = await fixture(t), b = path.join(f.base, 'next-root'), ctrl = new AbortController();
  await fs.mkdir(b); await fs.writeFile(f.source, randomBytes(2 * 1024 * 1024));
  const events = [], hash = await hashFile(f.source);
  f.io.open = async (file, flags) => {
    const handle = await fs.open(file, flags);
    if (flags !== 'wx') return handle;
    return { close: () => handle.close(), write: async (...args) => {
      const written = await handle.write(...args);
      await f.settings.save({ archiveRoot: b });
      assert.deepEqual((await f.repository.list()).items, []);
      ctrl.abort();
      return written;
    } };
  };
  await assert.rejects(f.run({ signal: ctrl.signal, onProgress: e => events.push(e) }), { name: 'AbortError', committed: false });
  const cleaned = events.find(e => e.phase === 'cleaning');
  assert.ok(cleaned.copiedBytes > 0 && cleaned.copiedBytes < cleaned.totalBytes);
  assert.deepEqual(await fs.readdir(f.root), []); assert.deepEqual(await fs.readdir(b), []);
  assert.equal(await hashFile(f.source), hash);
  // Capture the original root again, then switch the saved default during this successful copy.
  await f.settings.save({ archiveRoot: f.root });
  let switched = false;
  f.io.open = async (file, flags) => {
    const handle = await fs.open(file, flags);
    if (flags !== 'wx') return handle;
    return { close: () => handle.close(), write: async (...args) => {
      if (!switched) { switched = true; await f.settings.save({ archiveRoot: b }); }
      return handle.write(...args);
    } };
  };
  const first = await f.run({}, makeId(), (await f.settings.read()).archiveRoot);
  const next = await f.run({}, makeId(), (await f.settings.read()).archiveRoot);
  assert.equal(first.root, f.root); assert.equal(next.root, b);
});

test('切换归档根后按 ID 读旧新任务，跨根冲突、未来、坏与双记录拒绝写入', async t => {
  const f = await fixture(t), b = path.join(f.base, 'B'); await fs.mkdir(b);
  const aTask = await f.run();
  await assert.rejects(f.settings.save({ archiveRoot: path.join(aTask.folder, '原片') }), { field: 'archiveRoot' });
  await f.settings.save({ archiveRoot: b });
  const bTask = await f.run({}, makeId(), b);
  const repo = createTaskRepository({ settings: f.createSettings(), userDataDir: f.userDataDir });
  assert.equal((await repo.locate(aTask.id)).root, f.root); assert.equal((await repo.locate(bTask.id)).root, b);
  await fs.cp(aTask.folder, path.join(b, aTask.id), { recursive: true });
  const conflict = await repo.locate(aTask.id); assert.equal(conflict.kind, 'conflict');
  assert.equal((await repo.list()).items.filter(i => i.id === aTask.id).length, 1);
  await assert.rejects(repo.updateCurrent(aTask.id, { status: 'failed' })); await assert.rejects(trashTask(repo, aTask.id, () => assert.fail()));
  for (const file of ['meta.json', 'task.json']) {
    const id = makeId(), dir = path.join(b, id); await fs.mkdir(dir);
    const bytes = JSON.stringify({ id, status: 'completed', version: 999, settings: { exportScript: true } });
    await fs.writeFile(path.join(dir, file), bytes); await fs.mkdir(path.join(dir, '成片')); await fs.writeFile(path.join(dir, '成片', 'final.mp4'), 'future-video');
    const e = await repo.locate(id); assert.equal(e.kind, 'future');
    await assert.rejects(repo.updateCurrent(id, { status: 'failed' })); await assert.rejects(trashTask(repo, id, () => assert.fail()));
    const exporter = createExportService({ settings: f.settings, repository: repo, chooseDirectory: async () => ({ directory: f.base }) });
    const exported = await exporter.exportArtifacts({ taskId: id, kind: 'bundle' });
    assert.deepEqual(exported.files, ['成片.mp4']); assert.equal(await fs.readFile(path.join(dir, file), 'utf8'), bytes);
    await fs.writeFile(path.join(dir, file === 'meta.json' ? 'task.json' : 'meta.json'), '{}');
    assert.equal((await repo.locate(id)).kind, 'corrupt');
  }
  const offline = path.join(f.base, 'detached'); await fs.rename(f.root, offline);
  assert.ok((await repo.list()).warnings.some(w => w.root === f.root)); assert.equal((await repo.locate(bTask.id)).root, b);
});

test('复制和校验取消无正式任务，清理失败只接受本进程拥有的 jobId', async t => {
  for (const phase of ['copying', 'verifying']) {
    const f = await fixture(t), controller = new AbortController();
    if (phase === 'verifying') f.io.rm = async () => { throw Object.assign(new Error('隔离清理失败'), { code: 'EACCES' }); };
    const run = f.run({ signal: controller.signal, onProgress: e => { if (e.phase === phase) controller.abort(); } });
    await assert.rejects(run, phase === 'copying' ? { name: 'AbortError' } : { code: 'ARCHIVE_CLEANUP_FAILED', committed: false, jobId: f.jobId });
    assert.equal((await f.repository.list()).items.length, 0);
    if (phase === 'verifying') {
      assert.equal((await fs.readdir(f.root)).length, 1);
      await assert.rejects(f.archive.retryCleanup(f.root), { code: 'UNKNOWN_CLEANUP' });
      f.io.rm = fs.rm; await f.archive.retryCleanup(f.jobId); await assert.rejects(f.archive.retryCleanup(f.jobId));
    }
    assert.deepEqual(await fs.readdir(f.root), []);
    assert.equal((await f.run()).id, f.taskId);
  }
});

test('真实短写按成功字节累计；中途 ENOSPC、源改写、提交拒绝、打标失败均清净可重试', async t => {
  for (const fault of ['short', 'ENOSPC', 'source-change', 'rename', 'marker']) {
    const f = await fixture(t), before = await hashFile(f.source);
    let writes = 0, confirmed = 0;
    f.io.open = async (file, flags) => {
      const handle = await fs.open(file, flags);
      if (flags !== 'wx' || !file.endsWith('source.mp4')) return handle;
      return {
        close: () => handle.close(),
        write: async (buffer, offset, length, position) => {
          if (++writes === 2 && fault === 'ENOSPC') throw Object.assign(new Error('模拟写满'), { code: 'ENOSPC' });
          const result = await handle.write(buffer, offset, Math.min(4096, length), position);
          confirmed += result.bytesWritten;
          if (fault === 'source-change' && writes === 1) await fs.appendFile(f.source, 'changed');
          return result;
        },
      };
    };
    if (fault === 'rename') f.io.rename = async () => { throw Object.assign(new Error('隔离提交拒绝'), { code: 'EACCES' }); };
    if (fault === 'marker') f.io.writeFile = async (file, ...args) => { if (file.endsWith('.studio-owner')) throw new Error('隔离打标失败'); return fs.writeFile(file, ...args); };
    const observed = [];
    const run = f.run({ onProgress: e => observed.push([e.copiedBytes, confirmed]) });
    if (fault === 'short') {
      const result = await run;
      assert.equal(await hashFile(path.join(result.folder, '原片', 'source.mp4')), before); assert.ok(writes > 2);
    } else {
      await assert.rejects(run); assert.deepEqual(await fs.readdir(f.root), []);
      Object.assign(f.io, fs); await f.run();
    }
    assert.ok(observed.every(([reported, actual]) => reported === actual));
    if (fault !== 'source-change') assert.equal(await hashFile(f.source), before);
  }
});

test('归档提交已发送时取消保留任务；改名实际成功却返回异常时核对归属', async t => {
  const f = await fixture(t), controller = new AbortController(), phases = [];
  f.io.rename = async (...args) => { await fs.rename(...args); throw new Error('模拟系统回报丢失'); };
  const result = await f.run({ signal: controller.signal, onProgress: e => { phases.push(e.phase); if (e.phase === 'committing') controller.abort(); } });
  assert.ok(controller.signal.aborted); assert.equal(phases.at(-1), 'committing');
  assert.equal((await f.repository.locate(result.id)).kind, 'current');
});

test('删除仅在系统成功且原目录消失后结算，系统拒绝、假成功和目录替换分别报错', async t => {
  const f = await fixture(t), task = await f.run(), before = await hashFile(f.source);
  const bin = path.join(f.base, 'trash');
  await assert.rejects(trashTask(f.repository, task.id, async () => {}), { code: 'TRASH_UNCONFIRMED' });
  await assert.rejects(trashTask(f.repository, task.id, async () => { throw new Error('拒绝'); }), /未删除/);
  const release = await f.repository.lockTask(task.id);
  await assert.rejects(trashTask(f.repository, task.id, async () => assert.fail()), { code: 'TASK_BUSY' }); await release();
  await assert.rejects(trashTask(f.repository, task.id, async folder => { await fs.rename(folder, bin); await fs.mkdir(folder); }), /替换/);
  await fs.rmdir(task.folder); await fs.rename(bin, task.folder);
  const gone = await trashTask(f.repository, task.id, folder => fs.rename(folder, bin));
  assert.equal(gone.id, task.id); assert.equal((await f.repository.list()).items.length, 0);
  assert.equal(await hashFile(f.source), before); assert.ok(await fs.stat(path.join(bin, 'meta.json')));
});

test('旧任务实际存在的固定产物可导出，旧记录字节保持原样', async t => {
  const f = await fixture(t);
  const id = makeId(), folder = path.join(f.root, id); await fs.mkdir(path.join(folder, '成片'), { recursive: true });
  const record = JSON.stringify({ id, name: '旧任务', status: 'completed', inputVideo: path.join(f.base, 'missing.mp4'), settings: {} });
  await fs.writeFile(path.join(folder, 'task.json'), record); await fs.writeFile(path.join(folder, '成片', 'final.mp4'), 'legacy');
  const legacy = await f.repository.locate(id); assert.equal(legacy.kind, 'legacy');
  const exporter = createExportService({ settings: f.settings, repository: f.repository, chooseDirectory: async () => ({ directory: f.base }) });
  const result = await exporter.exportArtifacts({ taskId: id, kind: 'bundle' });
  assert.equal(await fs.readFile(path.join(result.folder, '成片.mp4'), 'utf8'), 'legacy');
  assert.deepEqual(await fs.readFile(path.join(folder, 'task.json'), 'utf8'), record);
});

test('有界异步复制真实写入文件并核对双端摘要、计数、内存与事件循环', async t => {
  const f = await fixture(t), full = process.env.STUDIO_STAGE4_LARGE === '1';
  const blocks = full ? 1024 : 8, block = randomBytes(1024 * 1024), seed = createHash('sha256');
  const writer = await fs.open(f.source, 'w');
  try {
    for (let i = 0; i < blocks; i++) {
      block.writeUInt32LE(i); seed.update(block); await writer.writeFile(block);
    }
    await writer.sync();
  } finally { await writer.close(); }
  const expected = seed.digest('hex'), total = blocks * block.length, events = [];
  const baseline = process.memoryUsage().rss; let maxRSS = baseline, previous = performance.now(), maxGap = 0, ticks = 0;
  const timer = setInterval(() => {
    const now = performance.now(); maxGap = Math.max(maxGap, now - previous); previous = now;
    ticks++; maxRSS = Math.max(maxRSS, process.memoryUsage().rss);
  }, 10);
  let result;
  try { result = await f.run({ onProgress: e => events.push(e) }); } finally { clearInterval(timer); }
  const actual = await hashFile(path.join(result.folder, result.record.source.relative));
  assert.equal(actual, expected); assert.equal(await hashFile(f.source), expected);
  const distinct = [...new Set(events.filter(e => e.phase === 'copying').map(e => e.copiedBytes))];
  assert.equal(distinct.at(-1), total); assert.ok(distinct.every((v, i) => !i || v > distinct[i - 1]));
  assert.ok(maxRSS - baseline < 160 * 1024 * 1024);
  if (full) { assert.ok(ticks > 20); assert.ok(distinct.length > 4); assert.ok(maxGap < 1000); }
  t.diagnostic(JSON.stringify({ bytes: total, sha256: expected, progressEvents: distinct.length, ticks, maxGapMs: +maxGap.toFixed(1), rssBefore: baseline, peakRss: maxRSS }));
});

test('阶段三真实 golden 隔离副本可定位并导出，所有原始 12 文件保持 SHA-256', { skip: !process.env.STUDIO_STAGE3_GOLDEN }, async t => {
  const f = await fixture(t), manifest = JSON.parse(await fs.readFile(process.env.STUDIO_STAGE3_GOLDEN, 'utf8'));
  const folder = path.join(f.root, manifest.result.id);
  await fs.mkdir(f.root); await fs.cp(manifest.result.folder, folder, { recursive: true });
  const entry = await f.repository.locate(manifest.result.id);
  assert.equal(entry.kind, 'legacy');
  const exporter = createExportService({ settings: f.settings, repository: f.repository, chooseDirectory: async () => ({ directory: f.base }) });
  const result = await exporter.exportArtifacts({ taskId: entry.id, kind: 'bundle' });
  assert.equal(result.files.length, 5);
  assert.equal(await hashFile(path.join(result.folder, '成片.mp4')), await hashFile(path.join(folder, '成片', 'final.mp4')));
  assert.equal(manifest.files.length, 12);
  for (const f of manifest.files) {
    assert.equal(await hashFile(path.join(folder, f.relative)), f.sha256);
    assert.equal(await hashFile(path.join(manifest.result.folder, f.relative)), f.sha256);
  }
});
