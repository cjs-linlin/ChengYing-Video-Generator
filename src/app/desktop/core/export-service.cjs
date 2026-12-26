const fs = require('node:fs/promises');
const path = require('node:path');
const { createWorkspaceSettings } = require('./workspace-settings.cjs');
const { createTaskRepository } = require('./task-repository.cjs');
const { constants } = require('node:fs');
const { exportName, createUniqueExportDirectory } = require('../export-name.cjs');
const names = { xiaohongshu: '小红书', douyin: '抖音', shipinhao: '视频号' };
const { withTiming } = require('./performance-timing.cjs');

function createExportService({ userDataDir, settings, repository, chooseDirectory, lockTask, openFolder = async () => '', io = fs }) {
  settings ??= createWorkspaceSettings({ userDataDir, defaultArchiveRoot: path.join(userDataDir, 'tasks'), io });
  const validateDirectory = directory => settings.validateDirectory(directory, 'exportDirectory');
  const readDirectory = async () => (await settings.read()).exportDirectory;
  async function getDirectory() {
    const directory = await readDirectory();
    if (!directory) return { directory: '' };
    try { await validateDirectory(directory); return { directory }; }
    catch (error) { return { directory, invalid: true, error: `默认导出目录不可用：${error.message}` }; }
  }
  async function selectDirectory() {
    const selected = await chooseDirectory(await readDirectory());
    if (selected.cancelled) return { cancelled: true };
    return { directory: await validateDirectory(selected.directory) };
  }
  async function saveDirectory(request) {
    if (!request || typeof request.directory !== 'string') throw new Error('导出目录设置无效。');
    const { exportDirectory: directory } = await settings.save({ exportDirectory: request.directory });
    return { ok: true, directory };
  }
  async function exportArtifacts({ taskId, folder, kind, platform, directoryMode = 'default' }) {
    let release, target, directory;
    try {
      if (!['bundle', 'covers', 'cover'].includes(kind) || !['default', 'choose'].includes(directoryMode) || kind === 'cover' && !Object.hasOwn(names, platform)) throw new Error('导出选项无效。');
      const id = taskId || (folder && path.basename(folder));
      // Legacy in-process callers supplied the folder selected by the main process.
      const repo = repository || createTaskRepository({ userDataDir, io, settings: { read: async () => ({ knownArchiveRoots: [path.dirname(folder)] }) } });
      release = await (lockTask || repo.lockTask)(id);
      const entry = await repo.locate(id);
      repo.assertCapability(entry, 'export');
      folder = entry.folder;
      const root = await io.realpath(folder), record = entry.data;
      const files = [], platforms = [];
      const add = async (source, name, required) => {
        try { source = await repo.safeFile(entry, path.relative(folder, source)); }
        catch (error) { if (error.code === 'ENOENT' && !required) return false; throw error; }
        files.push({ source, name }); return true;
      };
      if (kind === 'bundle') await add(path.join(folder, '成片', 'final.mp4'), '成片.mp4', true);
      for (const [key, name] of Object.entries(names)) {
        if (kind === 'cover' && key !== platform) continue;
        if (await add(path.join(folder, '平台素材', name, '封面.jpg'), `${name}-封面.jpg`, false)) platforms.push(name);
      }
      if (kind !== 'bundle' && !platforms.length) throw new Error('请先生成并保存所选平台的封面。');
      if (kind === 'bundle' && record.settings?.exportScript === true) await add(path.join(folder, '口播稿.txt'), '口播稿.txt', true);
      if (directoryMode === 'default') {
        const current = await getDirectory();
        if (current.directory && !current.invalid) directory = current.directory;
      }
      if (!directory) {
        const chosen = await selectDirectory();
        if (chosen.cancelled) return chosen;
        directory = chosen.directory;
      }
      const realDirectory = await io.realpath(directory), relative = path.relative(root, realDirectory);
      if (!relative || relative === '.' || relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) throw new Error('请选择任务文件夹以外的导出目录，避免导出文件随任务删除。');
      target = await createUniqueExportDirectory(io, path, directory, exportName(record));
      // Recheck after creation so directory replacement/link changes cannot redirect into the task.
      const realTarget = await io.realpath(target), targetRelative = path.relative(root, realTarget);
      if (!targetRelative || targetRelative !== '..' && !targetRelative.startsWith('..' + path.sep) && !path.isAbsolute(targetRelative)) throw new Error('导出位置已变化，请重新选择。');
      for (const file of files) await io.copyFile(file.source, path.join(target, file.name), constants.COPYFILE_EXCL);
      let openError = '';
      try { openError = await openFolder(target) || ''; } catch (error) { openError = error.message || '无法打开文件夹'; }
      return { ok: true, kind, folder: target, directory, platforms, files: files.map(x => x.name), openError };
    } catch (error) {
      let residue;
      if (target) try { await io.rm(target, { recursive: true, force: true }); } catch { residue = target; }
      return { error: `导出未完成：${error.message}${residue ? `；未完成的文件位于：${residue}` : ''}`, code: error.code || 'EXPORT_FAILED', retryable: true, ...(residue ? { folder: residue } : {}), ...(directory ? { directory } : {}) };
    } finally { if (release) await release().catch(() => {}); }
  }
  return { getDirectory, selectDirectory, saveDirectory, exportArtifacts:request=>withTiming(userDataDir,'export.copy',{taskId:request?.taskId,kind:request?.kind},()=>exportArtifacts(request)) };
}
module.exports = { createExportService };
