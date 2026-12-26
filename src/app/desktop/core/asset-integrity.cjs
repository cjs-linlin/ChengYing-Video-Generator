const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { timed } = require('./performance-timing.cjs');

const HASH = /^[a-f0-9]{64}$/;
const unavailable = message => Object.assign(new Error(message), { code: 'ASSET_UNAVAILABLE' });
async function hashFile(file) {
  const details={};
  return timed('io.hash',details,()=>hashFileChecked(file,details));
}
async function hashFileChecked(file,details) {
  try {
    if (typeof file !== 'string' || !path.isAbsolute(file) || file.includes('\0')) throw new Error('路径无效');
    const stat = await fs.lstat(file);
    details.bytes=stat.size;
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('文件无效或包含链接');
    const hash = createHash('sha256'), handle = await fs.open(file, 'r'), buffer = Buffer.allocUnsafe(512 * 1024);
    try {
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
        if (!bytesRead) break;
        hash.update(buffer.subarray(0, bytesRead));
      }
      return hash.digest('hex');
    } finally { await handle.close(); }
  } catch (error) { throw unavailable(`素材文件${error.code === 'ENOENT' ? '缺失' : '不可用'}，请重新导入：${error.message}`); }
}
async function copyVerified(source, target, expectedHash) {
  let owned = false;
  try {
    if (typeof target !== 'string' || !path.isAbsolute(target) || target.includes('\0')) throw unavailable('素材目标路径无效。');
    if (expectedHash !== undefined && !HASH.test(expectedHash)) throw unavailable('素材 hash 无效，请重新导入。');
    const baseline = expectedHash === undefined ? await hashFile(source) : expectedHash;
    if (expectedHash !== undefined && await hashFile(source) !== expectedHash) throw unavailable('素材 hash 不一致，文件可能已被改写，请重新导入。');
    await fs.copyFile(source, target, constants.COPYFILE_EXCL);
    owned = true;
    const actual = await hashFile(target);
    if (actual !== baseline) throw unavailable('素材副本 hash 不一致，请重新导入后重试。');
    return actual;
  } catch (error) {
    // Only a copy completed by this invocation is ours to remove. In particular,
    // EEXIST must never remove a previously frozen target (or the source itself).
    if (owned) await fs.rm(target, { force: true }).catch(() => {});
    if (error.code === 'ASSET_UNAVAILABLE') throw error;
    throw unavailable(`素材复制失败：${error.message}`);
  }
}
module.exports = { hashFile, copyVerified };
