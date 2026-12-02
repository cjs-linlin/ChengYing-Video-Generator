const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { validId } = require('../task-safety.cjs');
const samePath = (a, b) => path.relative(a, b) === '';
const failure = (message, code, field) => Object.assign(new Error(message), { code, field });

async function ordinaryDirectory(io, directory) {
  const stat = await io.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath(await io.realpath(directory), directory))
    throw failure('目录包含链接、重解析点或异常文件。', 'UNSAFE_DIRECTORY');
  return stat;
}
function createWorkspaceSettings({ userDataDir, defaultArchiveRoot, io = fs }) {
  if (![userDataDir, defaultArchiveRoot].every(x => typeof x === 'string' && path.isAbsolute(x))) throw new Error('需要绝对目录。');
  defaultArchiveRoot = path.resolve(defaultArchiveRoot);
  const file = path.join(userDataDir, 'studio-settings.json');
  const unique = roots => roots.reduce((list, root) => list.some(item => samePath(item, root)) ? list : [...list, path.resolve(root)], []);
  async function load() {
    let raw;
    try { raw = await io.readFile(file, 'utf8'); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      let legacy;
      try { legacy = JSON.parse(await io.readFile(path.join(userDataDir, 'export-directory.json'), 'utf8')).path; }
      catch (err) { if (err.code !== 'ENOENT') throw failure('旧导出设置无法读取。', 'INVALID_SETTINGS'); }
      return { schemaVersion: 1, archiveRoot: defaultArchiveRoot, exportDirectory: typeof legacy === 'string' && path.isAbsolute(legacy) ? legacy : '', knownArchiveRoots: [defaultArchiveRoot], defaultUsed: false };
    }
    let data;
    try { data = JSON.parse(raw); } catch { throw failure('工作区设置损坏。', 'INVALID_SETTINGS'); }
    if (data?.schemaVersion > 1) throw failure('工作区设置来自较新版本。', 'FUTURE_SETTINGS');
    if (data?.schemaVersion !== 1 || !Array.isArray(data.knownArchiveRoots) || ![data.archiveRoot, ...data.knownArchiveRoots].every(x => typeof x === 'string' && path.isAbsolute(x)) || typeof data.exportDirectory !== 'string' || data.exportDirectory && !path.isAbsolute(data.exportDirectory))
      throw failure('工作区设置无效。', 'INVALID_SETTINGS');
    return { ...data, knownArchiveRoots: unique([defaultArchiveRoot, ...data.knownArchiveRoots, data.archiveRoot]) };
  }
  const publicSettings = ({ schemaVersion, archiveRoot, exportDirectory, knownArchiveRoots }) => ({ schemaVersion, archiveRoot, exportDirectory, knownArchiveRoots });
  async function locked(fn) {
    await io.mkdir(userDataDir, { recursive: true });
    const lock = file + '.lock';
    for (let attempt = 0; ; attempt++) {
      try { await io.mkdir(lock); break; }
      catch (error) {
        if (error.code !== 'EEXIST' || attempt >= 100) throw failure('工作区设置被占用或无法写入，请重试。', 'SETTINGS_BUSY');
        await new Promise(resolve => setTimeout(resolve, 20));
      }
    }
    try { return await fn(); } finally { await io.rmdir(lock); }
  }
  async function persist(data) {
    const temp = file + '.' + randomUUID() + '.tmp';
    const handle = await io.open(temp, 'wx');
    try {
      try { await handle.writeFile(JSON.stringify(data, null, 2)); } finally { await handle.close(); }
      await io.rename(temp, file);
    } finally { await io.rm(temp, { force: true }); }
  }
  async function validateDirectory(directory, field) {
    try {
      if (!['archiveRoot', 'exportDirectory'].includes(field)) throw new Error('目录字段无效。');
      if (!directory && directory === '' && field === 'exportDirectory') return '';
      if (typeof directory !== 'string' || !path.isAbsolute(directory) || directory.includes('\0')) throw new Error('请选择有效的绝对目录。');
      directory = path.resolve(directory);
      await ordinaryDirectory(io, directory);
      for (let cur = directory; path.dirname(cur) !== cur; cur = path.dirname(cur)) {
        if (!validId(path.basename(cur))) continue;
        for (const name of ['meta.json', 'task.json']) {
          try { await io.lstat(path.join(cur, name)); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
          throw new Error('请选择任务文件夹以外的目录。');
        }
      }
      const probe = path.join(directory, '.studio-write-' + randomUUID());
      const handle = await io.open(probe, 'wx');
      try { await handle.writeFile('1'); } finally { try { await handle.close(); } finally { await io.unlink(probe); } }
      return directory;
    } catch (error) { throw failure('目录不可用：' + error.message, error.code || 'INVALID_DIRECTORY', field); }
  }
  async function rootState(root, data) {
    try { await ordinaryDirectory(io, root); return { root, state: 'available' }; }
    catch (err) {
      if (err.code === 'ENOENT' && samePath(root, defaultArchiveRoot) && !data.defaultUsed) return { root, state: 'uninitialized' };
      return { root, state: 'unavailable', message: '归档目录不可用：' + err.message };
    }
  }
  async function inspect() {
    const data = await load(), fieldErrors = {};
    const rootStates = await Promise.all(data.knownArchiveRoots.map(root => rootState(root, data)));
    const current = rootStates.find(s => samePath(s.root, data.archiveRoot));
    if (current.state === 'unavailable') fieldErrors.archiveRoot = current.message;
    for (const field of ['archiveRoot', 'exportDirectory']) {
      if (field === 'archiveRoot' && current.state !== 'available') continue;
      try { await validateDirectory(data[field], field); } catch (err) { fieldErrors[field] = err.message; }
    }
    return { ...publicSettings(data), fieldErrors, rootStates };
  }
  async function save(patch) {
    if (!patch || Array.isArray(patch) || Object.keys(patch).some(key => !['archiveRoot', 'exportDirectory'].includes(key))) throw failure('设置字段无效。', 'INVALID_SETTINGS');
    return locked(async () => {
      const data = await load();
      for (const field of Object.keys(patch)) {
        if (field === 'archiveRoot' && typeof patch[field] === 'string' && path.isAbsolute(patch[field]) && samePath(patch[field], defaultArchiveRoot) && (await rootState(defaultArchiveRoot, data)).state === 'uninitialized') data[field] = defaultArchiveRoot;
        else data[field] = await validateDirectory(patch[field], field);
      }
      data.knownArchiveRoots = unique([...data.knownArchiveRoots, data.archiveRoot]);
      if ((await rootState(defaultArchiveRoot, data)).state === 'available') data.defaultUsed = true;
      await persist(data);
      return publicSettings(data);
    });
  }
  async function ensureArchiveRoot(root) {
    return locked(async () => {
      const data = await load();
      if (!data.knownArchiveRoots.some(r => samePath(r, root))) throw failure('归档目录未登记。', 'INVALID_DIRECTORY', 'archiveRoot');
      if ((await rootState(root, data)).state === 'uninitialized') {
        // Check the nearest existing ancestor before creating the built-in empty library.
        let ancestor = path.dirname(root);
        for (;;) {
          try { await ordinaryDirectory(io, ancestor); break; }
          catch (err) { if (err.code !== 'ENOENT' || ancestor === path.dirname(ancestor)) throw err; ancestor = path.dirname(ancestor); }
        }
        await io.mkdir(root, { recursive: true });
      }
      await validateDirectory(root, 'archiveRoot');
      if (samePath(root, defaultArchiveRoot) && !data.defaultUsed) { data.defaultUsed = true; await persist(data); }
      return root;
    });
  }
  return { read: async () => publicSettings(await load()), save, inspect, validateDirectory, ensureArchiveRoot, rootStates: async () => { const data = await load(); return Promise.all(data.knownArchiveRoots.map(root => rootState(root, data))); } };
}
module.exports = { createWorkspaceSettings, ordinaryDirectory, samePath };
