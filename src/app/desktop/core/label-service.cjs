'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { ASPECTS, RESOLUTIONS, outputSpec } = require('./output-spec.cjs');
const { ordinaryDirectory } = require('./workspace-settings.cjs');

const LABEL_STYLE_VERSION = 'stage-label-v1';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IHDR_CHUNK = Buffer.from([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const ALLOWED_SIZES = new Set(ASPECTS.flatMap(aspect => RESOLUTIONS.map(resolution => {
  const { width, height } = outputSpec({ videoAspect: aspect, outputResolution: resolution });
  return `${width}x${height}`;
})));
const fail = (message, code = 'INVALID_STAGE_LABEL') => Object.assign(new Error(message), { code });
const dimension = value => value === null || value === undefined ? 'null' : String(Math.floor(Number(value) * 1000 + .5));

function labelKey({ text, width, height, sourceWidth = null, sourceHeight = null }) {
  const normalized = typeof text === 'string' ? text.trim() : '';
  const sourceW = sourceWidth === undefined ? null : sourceWidth;
  const sourceH = sourceHeight === undefined ? null : sourceHeight;
  const prefix = Buffer.from(`${LABEL_STYLE_VERSION}\n${width}\n${height}\n${dimension(sourceW)}\n${dimension(sourceH)}\n${Buffer.byteLength(normalized, 'utf8')}\n`, 'utf8');
  return createHash('sha256').update(Buffer.concat([prefix, Buffer.from(normalized, 'utf8')])).digest('hex');
}

function normalizeLabelRequest(request, getEpoch) {
  if (!request || typeof request !== 'object') throw fail('阶段标签请求无效。');
  const { text, width, height } = request;
  if (typeof text !== 'string' || text.length > 30 || !text.trim()) throw fail('阶段标签内容无效。');
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || !ALLOWED_SIZES.has(`${width}x${height}`)) throw fail('阶段标签输出尺寸无效。');
  const hasWidth = request.sourceWidth !== undefined && request.sourceWidth !== null;
  const hasHeight = request.sourceHeight !== undefined && request.sourceHeight !== null;
  if (hasWidth !== hasHeight) throw fail('阶段标签原片显示尺寸无效。');
  let sourceWidth = null, sourceHeight = null;
  if (hasWidth) {
    if (typeof request.sourceWidth === 'boolean' || typeof request.sourceHeight === 'boolean'
      || typeof request.sourceWidth !== 'number' || typeof request.sourceHeight !== 'number'
      || !Number.isFinite(request.sourceWidth) || !Number.isFinite(request.sourceHeight)
      || request.sourceWidth <= 0 || request.sourceHeight <= 0) throw fail('阶段标签原片显示尺寸无效。');
    sourceWidth = request.sourceWidth; sourceHeight = request.sourceHeight;
  }
  if (getEpoch && (!Number.isSafeInteger(request.draftEpoch) || request.draftEpoch !== getEpoch())) throw fail('当前稿件已切换，请重试。', 'STALE_DRAFT');
  return { text, normalized: text.trim(), width, height, sourceWidth, sourceHeight };
}

async function validPng(file, width, height) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 24) return false;
    const handle = await fs.open(file, 'r');
    try {
      const header = Buffer.alloc(24);
      const { bytesRead } = await handle.read(header, 0, 24, 0);
      return bytesRead === 24 && header.subarray(0, 8).equals(PNG_SIGNATURE)
        && header.subarray(8, 16).equals(IHDR_CHUNK)
        && header.readUInt32BE(16) === width && header.readUInt32BE(20) === height;
    } finally { await handle.close(); }
  } catch { return false; }
}

