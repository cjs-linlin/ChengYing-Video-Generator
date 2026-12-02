const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createTtsConnections } = require('../desktop/tts-connections.cjs');

const CANARY = 'canary-key-tts-connections-DO-NOT-USE';
const OTHER_KEY = 'canary-replacement-DO-NOT-USE';
const BASE = 'https://voice.example.invalid/v1';
const input = extra => ({ name: '自用服务', baseUrl: BASE, keyAction: 'keep', ...extra });
const publicKeys = ['id', 'revision', 'name', 'baseUrl', 'hasKey', 'provider', 'implemented', 'created', 'updated'].sort();
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-tts-connections-test-'));
  // Verify cleanup remains inside the one test-owned temporary directory.
  assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
  assert.match(path.basename(root), /^studio-tts-connections-test-/);
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return { root, db: path.join(root, 'secrets.json'), store: createTtsConnections(root) };
}
const disk = async f => JSON.parse(await fs.readFile(f.db, 'utf8'));
async function safeReject(promise, code) {
  return assert.rejects(promise, error => {
    assert.equal(error.code, code);
    for (const value of [CANARY, OTHER_KEY, BASE]) assert.ok(!error.message.includes(value));
    assert.equal(error.cause, undefined);
    return true;
  });
}
async function noTemporaryFiles(f) {
  assert.ok(!(await fs.readdir(f.root)).some(name => name.startsWith('.secrets-')));
  assert.deepEqual(await fs.readdir(path.join(f.root, 'tts-connections')), []);
}

