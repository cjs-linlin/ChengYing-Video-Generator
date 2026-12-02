const fs = require('node:fs/promises');
const path = require('node:path');
const validId = id => typeof id === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}$/.test(id);
async function validateTaskDirectory(root, id) {
  if (!validId(id)) throw new Error('任务编号无效。');
  const absoluteRoot = path.resolve(root), target = path.resolve(absoluteRoot, id);
  if (path.dirname(target) !== absoluteRoot || target === absoluteRoot) throw new Error('任务路径越界。');
  const rootStat = await fs.lstat(absoluteRoot);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('任务根目录不是安全的普通目录。');
  const rootReal = await fs.realpath(absoluteRoot);
  if (path.resolve(rootReal).toLowerCase() !== absoluteRoot.toLowerCase()) throw new Error('任务根目录包含链接或重解析点，拒绝删除。');
  const stat = await fs.lstat(target);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('任务目录不是安全的普通目录。');
  const real = await fs.realpath(target);
  if (path.resolve(real).toLowerCase() !== target.toLowerCase() || path.dirname(path.resolve(real)).toLowerCase() !== absoluteRoot.toLowerCase()) throw new Error('任务目录包含链接或路径越界。');
  const walk = async dir => {
    for (const entry of await fs.readdir(dir, {withFileTypes:true})) {
      const file = path.join(dir,entry.name), s = await fs.lstat(file);
      if (s.isSymbolicLink()) throw new Error('任务目录含有链接或重解析点，无法安全删除。');
      if (s.isDirectory()) { const realChild = await fs.realpath(file); if (path.resolve(realChild).toLowerCase() !== path.resolve(file).toLowerCase()) throw new Error('任务目录含有重解析点，无法安全删除。'); await walk(file); }
      else if (!s.isFile()) throw new Error('任务目录含有异常文件，无法安全删除。');
    }
  };
  await walk(target);
  return { target, stat, rootStat };
}
const trashError = (message, code) => Object.assign(new Error(message), { code, retryable: true });
const identical = (a, b) => a.dev === b.dev && a.ino === b.ino && a.birthtimeMs === b.birthtimeMs;
async function trashTask(repository, id, trash) {
  if (typeof repository === 'string') {
    const root = repository;
    repository = require('./core/task-repository.cjs').createTaskRepository({
      settings: { read: async () => ({ knownArchiveRoots: [root] }) }, userDataDir: path.dirname(root),
    });
  }
  const initial = await repository.locate(id);
  repository.assertCapability(initial, 'delete');
  const initialStat = await fs.lstat(initial.folder);
  const release = await repository.lockTask(id);
  try {
    const entry = await repository.locate(id);
    repository.assertCapability(entry, 'delete');
    if (entry.folder !== initial.folder) throw trashError('任务位置已变化，请刷新。', 'TASK_CHANGED');
    if (entry.data.status === 'running') throw trashError('任务正在运行或上次运行状态未确认。', 'TASK_BUSY');
    const checked = await validateTaskDirectory(entry.root, id);
    const verified = await repository.locate(id);
    repository.assertCapability(verified, 'delete');
    if (verified.folder !== entry.folder || verified.kind !== entry.kind || verified.data.status === 'running') throw trashError('任务位置、版本或状态已变化，请刷新。', 'TASK_CHANGED');
    if (!identical(initialStat, checked.stat) || !identical(checked.stat, await fs.lstat(entry.folder))) throw trashError('任务已被替换，请刷新。', 'TASK_CHANGED');
    let systemError;
    try { await trash(entry.folder); } catch (error) { systemError = error; }
    let exists = true, stat;
    try {
      const parent = await fs.lstat(entry.root);
      if (!identical(checked.rootStat, parent) || path.relative(entry.root, await fs.realpath(entry.root)) !== '') throw new Error('原归档根目录已变化。');
      await fs.readdir(entry.root);
      try { stat = await fs.lstat(entry.folder); } catch (error) { if (error.code !== 'ENOENT') throw error; exists = false; }
    } catch (error) { throw trashError('回收结果待核实：' + error.message, 'TRASH_UNCONFIRMED'); }
    if (systemError) throw trashError((exists && identical(checked.stat, stat) ? '无法移入系统回收站，任务未删除：' : '回收结果待核实：') + systemError.message, 'TRASH_UNCONFIRMED');
    if (exists) throw trashError(identical(checked.stat, stat) ? '原任务目录仍然存在，请重试回收。' : '任务位置被替换，回收结果待核实。', 'TRASH_UNCONFIRMED');
    repository.forget(id);
    return { ok: true, id };
  } finally { await release(); }
}
module.exports = { validId, validateTaskDirectory, trashTask };
