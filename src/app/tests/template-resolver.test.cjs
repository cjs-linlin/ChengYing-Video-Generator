const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createLibrary, templateDefaults } = require('../desktop/material-library.cjs');
const { createTemplateResolver } = require('../desktop/core/template-resolver.cjs');
const { hashFile } = require('../desktop/core/asset-integrity.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-resolver-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const library = createLibrary(root);
  return { root, library, resolver: createTemplateResolver({ library, userDataDir: root }) };
}

test('失效默认保留旧个人素材默认，且不改写默认指针', async t => {
  const f = await fixture(t), id = randomUUID(), name = `${id}.png`;
  await fs.mkdir(path.join(f.root, 'logos'));
  const file = path.join(f.root, 'logos', name);
  await fs.writeFile(file, 'legacy-logo');
  await fs.writeFile(path.join(f.root, 'logo-settings.json'), JSON.stringify({ file: name, name: '旧个人图片' }));
  const item = await f.library.saveTemplate({ name: '失效默认', settings: templateDefaults() });
  await f.library.setDefaultTemplate(item.id);
  const resolver = createTemplateResolver({ library: f.library, userDataDir: f.root, getVoices: () => ({ live: true, voices: [] }) });
  const draft = await resolver.prepareNewDraft();
  assert.equal(draft.templateRef, null);
  assert.match(draft.warning, /默认模板不可用/);
  assert.equal(draft.assets.logo.name, '旧个人图片');
  assert.equal(draft.assetHashes.logo, await hashFile(file));
  assert.equal((await f.library.list()).defaultTemplateId, item.id);
});

test('离线目录保留模板音色，在线明确失效才拒绝', async t => {
  const f = await fixture(t), settings = templateDefaults();
  settings.voice.voice = 'zh-CN-YunxiNeural';
  const item = await f.library.saveTemplate({ name: '离线模板', settings });
  const prepared = await f.resolver.prepareTemplate({ id: item.id, expectedRevision: 1 });
  assert.equal(prepared.settings.voice.voice, settings.voice.voice);
  assert.match(prepared.warning, /尚未在线确认/);
  prepared.settings.voice.rate = 2;
  assert.equal((await f.library.resolveTemplate(item.id)).item.settings.voice.rate, 1);
  const online = createTemplateResolver({ library: f.library, userDataDir: f.root, getVoices: () => ({ live: true, voices: [{ id: 'zh-CN-XiaoxiaoNeural' }] }) });
  await assert.rejects(online.prepareTemplate({ id: item.id, expectedRevision: 1 }), { code: 'INVALID_TEMPLATE' });
});

test('旧默认损坏时整体退回基础配置，不返回半套资源', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.root, 'logo-settings.json'), '{broken');
  const draft = await f.resolver.prepareNewDraft();
  assert.deepEqual(draft.settings, templateDefaults());
  assert.ok(Object.values(draft.assets).every(value => value === null));
  assert.match(draft.warning, /旧默认素材不可用/);
});
