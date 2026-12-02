const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTROL = /[\x00-\x1f\x7f-\x9f]/;
const messages = {
  INVALID_CONNECTION: '服务连接参数无效，请检查名称、地址、密钥操作和修订号。',
  CONNECTION_NOT_FOUND: '服务连接不存在，请刷新后重试。',
  REVISION_CONFLICT: '服务连接已被修改，请刷新后重试。',
  DUPLICATE_CONNECTION_NAME: '已有同名服务连接，请使用其他名称。',
  CONNECTIONS_CORRUPT: '服务连接文件损坏或格式无效，请保留原文件并恢复备份。',
  CONNECTIONS_UNSUPPORTED_VERSION: '服务连接文件版本不受支持，请保留原文件。',
  CONNECTIONS_READ_FAILED: '服务连接文件无法读取，请检查文件访问权限。',
  CONNECTIONS_WRITE_FAILED: '服务连接保存失败，原文件已保留，请稍后重试。',
  CONNECTIONS_LOCKED: '服务连接正被其他工作台使用，请稍后重试；异常退出后请关闭所有实例并检查连接锁。',
  CONNECTIONS_LOCK_FAILED: '服务连接锁无法创建或释放，请检查文件访问权限并刷新。',
  CONNECTION_UNAVAILABLE: '请选择已配置密钥的 SiliconFlow 连接。'
};
class ConnectionError extends Error {
  constructor(code) { super(messages[code]); this.code = code; }
}
const fail = code => new ConnectionError(code);
const plain = value => !!value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const onlyKeys = (value, allowed) => plain(value) && Reflect.ownKeys(value).every(key => allowed.includes(key));
const normalizedName = value => value.normalize('NFKC').trim().toLowerCase();
const nameOf = value => {
  if (typeof value !== 'string' || CONTROL.test(value)) throw fail('INVALID_CONNECTION');
  const name = value.trim();
  if (!name || [...name].length > 60) throw fail('INVALID_CONNECTION');
  return name;
};
const idOf = value => {
  if (typeof value !== 'string' || !ID.test(value)) throw fail('INVALID_CONNECTION');
  return value.toLowerCase();
};
const validRevision = value => Number.isSafeInteger(value) && value >= 1;
const validKey = value => typeof value === 'string' && value.length <= 4096 && !!value.trim() && !CONTROL.test(value);
function baseUrlOf(value) {
  if (typeof value !== 'string' || value.length > 2048 || CONTROL.test(value)) throw fail('INVALID_CONNECTION');
  const text = value.trim();
  // Reject even empty query/fragment/userinfo delimiters before URL normalization.
  const authority = /^https?:\/\/([^/?#]*)/i.exec(text);
  if (!authority || !authority[1] || /\s|[?#\\]/.test(text) || authority[1].includes('@')) throw fail('INVALID_CONNECTION');
  let url;
  try { url = new URL(text); } catch { throw fail('INVALID_CONNECTION'); }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash || url.href.length > 2048) throw fail('INVALID_CONNECTION');
  return url.href;
}
function siliconUrl(value) {
  const url = new URL(value);
  if (!['','/','/v1','/v1/'].includes(url.pathname) || url.protocol === 'http:' && !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) throw fail('INVALID_CONNECTION');
}
const timestamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const publicView = item => ({
  id: item.id, revision: item.revision, name: item.name, baseUrl: item.baseUrl,
  hasKey: Object.hasOwn(item, 'apiKey'), provider: item.provider, implemented: item.provider === 'siliconflow',
  created: item.created, updated: item.updated
});

function createTtsConnections(userDataDir) {
  if (typeof userDataDir !== 'string' || !userDataDir || CONTROL.test(userDataDir)) throw fail('INVALID_CONNECTION');
  const dir = path.resolve(userDataDir);
  const dbPath = path.join(dir, 'secrets.json');
  const lockDir = path.join(dir, 'tts-connections');
  const lockPath = path.join(lockDir, '.connections-lock');
  let queue = Promise.resolve();

  // Same bounded directory-lock pattern as material-library, with no stale-lock deletion.
  async function locked(fn) {
    try { await fs.mkdir(lockDir, { recursive: true }); }
    catch { throw fail('CONNECTIONS_LOCK_FAILED'); }
    const deadline = Date.now() + 10000;
    while (true) {
      try { await fs.mkdir(lockPath); break; }
      catch (error) {
        if (!['EEXIST', 'EPERM', 'EACCES'].includes(error.code)) throw fail('CONNECTIONS_LOCK_FAILED');
        if (Date.now() >= deadline) throw fail('CONNECTIONS_LOCKED');
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    try { return await fn(); }
    finally {
      try { await fs.rmdir(lockPath); }
      catch { throw fail('CONNECTIONS_LOCK_FAILED'); }
    }
  }
  function serial(fn, fallback) {
    const next = queue.then(() => locked(fn)).catch(error => { throw error instanceof ConnectionError ? error : fail(fallback); });
    queue = next.catch(() => {});
    return next;
  }

  async function read() {
    let raw;
    try { raw = await fs.readFile(dbPath, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return { version: 1, connections: [] }; throw fail('CONNECTIONS_READ_FAILED'); }
    let data;
    try { data = JSON.parse(raw); } catch { throw fail('CONNECTIONS_CORRUPT'); }
    if (!plain(data)) throw fail('CONNECTIONS_CORRUPT');
    if (Number.isInteger(data.version) && data.version > 1) throw fail('CONNECTIONS_UNSUPPORTED_VERSION');
    if (!onlyKeys(data, ['version', 'connections']) || data.version !== 1 || !Array.isArray(data.connections)) throw fail('CONNECTIONS_CORRUPT');
    const ids = new Set(), names = new Set();
    for (const item of data.connections) {
      try {
        if (!onlyKeys(item, ['id', 'revision', 'name', 'baseUrl', 'apiKey', 'provider', 'implemented', 'created', 'updated']) ||
            idOf(item.id) !== item.id || !validRevision(item.revision) || nameOf(item.name) !== item.name || baseUrlOf(item.baseUrl) !== item.baseUrl ||
            !['reserved','siliconflow'].includes(item.provider) || item.implemented !== (item.provider === 'siliconflow') || !timestamp(item.created) || !timestamp(item.updated) || item.updated < item.created ||
            Object.hasOwn(item, 'apiKey') && !validKey(item.apiKey) || ids.has(item.id) || names.has(normalizedName(item.name))) throw fail('CONNECTIONS_CORRUPT');
      } catch { throw fail('CONNECTIONS_CORRUPT'); }
      ids.add(item.id); names.add(normalizedName(item.name));
    }
    return data;
  }

  async function write(data) {
    const tmp = path.join(dir, `.secrets-${randomUUID()}.tmp`);
    let handle, created = false;
    try {
      handle = await fs.open(tmp, 'wx', 0o600); created = true;
      await handle.writeFile(JSON.stringify(data, null, 2), 'utf8');
      await handle.close(); handle = null;
      await fs.rename(tmp, dbPath);
    } catch { throw fail('CONNECTIONS_WRITE_FAILED'); }
    finally {
      if (handle) await handle.close().catch(() => {});
      if (created) await fs.rm(tmp, { force: true }).catch(() => {});
    }
  }

  const list = () => serial(async () => (await read()).connections.map(publicView), 'CONNECTIONS_READ_FAILED');
  const save = input => serial(async () => {
    if (!onlyKeys(input, ['id', 'expectedRevision', 'name', 'baseUrl', 'keyAction', 'apiKey','provider']) || input.provider !== undefined && !['reserved','siliconflow'].includes(input.provider) || !['keep', 'set', 'clear'].includes(input.keyAction) ||
        (input.keyAction === 'set' ? !validKey(input.apiKey) : Object.hasOwn(input, 'apiKey'))) throw fail('INVALID_CONNECTION');
    const name = nameOf(input.name), baseUrl = baseUrlOf(input.baseUrl);
    const id = input.id === undefined ? null : idOf(input.id);
    if (id ? !validRevision(input.expectedRevision) : input.expectedRevision !== undefined) throw fail('INVALID_CONNECTION');
    const data = await read();
    const previous = id === null ? null : data.connections.find(item => item.id === id);
    if (id && !previous) throw fail('CONNECTION_NOT_FOUND');
    if (previous && previous.revision !== input.expectedRevision) throw fail('REVISION_CONFLICT');
    if (previous?.revision === Number.MAX_SAFE_INTEGER) throw fail('INVALID_CONNECTION');
    if ((input.provider || previous?.provider) === 'siliconflow') siliconUrl(baseUrl);
    if (data.connections.some(item => item.id !== id && normalizedName(item.name) === normalizedName(name))) throw fail('DUPLICATE_CONNECTION_NAME');
    const now = new Date(Math.max(Date.now(), previous ? Date.parse(previous.updated) : 0)).toISOString();
    const item = {
      id: previous?.id || randomUUID(), revision: previous ? previous.revision + 1 : 1,
      name, baseUrl, provider: input.provider || previous?.provider || 'reserved', implemented: (input.provider || previous?.provider || 'reserved') === 'siliconflow',
      created: previous?.created || now, updated: now
    };
    if (input.keyAction === 'set') item.apiKey = input.apiKey;
    else if (input.keyAction === 'keep' && previous && Object.hasOwn(previous, 'apiKey')) item.apiKey = previous.apiKey;
    if (previous) data.connections[data.connections.indexOf(previous)] = item;
    else data.connections.push(item);
    await write(data);
    return publicView(item);
  }, 'CONNECTIONS_WRITE_FAILED');
  const remove = input => serial(async () => {
    if (!onlyKeys(input, ['id', 'expectedRevision']) || !validRevision(input.expectedRevision)) throw fail('INVALID_CONNECTION');
    const id = idOf(input.id), data = await read();
    const index = data.connections.findIndex(item => item.id === id);
    if (index < 0) throw fail('CONNECTION_NOT_FOUND');
    if (data.connections[index].revision !== input.expectedRevision) throw fail('REVISION_CONFLICT');
    data.connections.splice(index, 1);
    await write(data);
    return { ok: true };
  }, 'CONNECTIONS_WRITE_FAILED');

  // Private main-process API. Never expose this result over IPC or persist it in a task.
  const resolve = id => serial(async () => {
    const item = (await read()).connections.find(item => item.id === idOf(id));
    if (!item) throw fail('CONNECTION_NOT_FOUND');
    if (item.provider !== 'siliconflow' || !validKey(item.apiKey)) throw fail('CONNECTION_UNAVAILABLE');
    return {provider:item.provider,baseUrl:item.baseUrl,apiKey:item.apiKey,revision:item.revision};
  }, 'CONNECTIONS_READ_FAILED');

  return { list, save, remove, resolve };
}

module.exports = { createTtsConnections };
