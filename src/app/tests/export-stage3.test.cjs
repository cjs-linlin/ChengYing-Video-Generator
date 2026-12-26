const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createExportService } = require('../desktop/core/export-service.cjs');

async function fixture(t, exportScript = true) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-stage3-export-'));
  t.after(() => removeTimedFixture(root, { recursive: true, force: true }));
  const folder = path.join(root, 'tasks', '2026-01-01T00-00-00-000Z-12345678'), userDataDir = path.join(root, 'user');
  const a = path.join(root, 'A'), b = path.join(root, 'B');
  await fs.mkdir(folder, { recursive: true });
  await Promise.all([fs.mkdir(path.join(folder, '成片'), { recursive: true }), fs.mkdir(path.join(folder, '平台素材', '小红书'), { recursive: true }), fs.mkdir(a), fs.mkdir(b)]);
  await fs.writeFile(path.join(folder, 'task.json'), JSON.stringify({ id: path.basename(folder), status: 'completed', settings: { coverTitle: '导出验证', ...(exportScript === undefined ? {} : { exportScript }) } }));
  await fs.writeFile(path.join(folder, '成片', 'final.mp4'), 'real-output-bytes');
  await fs.writeFile(path.join(folder, '平台素材', '小红书', '封面.jpg'), 'cover-bytes');
  await fs.writeFile(path.join(folder, '口播稿.txt'), '任务内已生成稿件');
  const selections = [], opened = [], io = { ...fs }; let locks = 0, chosen = 0, openError = '';
  const service = createExportService({ userDataDir, io, chooseDirectory: async () => { chosen++; return selections.shift() || { cancelled: true }; }, lockTask: async () => { locks++; return async () => { locks--; }; }, openFolder: async x => { opened.push(x); return openError; } });
  return { root, folder, userDataDir, a, b, service, selections, opened, io, get locks() { return locks; }, get chosen() { return chosen; }, set openError(value) { openError = value; } };
}
test('目录选择不写默认，显式保存/清空；本次B不污染默认A，三个入口文件清单及字节一致', async t => {
  const f = await fixture(t);
  f.selections.push({ directory: f.a }); assert.deepEqual(await f.service.selectDirectory(), { directory: f.a });
  assert.deepEqual(await f.service.getDirectory(), { directory: '' });
  assert.deepEqual(await f.service.saveDirectory({ directory: f.a }), { ok: true, directory: f.a });
  const bundle = await f.service.exportArtifacts({ folder: f.folder, kind: 'bundle' });
  assert.equal(bundle.ok, true, bundle.error); assert.equal(bundle.directory, f.a);
  assert.deepEqual(bundle.files.sort(), ['成片.mp4', '小红书-封面.jpg', '口播稿.txt'].sort());
  assert.deepEqual((await fs.readdir(bundle.folder)).sort(), bundle.files);
  assert.equal(await fs.readFile(path.join(bundle.folder, '口播稿.txt'), 'utf8'), '任务内已生成稿件');
  f.selections.push({ directory: f.b });
  const covers = await f.service.exportArtifacts({ folder: f.folder, kind: 'covers', directoryMode: 'choose' });
  assert.equal(covers.directory, f.b); assert.deepEqual(covers.files, ['小红书-封面.jpg']);
  assert.equal((await f.service.getDirectory()).directory, f.a);
  const cover = await f.service.exportArtifacts({ folder: f.folder, kind: 'cover', platform: 'xiaohongshu' });
  assert.equal(cover.ok, true, cover.error); assert.equal(cover.directory, f.a); assert.notEqual(cover.folder, bundle.folder);
  assert.equal(await fs.readFile(path.join(cover.folder, cover.files[0]), 'utf8'), 'cover-bytes');
  assert.equal(f.opened.length, 3); assert.equal(f.locks, 0);
  assert.deepEqual(await f.service.saveDirectory({ directory: '' }), { ok: true, directory: '' });
  assert.deepEqual(await f.service.getDirectory(), { directory: '' });
});
test('三个入口取消不建立交付目录、不打开文件夹、不持久化，失效默认可另选', async t => {
  const f = await fixture(t);
  for (const kind of ['bundle', 'covers', 'cover']) assert.deepEqual(await f.service.exportArtifacts({ folder: f.folder, kind, platform: 'xiaohongshu' }), { cancelled: true });
  assert.equal(f.opened.length, 0); assert.deepEqual(await fs.readdir(f.a), []); assert.equal(f.locks, 0);
  await f.service.saveDirectory({ directory: f.a }); await fs.rmdir(f.a);
  assert.equal((await f.service.getDirectory()).invalid, true);
  f.selections.push({ directory: f.b });
  const result = await f.service.exportArtifacts({ folder: f.folder, kind: 'bundle' });
  assert.equal(result.ok, true, result.error); assert.equal(result.directory, f.b); assert.equal((await f.service.getDirectory()).directory, f.a);
});
test('旧缺省/关闭口播稿不导出，openPath失败仅为openError，现有文件不覆盖', async t => {
  for (const enabled of [false, null]) {
    const f = await fixture(t, enabled); // Remove the field explicitly for legacy records.
    if (enabled === null) await fs.writeFile(path.join(f.folder, 'task.json'), JSON.stringify({ id: path.basename(f.folder), status: 'completed', settings: { coverTitle: '导出验证' } }));
    await f.service.saveDirectory({ directory: f.a }); f.openError = '受控打开失败';
    const first = await f.service.exportArtifacts({ folder: f.folder, kind: 'bundle' });
    assert.equal(first.ok, true); assert.equal(first.openError, '受控打开失败'); assert.ok(!first.files.includes('口播稿.txt'));
    const before = await fs.readFile(path.join(first.folder, '成片.mp4'));
    const second = await f.service.exportArtifacts({ folder: f.folder, kind: 'bundle' });
    assert.notEqual(first.folder, second.folder); assert.deepEqual(await fs.readFile(path.join(first.folder, '成片.mp4')), before);
  }
});
test('内部目录拒绝，复制中途/权限改变失败无假成功、清理本次目录并释放锁', async t => {
  const f = await fixture(t);
  f.selections.push({ directory: f.folder });
  const inside = await f.service.exportArtifacts({ folder: f.folder, kind: 'bundle' });
  assert.match(inside.error, /任务文件夹以外/); assert.equal(inside.retryable, true);
  await f.service.saveDirectory({ directory: f.a });
  let copied = 0;
  f.io.copyFile = async (...args) => { if (++copied === 2) throw Object.assign(new Error('受控ACL变化'), { code: 'EACCES' }); return fs.copyFile(...args); };
  const failed = await f.service.exportArtifacts({ folder: f.folder, kind: 'bundle' });
  assert.equal(failed.ok, undefined); assert.equal(failed.retryable, true); assert.match(failed.error, /受控ACL变化/);
  assert.deepEqual(await fs.readdir(f.a), []); assert.equal(f.opened.length, 0); assert.equal(f.locks, 0);
  assert.equal(await fs.readFile(path.join(f.folder, '成片', 'final.mp4'), 'utf8'), 'real-output-bytes');
  f.io.copyFile = fs.copyFile; f.selections.push({ directory: f.b });
  assert.equal((await f.service.exportArtifacts({ folder: f.folder, kind: 'bundle', directoryMode: 'choose' })).ok, true);
});
