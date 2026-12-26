const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { throwIfAborted, notify } = require('./backend-runner.cjs');
const { ordinaryDirectory } = require('./workspace-settings.cjs');
const { fileParts } = require('./task-repository.cjs');
const { timed } = require('./performance-timing.cjs');

const BLOCK = 512 * 1024;
const sameIdentity = (a, b) => a.dev === b.dev && a.ino === b.ino && a.birthtimeMs === b.birthtimeMs;
const unchanged = (a, b) => sameIdentity(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
const fail = (message, code) => Object.assign(new Error(message), { code });
async function missing(io, file) {
  try { await io.lstat(file); return false; } catch (error) { if (error.code === 'ENOENT') return true; throw error; }
}
function createArchiveService({ repository, io = fs }) {
  const residues = new Map();
  async function verifyRoot(owned) {
    if (!sameIdentity(owned.rootStat, await ordinaryDirectory(io, owned.root))) throw fail('归档根目录已被替换。', 'ARCHIVE_ROOT_CHANGED');
  }
  async function clean(owned) {
    await verifyRoot(owned);
    if (await missing(io, owned.folder)) return;
    const actual = await ordinaryDirectory(io, owned.folder);
    if (!owned.stat || !sameIdentity(owned.stat, actual) || path.dirname(owned.folder) !== owned.root) throw new Error('归档临时目录归属已变化。');
    if (owned.marked) {
      const marker = path.join(owned.folder, '.studio-owner');
      const stat = await io.lstat(marker);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8192 || await io.readFile(marker, 'utf8') !== owned.marker) throw new Error('临时归档所有权标记已变化。');
    }
    // Keep the marker until payload removal succeeds, including retries after partial cleanup.
    for (const name of await io.readdir(owned.folder)) {
      if (owned.marked && name === '.studio-owner') continue;
      await io.rm(path.join(owned.folder, name), { recursive: true, force: true });
    }
    if (owned.marked) { await io.unlink(path.join(owned.folder, '.studio-owner')); owned.marked = false; }
    await io.rmdir(owned.folder);
    await verifyRoot(owned);
    if (!await missing(io, owned.folder)) throw new Error('临时归档仍然存在。');
  }
  async function retryCleanup(jobId) {
    const owned = residues.get(jobId);
    if (!owned || owned.cleaning) throw fail('此作业没有可重试的本机清理记录。', 'UNKNOWN_CLEANUP');
    owned.cleaning = true;
    try { await clean(owned); residues.delete(jobId); return { ok: true, jobId }; }
    finally { owned.cleaning = false; }
  }
  async function prepareAndCommit({ id, jobId, root, files, script, buildRecord }, { signal, onProgress } = {}) {
    let phase = '', copiedBytes = 0, totalBytes = 0, currentFile = '', last = 0;
    function progress(next, force = false) {
      const now = Date.now();
      if (!force && next === phase && now - last < 75) return;
      phase = next; last = now;
      notify(onProgress, { jobId, taskId: id, phase, copiedBytes, totalBytes, currentFile });
    }
    progress('preparing');
    throwIfAborted(signal);
    await repository.assertAvailableId(id);
    root = path.resolve(root);
    const rootStat = await ordinaryDirectory(io, root);
    const target = path.join(root, id);
    const manifest = [], paths = new Set();
    for (const file of files) {
      const parts = fileParts(file.relative);
      if (parts.length !== 2 || !['原片', '任务素材'].includes(parts[0]) || paths.has(parts.join('/').toLowerCase())) throw new Error('归档清单目标重复或无效。');
      paths.add(parts.join('/').toLowerCase());
      if (typeof file.source !== 'string' || !path.isAbsolute(file.source)) throw fail('素材路径无效，请重新选择。', 'ASSET_UNAVAILABLE');
      let stat;
      try { stat = await io.lstat(file.source); } catch (err) { throw fail('素材不可用：' + err.message, 'ASSET_UNAVAILABLE'); }
      if (!stat.isFile() || stat.isSymbolicLink()) throw fail('素材不是普通文件。', 'ASSET_UNAVAILABLE');
      totalBytes += stat.size;
      manifest.push({ ...file, stat, parts });
    }
    const token = randomUUID();
    const folder = path.join(root, '.studio-stage-' + token);
    const marker = JSON.stringify({ root, id, jobId, token, pid: process.pid });
    let owned, record, committed = false;
    const buffer = Buffer.allocUnsafe(BLOCK);
    try {
      await io.mkdir(folder);
      owned = { root, rootStat, folder, stat: null, marker, marked: false };
      owned.stat = await ordinaryDirectory(io, folder);
      await io.writeFile(path.join(folder, '.studio-owner'), marker, { flag: 'wx' });
      owned.marked = true;
      const facts = [];
      await timed('archive.copy',{fileCount:manifest.length,totalBytes},async()=>{
      for (const item of manifest) {
        throwIfAborted(signal);
        currentFile = path.basename(item.source);
        progress('copying', true);
        const dir = path.join(folder, item.parts[0]);
        await io.mkdir(dir, { recursive: true }); await ordinaryDirectory(io, dir);
        const dest = path.join(dir, item.parts[1]), sourceDigest = createHash('sha256');
        const source = await io.open(item.source, 'r');
        try {
          if (!unchanged(item.stat, await source.stat())) throw fail('素材在归档前已变化。', 'ASSET_UNAVAILABLE');
          const out = await io.open(dest, 'wx');
          try {
            let read = 0;
            while (read < item.stat.size) {
              throwIfAborted(signal);
              const { bytesRead } = await source.read(buffer, 0, Math.min(buffer.length, item.stat.size - read), null);
              if (!bytesRead) throw fail('素材复制过程中被截断。', 'ASSET_UNAVAILABLE');
              sourceDigest.update(buffer.subarray(0, bytesRead)); read += bytesRead;
              for (let offset = 0; offset < bytesRead;) {
                throwIfAborted(signal);
                const { bytesWritten } = await out.write(buffer, offset, bytesRead - offset, null);
                if (!bytesWritten) throw new Error('归档写入未取得进展。');
                offset += bytesWritten; copiedBytes += bytesWritten; progress('copying');
              }
            }
          } finally { await out.close(); }
          if (!unchanged(item.stat, await source.stat()) || !unchanged(item.stat, await io.lstat(item.source))) throw fail('素材在复制期间被替换或改写。', 'ASSET_UNAVAILABLE');
        } finally { await source.close(); }
        const digest = sourceDigest.digest('hex');
        if (item.expectedSha256 !== undefined && digest !== item.expectedSha256) throw fail('素材 hash 不一致，文件可能已被改写。', 'ASSET_UNAVAILABLE');
        facts.push({ role: item.role, relative: item.parts.join('/'), name: currentFile, size: item.stat.size, sha256: digest });
      }
      });
      progress('copying', true);
      await timed('archive.verify',{fileCount:facts.length,totalBytes},async()=>{
      for (const fact of facts) {
        currentFile = fact.name; progress('verifying', true); throwIfAborted(signal);
        const hash = createHash('sha256'), source = await io.open(path.join(folder, ...fileParts(fact.relative)), 'r');
        let size = 0;
        try {
          for (;;) {
            throwIfAborted(signal);
            const { bytesRead } = await source.read(buffer, 0, buffer.length, null);
            if (!bytesRead) break;
            size += bytesRead; hash.update(buffer.subarray(0, bytesRead));
          }
        } finally { await source.close(); }
        if (size !== fact.size || hash.digest('hex') !== fact.sha256) throw fail('归档副本大小或 hash 校验失败。', 'ASSET_UNAVAILABLE');
      }
      });
      throwIfAborted(signal);
      await io.writeFile(path.join(folder, '口播稿.txt'), script, { flag: 'wx' });
      record = await buildRecord(facts);
      await repository.writeInitial(folder, record);
      await verifyRoot(owned);
      if (!sameIdentity(owned.stat, await ordinaryDirectory(io, folder)) || await io.readFile(path.join(folder, '.studio-owner'), 'utf8') !== marker) throw fail('临时归档归属已变化。', 'ARCHIVE_ROOT_CHANGED');
      await repository.assertAvailableId(id);
      if (!await missing(io, target)) throw fail('目标任务目录已存在。', 'TASK_EXISTS');
      await io.unlink(path.join(folder, '.studio-owner'));
      owned.marked = false;
      throwIfAborted(signal);
      // Submit rename before notifying listeners: cancellation from this event applies to rendering.
      const rename = io.rename(folder, target);
      progress('committing', true);
      try { await rename; committed = true; }
      catch (error) {
        await verifyRoot(owned);
        if (!await missing(io, folder) || await missing(io, target) || !sameIdentity(owned.stat, await ordinaryDirectory(io, target))) throw error;
        committed = true;
      }
      return { id, root, folder: target, record };
    } catch (error) {
      if (owned && !committed) {
        progress('cleaning', true);
        try { await clean(owned); }
        catch (cleanupError) {
          residues.set(jobId, owned);
          throw Object.assign(fail('归档未提交，清理临时副本失败：' + cleanupError.message, 'ARCHIVE_CLEANUP_FAILED'), { residue: folder, retryable: true, jobId, id, committed: false, cause: error });
        }
      }
      throw Object.assign(error, { jobId, id, committed });
    }
  }
  return { prepareAndCommit:(input,options)=>timed('archive.total',{taskId:input?.id,jobId:input?.jobId,fileCount:input?.files?.length},()=>prepareAndCommit(input,options)), retryCleanup };
}
module.exports = { createArchiveService };
