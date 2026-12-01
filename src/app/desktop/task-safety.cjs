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
  const recordPath = path.join(target,'task.json');
  const recordStat = await fs.lstat(recordPath);
  if (!recordStat.isFile() || recordStat.isSymbolicLink() || recordStat.size > 2*1024*1024) throw new Error('任务记录异常，无法安全删除。');
  const data = JSON.parse(await fs.readFile(recordPath,'utf8'));
  if (data.id !== id) throw new Error('任务记录与目录不匹配。');
  if (data.status === 'running') throw new Error('任务正在运行或上次运行状态未确认，请先取消或等待任务结束。');
  await walk(target);
  return {target,data};
}
async function trashTask(root,id,trash) {
  let checked;
  try { checked = await validateTaskDirectory(root,id); }
  catch (error) { if (error.code === 'ENOENT') throw new Error('任务不存在或已被删除。'); throw error; }
  try { await trash(checked.target); }
  catch (error) { throw new Error(`无法移入系统回收站，任务未删除：${error.message}`); }
  return {ok:true};
}
module.exports={validId,validateTaskDirectory,trashTask};
