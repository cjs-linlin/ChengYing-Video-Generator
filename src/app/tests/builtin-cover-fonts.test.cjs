const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
let fonts = {};
try { fonts = require('../desktop/cover-fonts.cjs'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

test('五款内置标题字体保留官方OFL与摘要，预览返回原始同文件字节', async () => {
  assert.equal(typeof fonts.listBuiltinCoverFonts, 'function');
  const listed = await fonts.listBuiltinCoverFonts();
  assert.equal(listed.length, 5);
  assert.equal(listed[0].id, fonts.DEFAULT_COVER_FONT);
  for (const item of listed) {
    assert.equal(item.builtin, true); assert.equal(item.bytes, undefined);
    assert.ok(fonts.COVER_FONT_IDS.includes(item.id));
    const resolved = await fonts.readBuiltinCoverFont(item.id);
    assert.equal(resolved.id, item.id); assert.equal(resolved.name, item.name);
    assert.deepEqual(resolved.bytes, await fs.readFile(resolved.file));
    assert.equal(createHash('sha256').update(resolved.bytes).digest('hex'), item.sha256);
    const license = await fs.readFile(resolved.licenseFile);
    assert.match(license.toString('utf8'), /SIL OPEN FONT LICENSE Version 1\.1/);
    assert.equal(createHash('sha256').update(license).digest('hex'), item.licenseSha256);
    const copyright=await fs.readFile(path.join(__dirname,'../desktop/assets/fonts',item.copyrightFile));
    assert.ok(copyright.toString('utf8').includes(item.copyright));
    assert.equal(createHash('sha256').update(copyright).digest('hex'),item.copyrightSha256);
    assert.match(item.sourceUrl, /^https:\/\/(github\.com|raw\.githubusercontent\.com)\//);
  }
  assert.equal((await fonts.listBuiltinCoverFonts({ withBytes:true })).filter(item => item.bytes?.length).length, 5);
  assert.equal(fonts.isBuiltinCoverFont('../../secret.ttf'), false);
  await assert.rejects(fonts.readBuiltinCoverFont('../../secret.ttf'), /字体/);
  for (const id of ['Microsoft YaHei','SimHei','FangSong','custom']) assert.ok(fonts.COVER_FONT_IDS.includes(id));
});

test('新建默认用得意黑，保存系统字体与自定义上传仍兼容', async t => {
  assert.equal(typeof fonts.DEFAULT_COVER_FONT, 'string');
  const { createLibrary, templateDefaults } = require('../desktop/material-library.cjs');
  const { createTemplateResolver } = require('../desktop/core/template-resolver.cjs');
  const root = path.join(__dirname,'.cache','builtin-cover-fonts',randomUUID()); await fs.mkdir(root,{recursive:true});
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const library = createLibrary(root);
  assert.equal(templateDefaults().cover.titleFont, fonts.DEFAULT_COVER_FONT);
  assert.equal(templateDefaults().cover.titleColor,'#FFFFFF');
  assert.equal(templateDefaults().cover.titleWeight,'bold');
  assert.equal(templateDefaults().cover.titleOutline,true);
  for (const item of fonts.BUILTIN_COVER_FONTS) assert.equal((await library.validateCoverPreview({ ...templateDefaults().cover,titleFont:item.id })).titleFont,item.id);
  const old = await library.saveConfig({type:'cover',name:'旧系统字体配置',settings:{...templateDefaults().cover,titleFont:'Microsoft YaHei'}});
  assert.equal((await library.list()).configs.find(item => item.id === old.id).settings.titleFont,'Microsoft YaHei');
  const prepared = await createTemplateResolver({library,userDataDir:root}).prepareNewDraft();
  assert.equal(prepared.settings.cover.titleFont,fonts.DEFAULT_COVER_FONT);
  const bytes = (await fonts.readBuiltinCoverFont(fonts.DEFAULT_COVER_FONT)).bytes;
  const uploaded = await library.importFont({name:'自定义标题字体',extension:'ttf',bytes});
  const custom = await library.saveConfig({type:'cover',name:'上传字体配置',settings:{...templateDefaults().cover,titleFont:'custom',customFontId:uploaded.id}});
  assert.equal(custom.settings.titleFont,'custom');
  assert.deepEqual((await library.readFont(uploaded.id)).bytes,bytes);
});

test('已有库只追加三套高反差预设，稳定ID、用户配置与删除选择保留',async t=>{
  const {createLibrary,templateDefaults}=require('../desktop/material-library.cjs');
  const root=path.join(__dirname,'.cache','builtin-cover-fonts',randomUUID());await fs.mkdir(root,{recursive:true});t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const library=createLibrary(root);
  const original=await library.saveConfig({type:'cover',name:'用户自己的封面',settings:{...templateDefaults().cover,titleColor:'#123456',titleFont:'SimHei'}});
  const file=path.join(root,'material-library','library.json'),data=JSON.parse(await fs.readFile(file,'utf8'));
  data.migrations.builtinPresetsV1={completed:'2026-01-01'};await fs.writeFile(file,JSON.stringify(data));
  await library.ensureBuiltinPresets();let listed=await library.list();
  const added=listed.configs.filter(item=>item.builtinKey?.startsWith('cover-contrast-v1-'));
  assert.equal(added.length,3);assert.equal(new Set(added.map(item=>item.id)).size,3);
  assert.deepEqual(listed.configs.find(item=>item.id===original.id),original);
  assert.ok(added.every(item=>item.settings.titleOutline&&item.settings.titleWeight==='bold'));
  await library.removeConfig(added[0].id);await library.ensureBuiltinPresets();listed=await library.list();
  assert.equal(listed.configs.filter(item=>item.builtinKey?.startsWith('cover-contrast-v1-')).length,2);
  assert.deepEqual(listed.configs.find(item=>item.id===original.id),original);
});