function createLabelService({ userDataDir, runtime, runner, mediaUrl, revokeUrl, getEpoch = () => 0, isBusy = () => false }) {
  const root = path.resolve(userDataDir, 'label-cache');
  const pending = new Map(), urls = new Map(), owners = new Map(), keyOwners = new Map();
  let closed = false;
  async function ensureRoot() { await fs.mkdir(root, { recursive: true }); await ordinaryDirectory(fs, root); }
  function urlFor(key) {
    if (!urls.has(key)) urls.set(key, mediaUrl ? mediaUrl(path.join(root, `${key}.png`)) : '');
    return urls.get(key) || '';
  }
  function revokeIfUnused(key) {
    if (keyOwners.get(key)?.size) return;
    const url = urls.get(key);
    if (url) { urls.delete(key); revokeUrl?.(url); }
  }
  function track(owner, key) {
    if (owner === undefined || owner === null) return;
    if (!owners.has(owner)) owners.set(owner, new Set());
    owners.get(owner).add(key);
    if (!keyOwners.has(key)) keyOwners.set(key, new Set());
    keyOwners.get(key).add(owner);
  }
  async function generate(request, key, target) {
    await ensureRoot();
    const planPath = path.join(root, `.plan-${randomUUID()}.json`);
    const tempPath = path.join(root, `.tmp-${key}-${randomUUID()}.png`);
    try {
      await fs.writeFile(planPath, JSON.stringify({ version: 1, text: request.text, width: request.width, height: request.height, sourceWidth: request.sourceWidth, sourceHeight: request.sourceHeight }), { flag: 'wx' });
      await runner(runtime.backend('stage-media', ['--label-plan', planPath, '--output', tempPath]), { timeoutMs: 30000 });
      if (!await validPng(tempPath, request.width, request.height)) throw fail('后台未生成有效阶段标签图片。');
      await fs.rm(target, { force: true }).catch(() => {});
      try { await fs.rename(tempPath, target); }
      catch (error) {
        if (!['EEXIST', 'EPERM', 'ENOTEMPTY'].includes(error.code)) throw error;
        await fs.rm(target, { force: true });
        await fs.rename(tempPath, target);
      }
      if (!await validPng(target, request.width, request.height)) throw fail('阶段标签缓存写入校验失败。');
    } finally {
      await fs.rm(planPath, { force: true }).catch(() => {});
      await fs.rm(tempPath, { force: true }).catch(() => {});
    }
  }
  async function prune() {
    if (closed || isBusy()) return;
    let names;
    try { await ordinaryDirectory(fs, root); names = await fs.readdir(root); } catch { return; }
    const now = Date.now(), entries = [];
    const protectedKeys = new Set([...pending.keys(), ...keyOwners.keys(), ...urls.keys()]);
    for (const name of names) {
      const file = path.join(root, name);
      try {
        const stat = await fs.lstat(file);
        if (!stat.isFile() || stat.isSymbolicLink()) continue;
        if (name.startsWith('.tmp-') || name.startsWith('.plan-') || name.startsWith('.render-')) {
          if (now - stat.mtimeMs > 3600000) await fs.rm(file, { force: true });
          continue;
        }
        if (!/^[a-f0-9]{64}\.png$/.test(name)) continue;
        const key = name.slice(0, -4);
        if (protectedKeys.has(key)) continue;
        entries.push({ file, key, mtime: stat.mtimeMs, size: stat.size });
      } catch {}
    }
    entries.sort((a, b) => b.mtime - a.mtime);
    let count = 0, bytes = 0;
    for (const entry of entries) {
      const stale = now - entry.mtime > 14 * 86400000;
      const recent = now - entry.mtime < 10 * 60000;
      const overLimit = count >= 64 || bytes + entry.size > 32 * 1024 * 1024;
      if (stale || !recent && overLimit) {
        try { await fs.rm(entry.file, { force: true }); revokeIfUnused(entry.key); } catch {}
      } else { count++; bytes += entry.size; }
    }
  }
  async function prepare(request, owner) {
    if (closed) throw fail('阶段标签服务已关闭。', 'LABEL_CLOSED');
    const normalized = normalizeLabelRequest(request, getEpoch);
    const key = labelKey(normalized);
    const target = path.join(root, `${key}.png`);
    track(owner, key);
    if (await validPng(target, normalized.width, normalized.height)) {
      await fs.utimes(target, new Date(), new Date()).catch(() => {});
      if (closed) throw fail('阶段标签服务已关闭。', 'LABEL_CLOSED');
      return { key, url: urlFor(key), width: normalized.width, height: normalized.height, cacheHit: true };
    }
    let work = pending.get(key);
    if (!work) {
      work = (async () => {
        await ensureRoot();
        if (await validPng(target, normalized.width, normalized.height)) {
          await fs.utimes(target, new Date(), new Date()).catch(() => {});
          return { cacheHit: true };
        }
        await generate(normalized, key, target);
        return { cacheHit: false };
      })().finally(() => pending.delete(key));
      pending.set(key, work);
    }
    const result = await work;
    if (closed) throw fail('阶段标签服务已关闭。', 'LABEL_CLOSED');
    if (getEpoch && (!Number.isSafeInteger(request.draftEpoch) || request.draftEpoch !== getEpoch())) throw fail('当前稿件已切换，请重试。', 'STALE_DRAFT');
    if (!isBusy()) void prune().catch(() => {});
    return { key, url: urlFor(key), width: normalized.width, height: normalized.height, cacheHit: result.cacheHit };
  }
  function retire(owner) {
    const keys = owners.get(owner);
    if (!keys) return;
    owners.delete(owner);
    for (const key of keys) {
      const set = keyOwners.get(key);
      set?.delete(owner);
      if (!set?.size) { keyOwners.delete(key); revokeIfUnused(key); }
    }
  }
  function close() { closed = true; for (const owner of [...owners.keys()]) retire(owner); }
  return { directory: root, prepare, prune, retire, close };
}

module.exports = { createLabelService, labelKey, normalizeLabelRequest };