test('空列表不创建 secrets；创建、重开和删除只暴露公开投影', async t => {
  const f = await fixture(t);
  assert.deepEqual(await f.store.list(), []);
  await assert.rejects(fs.stat(f.db), { code: 'ENOENT' });
  const saved = await f.store.save(input({ name: '  自用服务  ', keyAction: 'set', apiKey: CANARY }));
  assert.deepEqual(Object.keys(saved).sort(), publicKeys);
  assert.match(saved.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(saved.name, '自用服务'); assert.equal(saved.revision, 1);
  assert.equal(saved.hasKey, true); assert.equal(saved.provider, 'reserved'); assert.equal(saved.implemented, false);
  assert.equal(saved.created, saved.updated);
  const stored = await disk(f);
  assert.equal(stored.version, 1); assert.equal(stored.connections[0].apiKey, CANARY);
  assert.deepEqual(await createTtsConnections(f.root).list(), [saved]);
  assert.ok(!JSON.stringify(saved).includes(CANARY));
  saved.name = '外部修改';
  assert.equal((await f.store.list())[0].name, '自用服务');
  assert.deepEqual(await f.store.remove({ id: saved.id, expectedRevision: 1 }), { ok: true });
  assert.deepEqual(await f.store.list(), []);
  assert.ok(!(await fs.readFile(f.db, 'utf8')).includes(CANARY));
  await noTemporaryFiles(f);
});

test('Key 保持、替换、清除和无 Key 新连接保持明确语义', async t => {
  const f = await fixture(t);
  const first = await f.store.save(input({ keyAction: 'set', apiKey: CANARY }));
  const change = extra => input({ id: first.id, expectedRevision: 1, ...extra });
  const kept = await f.store.save(change({ name: '改名' }));
  assert.equal(kept.revision, 2); assert.equal(kept.created, first.created); assert.ok(kept.updated >= first.updated);
  assert.equal((await disk(f)).connections[0].apiKey, CANARY);
  const replaced = await f.store.save(change({ expectedRevision: 2, keyAction: 'set', apiKey: OTHER_KEY }));
  assert.equal(replaced.revision, 3); assert.equal((await disk(f)).connections[0].apiKey, OTHER_KEY);
  const cleared = await f.store.save(change({ expectedRevision: 3, keyAction: 'clear' }));
  assert.equal(cleared.hasKey, false); assert.equal(cleared.revision, 4);
  assert.equal(Object.hasOwn((await disk(f)).connections[0], 'apiKey'), false);
  const newOne = await f.store.save(input({ name: '无密钥连接', baseUrl: 'http://localhost:9880/api' }));
  assert.equal(newOne.hasKey, false); assert.equal(newOne.baseUrl, 'http://localhost:9880/api');
  assert.ok(!JSON.stringify(await f.store.list()).includes(OTHER_KEY));
});

test('旧修订更新和删除不覆盖当前记录，缺失或非法编号明确拒绝', async t => {
  const f = await fixture(t);
  const first = await f.store.save(input({ keyAction: 'set', apiKey: CANARY }));
  const updated = await f.store.save(input({ id: first.id.toUpperCase(), expectedRevision: 1, name: '已更新' }));
  const before = await fs.readFile(f.db);
  await safeReject(f.store.save(input({ id: first.id, expectedRevision: 1, keyAction: 'clear' })), 'REVISION_CONFLICT');
  await safeReject(f.store.remove({ id: first.id, expectedRevision: 1 }), 'REVISION_CONFLICT');
  await safeReject(f.store.save(input({ id: randomUUID(), expectedRevision: 1 })), 'CONNECTION_NOT_FOUND');
  await safeReject(f.store.remove({ id: randomUUID(), expectedRevision: 1 }), 'CONNECTION_NOT_FOUND');
  for (const value of [undefined, 0, -1, 1.1, '2', Number.MAX_SAFE_INTEGER + 1]) {
    await safeReject(f.store.save(input({ id: first.id, expectedRevision: value })), 'INVALID_CONNECTION');
    await safeReject(f.store.remove({ id: first.id, expectedRevision: value }), 'INVALID_CONNECTION');
  }
  await safeReject(f.store.save(input({ expectedRevision: 1 })), 'INVALID_CONNECTION');
  await safeReject(f.store.save(input({ id: 'edge', expectedRevision: 1 })), 'INVALID_CONNECTION');
  await safeReject(f.store.remove({ id: first.id, expectedRevision: 2, apiKey: CANARY }), 'INVALID_CONNECTION');
  assert.deepEqual(await fs.readFile(f.db), before);
  assert.deepEqual(await f.store.list(), [updated]);
});

test('名称按 NFKC、去首尾空白和大小写检查重复，自身更名可用', async t => {
  const f = await fixture(t);
  const one = await f.store.save(input({ name: 'ＡＰＩ' }));
  const two = await f.store.save(input({ name: '另一个' }));
  const before = await fs.readFile(f.db);
  await safeReject(f.store.save(input({ name: ' api ' })), 'DUPLICATE_CONNECTION_NAME');
  await safeReject(f.store.save(input({ id: two.id, expectedRevision: 1, name: 'Api' })), 'DUPLICATE_CONNECTION_NAME');
  assert.deepEqual(await fs.readFile(f.db), before);
  const renamed = await f.store.save(input({ id: one.id, expectedRevision: 1, name: 'api' }));
  assert.equal(renamed.revision, 2);
  assert.equal((await f.store.save(input({ name: '字'.repeat(60) }))).name.length, 60);
});

test('非法字段、名称和密钥操作返回静态错误且不创建秘密文件', async t => {
  const f = await fixture(t);
  const badInputs = [null, [], {}, input({ token: CANARY }), input({ provider: 'unsupported' }), input({ hasKey: true }),
    input({ name: '' }), input({ name: ' ' }), input({ name: '字'.repeat(61) }), input({ name: `bad\n${CANARY}` }),
    input({ keyAction: undefined }), input({ keyAction: 'replace' }), input({ keyAction: 'set' }),
    input({ keyAction: 'set', apiKey: '' }), input({ keyAction: 'set', apiKey: '   ' }),
    input({ keyAction: 'set', apiKey: 'x'.repeat(4097) }), input({ keyAction: 'set', apiKey: `abc\n${CANARY}` }),
    input({ keyAction: 'set', apiKey: 'abc\x7f' }), input({ apiKey: CANARY }), input({ keyAction: 'clear', apiKey: CANARY }),
    input({ apiKey: undefined })];
  for (const bad of badInputs) await safeReject(f.store.save(bad), 'INVALID_CONNECTION');
  for (const bad of [null, [], {}, { id: 'edge', expectedRevision: 1 }]) await safeReject(f.store.remove(bad), 'INVALID_CONNECTION');
  await assert.rejects(fs.stat(f.db), { code: 'ENOENT' });
  assert.deepEqual(await f.store.list(), []);
  await noTemporaryFiles(f);
});

test('Base URL 只允许绝对 HTTP(S)，拒绝 userinfo、查询、片段和控制字符', async t => {
  const f = await fixture(t);
  for (const baseUrl of ['', '/v1', 'voice.example.invalid', 'file:///tmp/key', 'ftp://example.invalid',
    `https://user:${CANARY}@voice.example.invalid/v1`, 'https://@voice.example.invalid',
    `https://voice.example.invalid/v1?api_key=${CANARY}`, 'https://voice.example.invalid/?',
    `https://voice.example.invalid/#${CANARY}`, 'https://voice.example.invalid/#',
    'https://voice.example.invalid/\n', 'https://voice.example.invalid/a b', 'https://voice.example.invalid\\@evil.invalid',
    'https:////voice.example.invalid', 'https://', 'https://voice.example.invalid/' + 'x'.repeat(2048)]) {
    await safeReject(f.store.save(input({ baseUrl })), 'INVALID_CONNECTION');
  }
  const normalized = await f.store.save(input({ baseUrl: ' HTTPS://VOICE.EXAMPLE.INVALID:443/v1/ ' }));
  assert.equal(normalized.baseUrl, 'https://voice.example.invalid/v1/');
  const local = await f.store.save(input({ name: '本地 IPv6', baseUrl: 'http://[::1]:9880/' }));
  assert.equal(local.baseUrl, 'http://[::1]:9880/');
});

test('损坏 JSON、未来版本和非法记录三种操作都保留原始字节且不泄密', async t => {
  const f = await fixture(t);
  const first = await f.store.save(input({ keyAction: 'set', apiKey: CANARY }));
  const valid = await disk(f);
  const invalidRecord = change => ({ ...valid, connections: [{ ...valid.connections[0], ...change }] });
  const cases = [
    [`{\n  \"apiKey\":\"${CANARY}\",\"baseUrl\":\"${BASE}\", broken`, 'CONNECTIONS_CORRUPT'],
    [JSON.stringify({ version: 99, connections: [{ apiKey: CANARY, baseUrl: BASE }] }), 'CONNECTIONS_UNSUPPORTED_VERSION'],
    [JSON.stringify({ version: 1, connections: [], apiKey: CANARY }), 'CONNECTIONS_CORRUPT'],
    [JSON.stringify({ version: 1, connections: {} }), 'CONNECTIONS_CORRUPT'],
    [JSON.stringify(invalidRecord({ revision: 0 })), 'CONNECTIONS_CORRUPT'],
    [JSON.stringify(invalidRecord({ apiKey: 'bad\n' + CANARY })), 'CONNECTIONS_CORRUPT'],
    [JSON.stringify(invalidRecord({ baseUrl: BASE + '?key=' + CANARY })), 'CONNECTIONS_CORRUPT'],
    [JSON.stringify(invalidRecord({ unexpected: CANARY })), 'CONNECTIONS_CORRUPT'],
    [JSON.stringify(invalidRecord({ updated: 'yesterday' })), 'CONNECTIONS_CORRUPT'],
    [JSON.stringify(invalidRecord({ created: '2099-01-01T00:00:00.000Z' })), 'CONNECTIONS_CORRUPT'],
    [JSON.stringify(invalidRecord({ provider: 'edge' })), 'CONNECTIONS_CORRUPT'],
    [JSON.stringify({ ...valid, connections: [valid.connections[0], valid.connections[0]] }), 'CONNECTIONS_CORRUPT'],
    [JSON.stringify({ ...valid, connections: [valid.connections[0], { ...valid.connections[0], id: randomUUID() }] }), 'CONNECTIONS_CORRUPT']
  ];
  for (const [text, code] of cases) {
    const raw = Buffer.from(' \r\n' + text + '\r\n'); await fs.writeFile(f.db, raw);
    await safeReject(f.store.list(), code);
    await safeReject(f.store.save(input({ name: '新连接' })), code);
    await safeReject(f.store.remove({ id: first.id, expectedRevision: 1 }), code);
    assert.deepEqual(await fs.readFile(f.db), raw);
    await noTemporaryFiles(f);
  }
});

test('同实例与不同实例并发保存不丢记录，竞争同修订只有一个更新成功', async t => {
  const f = await fixture(t), other = createTtsConnections(f.root);
  const saved = await Promise.all(Array.from({ length: 16 }, (_, index) => (index % 2 ? f.store : other).save(input({ name: `并发${index}` }))));
  assert.equal((await f.store.list()).length, 16);
  const results = await Promise.allSettled([f.store.save(input({ id: saved[0].id, expectedRevision: 1, name: '竞争一' })), other.save(input({ id: saved[0].id, expectedRevision: 1, name: '竞争二' }))]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.code, 'REVISION_CONFLICT');
  assert.equal((await f.store.list()).find(item => item.id === saved[0].id).revision, 2);
  await noTemporaryFiles(f);
});

test('独立 Node 进程共享目录锁，新增和修订竞争均无丢失更新', async t => {
  const f = await fixture(t), run = promisify(execFile), modulePath = require.resolve('../desktop/tts-connections.cjs');
  const worker = `
    const { createTtsConnections } = require(process.argv[1]);
    const store = createTtsConnections(process.argv[2]);
    (async () => {
      const name = process.argv[3], id = process.argv[4];
      if (id) {
        try { await store.save({id, expectedRevision:1, name, baseUrl:'https://voice.example.invalid/v1', keyAction:'keep'}); process.stdout.write('saved'); }
        catch (error) { if(error.code !== 'REVISION_CONFLICT') throw error; process.stdout.write(error.code); }
      } else {
        for(let i = 0; i < 5; i++) await store.save({name:name+i, baseUrl:'http://localhost:9880/', keyAction:'keep'});
      }
    })().catch(error => { process.stderr.write(error.code || 'FAILED'); process.exitCode=1; });
  `;
  await Promise.all(['进程甲', '进程乙', '进程丙'].map(prefix => run(process.execPath, ['-e', worker, modulePath, f.root, prefix], { windowsHide: true })));
  assert.equal((await f.store.list()).length, 15);
  const first = await f.store.save(input({ keyAction: 'set', apiKey: CANARY }));
  const results = await Promise.all(['进程改名甲', '进程改名乙'].map(name => run(process.execPath, ['-e', worker, modulePath, f.root, name, first.id], { windowsHide: true })));
  assert.deepEqual(results.map(result => result.stdout).sort(), ['REVISION_CONFLICT', 'saved']);
  const current = (await f.store.list()).find(item => item.id === first.id);
  assert.equal(current.revision, 2); assert.equal(current.hasKey, true);
  assert.equal((await disk(f)).connections.find(item => item.id === first.id).apiKey, CANARY);
  await noTemporaryFiles(f);
});

for (const fault of ['write', 'rename']) test(`${fault} 故障回滚更新和删除，清理只属于自身的临时文件`, async t => {
  const f = await fixture(t), first = await f.store.save(input({ keyAction: 'set', apiKey: CANARY }));
  const original = await fs.readFile(f.db);
  if (fault === 'write') {
    const open = fs.open;
    t.mock.method(fs, 'open', async (file, ...args) => {
      const handle = await open(file, ...args);
      if (!path.basename(String(file)).startsWith('.secrets-')) return handle;
      return {
        async writeFile() { await handle.writeFile('partial canary bytes'); throw new Error(CANARY + BASE); },
        close: () => handle.close()
      };
    });
  } else {
    const rename = fs.rename;
    t.mock.method(fs, 'rename', async (from, to) => { if (to === f.db) throw new Error(CANARY + BASE); return rename(from, to); });
  }
  await safeReject(f.store.save(input({ id: first.id, expectedRevision: 1, keyAction: 'set', apiKey: OTHER_KEY })), 'CONNECTIONS_WRITE_FAILED');
  assert.deepEqual(await fs.readFile(f.db), original); await noTemporaryFiles(f);
  await safeReject(f.store.remove({ id: first.id, expectedRevision: 1 }), 'CONNECTIONS_WRITE_FAILED');
  assert.deepEqual(await fs.readFile(f.db), original); await noTemporaryFiles(f);
  assert.deepEqual(await f.store.list(), [first]);
});

test('首次写入失败不产生 secrets，读失败不复述底层错误且队列可恢复', async t => {
  const f = await fixture(t), open = fs.open;
  const openMock = t.mock.method(fs, 'open', async () => { throw new Error(CANARY + BASE); });
  await safeReject(f.store.save(input({ keyAction: 'set', apiKey: CANARY })), 'CONNECTIONS_WRITE_FAILED');
  await assert.rejects(fs.stat(f.db), { code: 'ENOENT' }); await noTemporaryFiles(f);
  openMock.mock.restore();
  assert.equal(fs.open, open);
  const saved = await f.store.save(input());
  const readFile = fs.readFile;
  const readMock = t.mock.method(fs, 'readFile', async (file, ...args) => { if (file === f.db) throw new Error(CANARY + BASE); return readFile(file, ...args); });
  await safeReject(f.store.list(), 'CONNECTIONS_READ_FAILED');
  await safeReject(f.store.save(input({ name: '读故障不能覆盖' })), 'CONNECTIONS_READ_FAILED');
  readMock.mock.restore();
  assert.deepEqual(await f.store.list(), [saved]);
});

test('锁超时不强删其他实例的锁或标记，后续可在所有者释放后恢复', async t => {
  const f = await fixture(t), lock = path.join(f.root, 'tts-connections', '.connections-lock');
  await fs.mkdir(lock, { recursive: true });
  const marker = path.join(lock, 'test-owner-marker'); await fs.writeFile(marker, 'owned');
  let now = Date.now();
  const clockMock = t.mock.method(Date, 'now', () => { now += 10001; return now; });
  await safeReject(f.store.list(), 'CONNECTIONS_LOCKED');
  clockMock.mock.restore();
  assert.equal(await fs.readFile(marker, 'utf8'), 'owned');
  await fs.rm(marker); await fs.rmdir(lock);
  assert.deepEqual(await f.store.list(), []);
  await assert.rejects(fs.stat(f.db), { code: 'ENOENT' });
});
