const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const { createTaskRepository } = require('../desktop/core/task-repository.cjs');
const { canonicalPlatform } = require('../desktop/core/cover-source.cjs');
const { validId } = require('../desktop/task-safety.cjs');

// Run the production inspect helpers, with a real isolated task repository.
// Any accidental source-image restore or binary read fails these probes.
const mainFile = path.join(__dirname, '../desktop/main.cjs');
async function fixture(t, kind) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-inspect-review-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const id = '2026-12-02T10-00-00-000Z-1234abcd', folder = path.join(root, id);
  const source = { version: 1, kind: 'image', source_id: 'single-source', original_seconds: 0, final_seconds: 0,
    image_ref: `任务素材/cover-image-${randomUUID()}.png`, snapshot: {} };
  const settings = { platforms: ['xiaohongshu', 'douyin'], coverTitle: '原有封面', coverSource: source };
  const base = { id, name: '只读探针', created: '2026-12-02', status: 'completed', settings, report: { output_seconds: 2 } };
  const record = kind === 'legacy' ? { ...base, inputVideo: path.join(folder, '已丢失原片.mp4') }
    : { ...base, format: 'studio-task', schemaVersion: kind === 'future' ? 999 : 1, assets: { font: '任务素材/big-font.otf' },
      source: { relative: '原片/original.mp4', name: '原片.mp4', size: 1024, sha256: '0'.repeat(64) } };
  for (const name of ['原片', '任务素材', '成片', '平台素材/小红书', '平台素材/抖音', '平台素材/视频号'])
    await fs.mkdir(path.join(folder, name), { recursive: true });
  await fs.writeFile(path.join(folder, kind === 'legacy' ? 'task.json' : 'meta.json'), JSON.stringify(record));
  await fs.writeFile(path.join(folder, '口播稿.txt'), '旧任务口播稿');
  await fs.writeFile(path.join(folder, '成片/final.mp4'), 'saved-video');
  await fs.writeFile(path.join(folder, '平台素材/小红书/封面.jpg'), 'saved-cover');
  await fs.writeFile(path.join(folder, '平台素材/视频号/封面.jpg'), 'unselected-old-cover');
  await fs.writeFile(path.join(folder, '平台素材/小红书/编辑数据.json'), JSON.stringify({ cover_text: '已保存标题', cover_source: source }));
  await fs.writeFile(path.join(folder, '任务素材/big-font.otf'), Buffer.alloc(1024));
  const reads = [], urls = new Map();
  const io = new Proxy(fs, { get(target, key) {
    if (key !== 'readFile') return target[key];
    return async (file, ...args) => {
      reads.push(path.relative(folder, file));
      if (!/\.(json|txt)$/.test(file)) throw new Error('查看禁止读取媒体或字体字节');
      return fs.readFile(file, ...args);
    };
  } });
  const taskRepository = createTaskRepository({ userDataDir: root, settings: { read: async () => ({ knownArchiveRoots: [root] }) }, io });
  const text = await fs.readFile(mainFile, 'utf8');
  const start = text.indexOf('async function readTask(id,');
  const end = text.indexOf('function stopWorker()', start);
  assert.ok(start >= 0 && end > start, 'production inspect helper boundaries');
  const context = vm.createContext({ fs: io, path, taskRepository, canonicalPlatform, validTaskId: validId,
    platformNames: { xiaohongshu: '小红书', douyin: '抖音', shipinhao: '视频号' },
    prepareStoredCoverImage() { throw new Error('查看禁止恢复上传底图'); },
    registerCoverDescriptor() { throw new Error('查看禁止传递底图数据'); },
    mediaUrl(file) { const url = `studio-media://local/${randomUUID()}`; urls.set(url, file); return url; },
  });
  vm.runInContext(text.slice(start, end) + '\nglobalThis.inspect = inspectTask;', context);
  return { inspect: context.inspect, id, folder, reads, urls, record };
}

for (const kind of ['current', 'legacy', 'future']) {
  test(`${kind} 查看仅读文本与产物路径，丢失原片和封面底图不阻止已有产物`, async t => {
    const f = await fixture(t, kind);
    const before = await fs.readFile(path.join(f.folder, kind === 'legacy' ? 'task.json' : 'meta.json'), 'utf8');
    const result = await f.inspect({}, f.id);
    assert.equal(result.kind, kind);
    assert.equal(result.script, '旧任务口播稿');
    assert.equal(f.urls.get(result.result.video), path.join(f.folder, '成片/final.mp4'));
    assert.equal(f.urls.get(result.platforms.data.xiaohongshu.coverUrl), path.join(f.folder, '平台素材/小红书/封面.jpg'));
    assert.equal(result.platforms.data.xiaohongshu.coverImage, null);
    assert.equal(result.platforms.data.xiaohongshu.readOnly, true);
    assert.ok(result.platforms.data.shipinhao.coverUrl, '兼容旧平台选择缺失但已有封面');
    if (kind !== 'future') assert.equal(result.platforms.data.douyin.coverUrl, '', '保留已选但未生成的平台');
    assert.equal(result.capabilities.edit, kind !== 'future');
    assert.equal(result.capabilities.export, true);
    assert.ok(f.reads.every(name => /\.(json|txt)$/.test(name)));
    assert.equal(await fs.readFile(path.join(f.folder, kind === 'legacy' ? 'task.json' : 'meta.json'), 'utf8'), before);
  });
}

test('某平台编辑数据损坏仍显示其已保存封面', async t => {
  const f = await fixture(t, 'current');
  await fs.writeFile(path.join(f.folder, '平台素材/小红书/编辑数据.json'), '{broken');
  const result = await f.inspect({}, f.id);
  assert.ok(result.platforms.data.xiaohongshu.coverUrl);
  assert.match(result.platforms.data.xiaohongshu.sourceError, /平台来源无法读取/);
  assert.ok(result.result.video);
});
