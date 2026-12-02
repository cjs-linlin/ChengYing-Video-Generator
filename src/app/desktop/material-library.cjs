const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { hashFile, copyVerified } = require('./core/asset-integrity.cjs');
const { normalizeVoiceSettings } = require('./core/tts-selection.cjs');
const { presets } = require('./builtin-presets.cjs');
const { DEFAULT_COVER_FONT, COVER_FONT_IDS } = require('./cover-fonts.cjs');
const { DEFAULT_COVER_MASK_MODE, DEFAULT_COVER_MASK_COLOR, COVER_MASK_MODES, isImageCoverMask } = require('./core/cover-mask.cjs');

const TYPES = ['voice', 'subtitle', 'music', 'cover'];
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const imageRefs = settings => [settings.maskImageId, settings.ipImageId, ...(settings.imageIds || [])].filter(Boolean);
const defaults = {
  voice: { voice: 'zh-CN-XiaoxiaoNeural', rate: 1 },
  subtitle: { enabled: true, font: 'Microsoft YaHei', size: 14, color: 'white', position: 'bottom', maskEnabled: true, maskMode: 'color', maskColor: '#000000', maskOpacity: 50, maskImageId: null },
  music: { enabled: false, sourcePath: null, volume: 0.15, speed: 1, fadeOut: 1.5, category: '通用' },
  cover: { maskMode: DEFAULT_COVER_MASK_MODE, maskColor: DEFAULT_COVER_MASK_COLOR, maskOpacity: 50, maskImageId: null, ipImageId: null, logoPosition: 'right', logoSize: 22, titlePosition: 'middle', titleAlign: 'center', titleColor: '#FFFFFF', titleFont: DEFAULT_COVER_FONT, customFontId: null, titleSize: 84, titleWeight: 'bold', titleOutline: true, titleEffect: 'plain' }
};
const contrastCoverPresets = [
  { id:'d570580a-1d57-4bea-bdb2-a31f110a0001', builtinKey:'cover-contrast-v1-white', name:'白字黑描边 · 高反差标题', settings:{maskOpacity:0,titleColor:'#FFFFFF',titleWeight:'bold',titleOutline:true,titleSize:104} },
  { id:'d570580a-1d57-4bea-bdb2-a31f110a0002', builtinKey:'cover-contrast-v1-yellow', name:'醒目黄字 · 黑描边标题', settings:{maskOpacity:0,titleColor:'#FFE45C',titleWeight:'bold',titleOutline:true,titleSize:104} },
  { id:'d570580a-1d57-4bea-bdb2-a31f110a0003', builtinKey:'cover-contrast-v1-large', name:'简约居中 · 大字标题', settings:{maskOpacity:0,titleColor:'#FFFFFF',titleWeight:'bold',titleOutline:true,titleSize:124,titleAlign:'center',titlePosition:'middle'} },
];
const roles = ['logo', 'mask', 'font', 'music', 'subtitleMask'];
const hashPattern = /^[a-f0-9]{64}$/;
const audioExtensions = ['.mp3', '.wav', '.m4a', '.aac', '.ogg'];
const emptyHashes = () => Object.fromEntries(roles.map(role => [role, null]));
const templateDefaults = () => JSON.parse(JSON.stringify({ ...defaults, videoAspect: '9:16' }));
const empty = () => ({ version: 2, configs: [], images: [], fonts: [], migrations: {}, templates: [], defaultTemplateId: null });
const fail = (code, message) => Object.assign(new Error(message), { code });
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const hashBytes = bytes => createHash('sha256').update(bytes).digest('hex');
const nameOf = value => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 60 || /[\x00-\x1f]/.test(value)) throw new Error('名称须为 1 到 60 个字符。');
  return value.trim();
};
const idOf = value => { if (typeof value !== 'string' || !ID.test(value)) throw new Error('素材编号无效。'); return value; };
function createLibrary(root) {
  const dir = path.join(root, 'material-library');
  const dbPath = path.join(dir, 'library.json');
  const lockPath = path.join(dir, '.library-lock');
  let queue = Promise.resolve();
  async function locked(fn) {
    await fs.mkdir(dir, { recursive: true });
    const deadline = Date.now() + 10000;
    while (true) {
      try {
        await fs.mkdir(lockPath);
        break;
      } catch (err) {
        // Windows may report EPERM briefly while another process removes the lock directory.
        if (!['EEXIST', 'EPERM', 'EACCES'].includes(err.code)) throw err;
        if (Date.now() >= deadline) throw new Error('素材库正被其他工作台使用，请稍后重试；如工作台异常退出，请关闭所有实例后检查素材库锁。');
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    try { return await fn(); }
    finally { await fs.rmdir(lockPath); }
  }
  const serial = fn => { const next = queue.then(() => locked(fn)); queue = next.catch(() => {}); return next; };
  async function readAndMigrate() {
    let raw;
    try { raw = await fs.readFile(dbPath); } catch (e) { if (e.code === 'ENOENT') return empty(); throw e; }
    let data;
    try { data = JSON.parse(raw); } catch { throw new Error('素材库数据无法解析，请保留原文件并恢复备份。'); }
    if (!plain(data) || ![1, 2].includes(data.version) || !Array.isArray(data.configs) || !Array.isArray(data.images) || !plain(data.migrations)) throw new Error('素材库版本或数据格式不受支持。');
    if (data.configs.some(x => !plain(x) || typeof x.name !== 'string' || !TYPES.includes(x.type) || !plain(x.settings)) || data.images.some(x => !plain(x))) throw new Error('素材库必要数据格式无效。');
    if (data.version === 1 && data.fonts === undefined) data.fonts = [];
    if (!Array.isArray(data.fonts)) throw new Error('素材库字体数据格式无效。');
    if (data.fonts.some(x => !plain(x))) throw new Error('素材库字体数据格式无效。');
    if (data.version === 2) {
      if (!Array.isArray(data.templates) || data.templates.some(x => !plain(x) || typeof x.name !== 'string') || !(data.defaultTemplateId === null || typeof data.defaultTemplateId === 'string' && ID.test(data.defaultTemplateId))) throw new Error('素材库版本或模板数据格式不受支持。');
      return data;
    }
    // Back up the exact bytes before the first v2 mutation, while holding the
    // same cross-process lock used by every public operation.
    const backupFile = path.join('backups', `library-v1-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID()}.json`);
    await fs.mkdir(path.join(dir, 'backups'), { recursive: true });
    await fs.writeFile(path.join(dir, backupFile), raw, { flag: 'wx' });
    const warnings = [];
    for (const [kind, entries] of [['images', data.images], ['fonts', data.fonts]]) {
      for (const item of entries) {
        item.sha256 = null;
        try { item.sha256 = await hashFile(recordPath(kind, item)); }
        catch { warnings.push(`旧素材“${item.name || item.id || '未知'}”缺失或异常，请重新导入。`); }
      }
    }
    data.version = 2; data.templates = []; data.defaultTemplateId = null;
    data.migrations.libraryV2 = { completed: new Date().toISOString(), backupFile, ...(warnings.length ? { warnings } : {}) };
    await write(data);
    return data;
  }
  const read = readAndMigrate;
  function recordPath(kind, item) {
    if (!item || typeof item.id !== 'string' || !ID.test(item.id) || typeof item.file !== 'string' || !(kind === 'images' ? item.file === `${item.id}.png` && ['ip', 'background'].includes(item.category) : new RegExp(`^${item.id}\\.(ttf|otf)$`, 'i').test(item.file))) throw fail('ASSET_UNAVAILABLE', '素材记录路径无效，请重新导入。');
    return path.join(dir, kind, item.file);
  }
  async function verifyRecord(kind, item, expected) {
    const file = recordPath(kind, item);
    if (!hashPattern.test(item.sha256 || '') || expected !== undefined && item.sha256 !== expected) throw fail('ASSET_UNAVAILABLE', `素材“${item.name || item.id}”登记 hash 无效或不一致，请重新导入。`);
    const bytes = kind === 'fonts' ? await fs.readFile(file).catch(() => { throw fail('ASSET_UNAVAILABLE', `字体“${item.name}”文件缺失，请重新导入。`); }) : null;
    if (await hashFile(file) !== item.sha256 || bytes && hashBytes(bytes) !== item.sha256) throw fail('ASSET_UNAVAILABLE', `素材“${item.name || item.id}”hash 不一致，请重新导入。`);
    return { id: item.id, category: item.category, name: item.name, file, hash: item.sha256, ...(bytes ? { bytes } : {}) };
  }
  async function write(data) {
    await fs.mkdir(dir, { recursive: true });
    const tmp = path.join(dir, `library-${randomUUID()}.tmp`);
    try { await fs.writeFile(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', flag: 'wx' }); await fs.rename(tmp, dbPath); }
    finally { await fs.rm(tmp, { force: true }).catch(() => {}); }
  }
  const checkUnique = (items, name, id, type) => {
    if (items.some(x => !x.deleted && x.id !== id && (!type || x.type === type) && x.name.normalize('NFKC').toLocaleLowerCase() === name.normalize('NFKC').toLocaleLowerCase())) throw new Error('该分类中已有同名项目，请使用其他名称。');
  };
  function validateConfig(type, settings, data) {
    if (!TYPES.includes(type) || !settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('配置类型或内容无效。');
    if (type === 'voice') return normalizeVoiceSettings(settings);
    if (Object.keys(settings).some(key => !Object.hasOwn(defaults[type], key))) throw new Error('配置包含不支持的字段。');
    settings = { ...defaults[type], ...settings };
    const serialized = JSON.stringify(settings);
    if (!serialized || serialized.length > 32768) throw new Error('配置内容过大或无效。');
    // Images are referenced only by ID, never by a renderer-provided path.
    if (settings.imageIds !== undefined && !Array.isArray(settings.imageIds)) throw new Error('图片引用无效。');
    const refs = imageRefs(settings);
    if (refs.length > 20 || new Set(refs).size !== refs.length) throw new Error('图片引用无效。');
    for (const id of refs) if (!data.images.some(x => x.id === idOf(id) && !x.deleted)) throw new Error('引用的图片不存在或已删除。');
    if (settings.maskImageId && !data.images.some(x => x.id === settings.maskImageId && x.category === 'background')) throw new Error('蒙版需要选择背景图。');
    if (settings.ipImageId && !data.images.some(x => x.id === settings.ipImageId && x.category === 'ip')) throw new Error('IP 需要选择 IP 图片。');
    const one = (v, values) => values.includes(v), num = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
    const color = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
    let valid = false;
    if (type === 'subtitle') valid = typeof settings.enabled === 'boolean' && one(settings.font, ['Microsoft YaHei', 'SimHei', 'SimSun']) && one(settings.size, [12,14,17,20,24,28,32]) && one(settings.color, ['white', 'yellow']) && one(settings.position, ['low','bottom','raised','higher']) && typeof settings.maskEnabled === 'boolean' && one(settings.maskMode, ['color','image']) && color(settings.maskColor) && num(settings.maskOpacity, 0, 100) && (settings.maskImageId === null || ID.test(settings.maskImageId)) && (!settings.maskEnabled || settings.maskMode !== 'image' || !!settings.maskImageId);
    if (type === 'music') valid = typeof settings.enabled === 'boolean' && (settings.sourcePath === null || (typeof settings.sourcePath === 'string' && path.isAbsolute(settings.sourcePath) && settings.sourcePath.length <= 1024 && !settings.sourcePath.includes('\0'))) && (!settings.enabled || !!settings.sourcePath) && num(settings.volume, 0, .5) && num(settings.speed, .5, 4) && num(settings.fadeOut, 0, 5) && ['通用','科技感','口播讲解','动感节奏'].includes(settings.category);
    if (type === 'cover') valid = one(settings.maskMode, COVER_MASK_MODES) && color(settings.maskColor) && num(settings.maskOpacity, 0, 100) && (settings.maskImageId === null || ID.test(settings.maskImageId)) && (settings.ipImageId === null || ID.test(settings.ipImageId)) && (!isImageCoverMask(settings.maskMode) || !!settings.maskImageId) && one(settings.logoPosition, ['left','center','right']) && Number.isInteger(settings.logoSize) && num(settings.logoSize, 5, 50) && one(settings.titlePosition, ['top','middle','bottom']) && one(settings.titleAlign, ['left','center','right']) && color(settings.titleColor) && one(settings.titleFont, COVER_FONT_IDS) && (settings.customFontId === null || data.fonts.some(x => x.id === settings.customFontId && !x.deleted)) && (settings.titleFont !== 'custom' || !!settings.customFontId) && Number.isInteger(settings.titleSize) && num(settings.titleSize, 48, 240) && one(settings.titleWeight, ['normal','bold']) && typeof settings.titleOutline === 'boolean' && one(settings.titleEffect, ['plain','shadow','stereo','double','gradient']);
    if (!valid) throw new Error('配置参数无效，请检查设置。');
    return JSON.parse(serialized);
  }
  function validateTemplateSettings(settings, data) {
    try {
      if (!plain(settings) || Object.keys(settings).length !== 5 || ['voice', 'subtitle', 'music', 'cover', 'videoAspect'].some(key => !Object.hasOwn(settings, key))) throw new Error('成套模板须完整包含配音、字幕、背景音乐、封面和视频比例。');
      if (!['9:16', '16:9', '4:3', '1:1', '3:4'].includes(settings.videoAspect)) throw new Error('视频比例无效。');
      const fontId = settings.cover?.customFontId;
      if (typeof fontId === 'string' && ID.test(fontId) && !data.fonts.some(x => x.id === fontId && !x.deleted)) throw fail('ASSET_UNAVAILABLE', '引用的字体不存在或已删除，请重新导入。');
      const result = {};
      for (const type of TYPES) result[type] = validateConfig(type, settings[type], data);
      result.videoAspect = settings.videoAspect;
      if (result.music.sourcePath !== null) validateMusicPath(result.music.sourcePath);
      return result;
    } catch (error) { throw fail(error.code === 'INVALID_TTS' ? 'INVALID_TEMPLATE' : error.code || (/不存在或已删除/.test(error.message) ? 'ASSET_UNAVAILABLE' : 'INVALID_TEMPLATE'), error.message); }
  }
  function validateMusicPath(file) {
    if (typeof file !== 'string' || !path.isAbsolute(file) || file.length > 1024 || /[\x00-\x1f]/.test(file) || !audioExtensions.includes(path.extname(file).toLowerCase())) throw fail('INVALID_TEMPLATE', '背景音乐须为合法的本地音频文件。');
    // Any library-owned path must use the exact managed UUID filename. Main
    // separately authorizes external picker/preset sources before calling us.
    const inside = path.relative(dir, file);
    if (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside)) managedMusicPath(file);
    return file;
  }
  function managedMusicPath(file) {
    if (typeof file !== 'string' || path.dirname(file) !== path.join(dir, 'music') || !ID.test(path.basename(file, path.extname(file))) || !audioExtensions.includes(path.extname(file).toLowerCase())) throw fail('ASSET_UNAVAILABLE', '模板背景音乐受管路径无效，请重新选择。');
    return file;
  }
  function getTemplate(data, id) {
    if (typeof id !== 'string' || !ID.test(id)) throw fail('INVALID_TEMPLATE', '成套模板编号无效。');
    const item = data.templates.find(x => x?.id === id && !x.deleted);
    if (!item) throw fail('TEMPLATE_NOT_FOUND', '成套模板不存在或已删除。');
    return item;
  }
  function checkRevision(item, expectedRevision) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw fail('INVALID_TEMPLATE', '请提供有效的成套模板修订号。');
    if (item.revision !== expectedRevision) throw fail('REVISION_CONFLICT', '成套模板已被修改，请刷新后重试。');
  }
  function validateHashShape(hashes) {
    if (!plain(hashes) || Object.keys(hashes).length !== roles.length || roles.some(role => !Object.hasOwn(hashes, role) || !(hashes[role] === null || typeof hashes[role] === 'string' && hashPattern.test(hashes[role])))) throw fail('ASSET_UNAVAILABLE', '成套模板素材 hash 记录无效，请重新导入。');
  }
  async function resolveSettingsAssets(data, settings, expected, frozenMusicHash) {
    if (expected !== undefined) validateHashShape(expected);
    const all = Object.fromEntries(roles.map(role => [role, null])), hashes = emptyHashes();
    const ids = { logo: settings.cover.ipImageId, mask: settings.cover.maskImageId, font: settings.cover.customFontId, subtitleMask: settings.subtitle.maskImageId };
    for (const role of ['logo', 'mask', 'font', 'subtitleMask']) {
      const id = ids[role];
      if (!id) { if (expected && expected[role] !== null) throw fail('ASSET_UNAVAILABLE', '成套模板素材引用与 hash 不一致。'); continue; }
      const kind = role === 'font' ? 'fonts' : 'images', item = data[kind].find(x => x.id === id && !x.deleted);
      if (!item || role !== 'font' && item.category !== (role === 'logo' ? 'ip' : 'background')) throw fail('ASSET_UNAVAILABLE', '成套模板引用素材不存在、分类无效或已删除。');
      all[role] = await verifyRecord(kind, item, expected ? expected[role] : undefined); hashes[role] = all[role].hash;
    }
    if (settings.music.sourcePath) {
      const file = managedMusicPath(settings.music.sourcePath), actual = await hashFile(file);
      if (expected && expected.music !== actual || frozenMusicHash !== undefined && frozenMusicHash !== actual) throw fail('ASSET_UNAVAILABLE', '模板背景音乐 hash 不一致，请重新导入。');
      all.music = { name: path.basename(file), file, hash: actual }; hashes.music = actual;
    } else if (expected && expected.music !== null) throw fail('ASSET_UNAVAILABLE', '成套模板背景音乐引用与 hash 不一致。');
    // Every non-null reference was checked above, even when its switch is off.
    const active = { ...all };
    if (!isImageCoverMask(settings.cover.maskMode)) active.mask = null;
    if (settings.cover.titleFont !== 'custom') active.font = null;
    if (!settings.music.enabled) active.music = null;
    if (!settings.subtitle.enabled || !settings.subtitle.maskEnabled || settings.subtitle.maskMode !== 'image') active.subtitleMask = null;
    return { all, active, hashes };
  }
  async function resolveItem(data, item) {
    if (!plain(item) || !Number.isSafeInteger(item.revision) || item.revision < 1 || typeof item.name !== 'string' || !ID.test(item.id || '')) throw fail('INVALID_TEMPLATE', '成套模板记录无效。');
    validateHashShape(item.assetHashes);
    // maskColor was added after v2 snapshots shipped. Its absence is compatible;
    // reading an old snapshot must not mutate its settings or stored revision.
    if (TYPES.some(type => !plain(item.settings?.[type]) || Object.keys(defaults[type]).some(key => !(type === 'cover' && key === 'maskColor') && !Object.hasOwn(item.settings[type], key)))) throw fail('INVALID_TEMPLATE', '成套模板五项快照不完整，请编辑后重新保存。');
    let settings;
    try { settings = validateTemplateSettings(item.settings, data); }
    catch (error) { if (/引用|图片|字体/.test(error.message)) throw fail('ASSET_UNAVAILABLE', error.message); throw error; }
    const resolved = await resolveSettingsAssets(data, settings, item.assetHashes);
    return { item, assets: resolved.active };
  }
  async function templateView(data, item) {
    const missingAssets = [], invalidAssets = [];
    let previewUrl = '';
    try {
      const result = await resolveItem(data, item);
      if (result.assets.music) previewUrl = pathToFileURL(result.assets.music.file).href;
    } catch (error) {
      if (/缺失|不存在|已删除|ENOENT/.test(error.message)) missingAssets.push(error.message);
      else invalidAssets.push(error.message);
    }
    return { ...item, missingAssets, invalidAssets, previewUrl };
  }
  async function saveTemplate(input) {
    return serial(async () => {
      if (!plain(input) || Object.keys(input).some(key => !['id', 'expectedRevision', 'name', 'settings'].includes(key))) throw fail('INVALID_TEMPLATE', '成套模板包含不支持的字段。');
      const data = await read();
      let name; try { name = nameOf(input.name); } catch (error) { throw fail('INVALID_TEMPLATE', error.message); }
      const previous = input.id === undefined ? null : getTemplate(data, input.id);
      if (previous) checkRevision(previous, input.expectedRevision);
      else if (input.expectedRevision !== undefined) throw fail('INVALID_TEMPLATE', '新模板不能指定修订号。');
      try { checkUnique(data.templates, name, previous?.id); } catch (error) { throw fail('INVALID_TEMPLATE', error.message); }
      const settings = validateTemplateSettings(input.settings, data), created = [];
      let musicHash;
      try {
        if (settings.music.sourcePath) {
          const source = settings.music.sourcePath;
          const frozen = data.templates.filter(x => !x.deleted && x.settings?.music?.sourcePath === source);
          if (frozen.length) {
            managedMusicPath(source); const current = await hashFile(source);
            if (frozen.some(x => !hashPattern.test(x.assetHashes?.music || '') || x.assetHashes.music !== current)) throw fail('ASSET_UNAVAILABLE', '模板背景音乐 hash 不一致，请重新导入。');
            musicHash = current;
          } else {
            const musicDir = path.join(dir, 'music'); await fs.mkdir(musicDir, { recursive: true });
            const target = path.join(musicDir, randomUUID() + path.extname(source).toLowerCase());
            musicHash = await copyVerified(source, target); created.push(target); settings.music.sourcePath = target;
          }
        }
        const resolved = await resolveSettingsAssets(data, settings, undefined, musicHash);
        const now = new Date().toISOString();
        const item = { id: previous?.id || randomUUID(), name, revision: previous ? previous.revision + 1 : 1, settings, assetHashes: resolved.hashes, created: previous?.created || now, updated: now };
        if (previous) data.templates[data.templates.indexOf(previous)] = item; else data.templates.push(item);
        await write(data); return item;
      } catch (error) { await Promise.all(created.map(file => fs.rm(file, { force: true }).catch(() => {}))); throw error; }
    });
  }
  async function resolveTemplate(id) { return serial(async () => { const data = await read(); return resolveItem(data, getTemplate(data, id)); }); }
  async function removeTemplate(input) {
    return serial(async () => {
      if (!plain(input) || Object.keys(input).some(key => !['id', 'expectedRevision'].includes(key))) throw fail('INVALID_TEMPLATE', '删除成套模板参数无效。');
      const data = await read(), item = getTemplate(data, input.id); checkRevision(item, input.expectedRevision);
      item.deleted = true; item.updated = new Date().toISOString();
      if (data.defaultTemplateId === item.id) data.defaultTemplateId = null;
      await write(data); return { ok: true, defaultTemplateId: data.defaultTemplateId };
    });
  }
  async function setDefaultTemplate(id) {
    return serial(async () => { const data = await read(); if (id !== null) await resolveItem(data, getTemplate(data, id)); data.defaultTemplateId = id; await write(data); return { ok: true, defaultTemplateId: id }; });
  }
  async function ensureBuiltinPresets() {
    return serial(async () => {
      const data = await read();
      if (data.migrations.builtinPresetsV1 && data.migrations.builtinContrastCoverV1 && data.migrations.builtinMusicV2) return;
      const copied = [], now = new Date().toISOString();
      try {
        for (const preset of data.migrations.builtinPresetsV1 ? [] : presets) {
          // Respect existing names, including configurations the user deleted.
          if (data.configs.some(x => x.type === preset.type && x.name.normalize('NFKC').toLocaleLowerCase() === preset.name.normalize('NFKC').toLocaleLowerCase())) continue;
          const settings = { ...preset.settings };
          if (preset.musicFile) {
            const musicDir = path.join(dir, 'music');
            await fs.mkdir(musicDir, { recursive: true });
            const target = path.join(musicDir, `${randomUUID()}.wav`);
            await fs.copyFile(path.join(__dirname, 'assets', 'music', preset.musicFile), target, require('node:fs').constants.COPYFILE_EXCL);
            copied.push(target);
            settings.sourcePath = target;
          }
          data.configs.push({ id: randomUUID(), type: preset.type, name: preset.name, settings: validateConfig(preset.type, settings, data), created: now, updated: now });
        }
        if (!data.migrations.builtinContrastCoverV1) {
          for (const preset of contrastCoverPresets) {
            // Include deleted records in this check so a user's deletion stays effective.
            if (data.configs.some(item => item.id === preset.id || item.type === 'cover' && item.name.normalize('NFKC').toLocaleLowerCase() === preset.name.normalize('NFKC').toLocaleLowerCase())) continue;
            data.configs.push({id:preset.id,builtinKey:preset.builtinKey,type:'cover',name:preset.name,settings:validateConfig('cover',preset.settings,data),created:now,updated:now});
          }
          data.migrations.builtinContrastCoverV1 = { completed:now };
        }
        if (!data.migrations.builtinMusicV2) {
          const manifest = require('./assets/music/manifest-v2.json');
          for (const [index, track] of manifest.tracks.entries()) {
            const id = `cce00000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`;
            if (data.configs.some(item => item.id === id || item.type === 'music' && item.name === track.name)) continue;
            const source = path.join(__dirname, 'assets/music', track.file);
            if (path.basename(track.file) !== track.file || hashBytes(await fs.readFile(source)) !== track.sha256) throw new Error('内置音乐校验失败。');
            const musicDir = path.join(dir, 'music'); await fs.mkdir(musicDir, { recursive: true });
            const target = path.join(musicDir, `${randomUUID()}.wav`);
            await fs.copyFile(source, target, require('node:fs').constants.COPYFILE_EXCL); copied.push(target);
            const settings = validateConfig('music', { enabled:true, sourcePath:target, volume:.15, speed:1, fadeOut:1.5, category:track.category }, data);
            data.configs.push({id,type:'music',name:track.name,builtinKey:'music-v2-'+track.file,settings,created:now,updated:now});
          }
          data.migrations.builtinMusicV2 = { completed:now };
        }
        if (!data.migrations.builtinPresetsV1) data.migrations.builtinPresetsV1 = { completed: now };
        await write(data);
      } catch (error) {
        await Promise.all(copied.map(file => fs.rm(file, { force: true }).catch(() => {})));
        throw error;
      }
    });
  }
  async function list() {
    return serial(async () => {
      const data = await read();
      const viewRecord = async (kind, item) => {
        let missing = false, invalid = false;
        try { const file = recordPath(kind, item); missing = !await fs.lstat(file).then(s => s.isFile() && !s.isSymbolicLink()).catch(() => false); if (!missing) await verifyRecord(kind, item); }
        catch { invalid = true; }
        return { ...item, missing, invalid };
      };
      const images = await Promise.all(data.images.filter(x => !x.deleted).map(item => viewRecord('images', item)));
      const fonts = await Promise.all(data.fonts.filter(x => !x.deleted).map(item => viewRecord('fonts', item)));
      const templates = await Promise.all(data.templates.filter(x => !x.deleted).map(item => templateView(data, item)));
      const warnings = [...(Array.isArray(data.migrations.libraryV2?.warnings) ? data.migrations.libraryV2.warnings : [])];
      if (data.defaultTemplateId) { const item = templates.find(x => x.id === data.defaultTemplateId); if (!item || item.missingAssets.length || item.invalidAssets.length) warnings.push(`默认成套模板失效：${item ? [...item.missingAssets, ...item.invalidAssets].join('；') : '模板不存在或已删除'}。`); }
      return { version: data.version, configs: data.configs.filter(x => !x.deleted), images, fonts, templates, defaultTemplateId: data.defaultTemplateId, warnings };
    });
  }
  async function validateCoverPreview(settings) { return serial(async () => validateConfig('cover', settings, await read())); }
  async function saveConfig({ id, type, name, settings }) {
    return serial(async () => {
      const data = await read(); name = nameOf(name);
      const previous = id ? data.configs.find(x => x.id === idOf(id) && !x.deleted) : null;
      if (id && !previous) throw new Error('配置不存在或已删除。');
      if (previous && previous.type !== type) throw new Error('不能更改配置分类。');
      checkUnique(data.configs, name, id, type);
      settings = validateConfig(type, settings, data);
      const now = new Date().toISOString();
      const item = { id: previous?.id || randomUUID(), type, name, settings, created: previous?.created || now, updated: now };
      if (previous) data.configs[data.configs.indexOf(previous)] = item; else data.configs.push(item);
      await write(data); return item;
    });
  }
  async function removeConfig(id) {
    return serial(async () => { const data = await read(); const item = data.configs.find(x => x.id === idOf(id) && !x.deleted); if (!item) throw new Error('配置不存在或已删除。'); item.deleted = true; item.updated = new Date().toISOString(); await write(data); return { ok: true }; });
  }
  async function importImage({ name, category, bytes }) {
    return serial(async () => {
      const data = await read(); name = nameOf(name);
      if (!['background', 'ip'].includes(category) || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 20 * 1024 * 1024) throw new Error('图片分类或内容无效。');
      checkUnique(data.images, name);
      const id = randomUUID(), file = `${id}.png`, imageDir = path.join(dir, 'images');
      await fs.mkdir(imageDir, { recursive: true });
      await fs.writeFile(path.join(imageDir, file), bytes, { flag: 'wx' });
      const now = new Date().toISOString(), item = { id, name, category, file, sha256: hashBytes(bytes), created: now, updated: now };
      data.images.push(item);
      try { await write(data); } catch (e) { await fs.rm(path.join(imageDir, file), { force: true }).catch(() => {}); throw e; }
      return item;
    });
  }
  async function renameImage(id, name) {
    return serial(async () => { const data = await read(); const item = data.images.find(x => x.id === idOf(id) && !x.deleted); if (!item) throw new Error('图片不存在或已删除。'); name = nameOf(name); checkUnique(data.images, name, id); item.name = name; item.updated = new Date().toISOString(); await write(data); return item; });
  }
  async function removeImage(id) {
    return serial(async () => { const data = await read(); const item = data.images.find(x => x.id === idOf(id) && !x.deleted); if (!item) throw new Error('图片不存在或已删除。'); const uses = data.configs.filter(x => !x.deleted && imageRefs(x.settings || {}).includes(id)).map(x => x.name); uses.push(...data.templates.filter(x => !x.deleted && [...imageRefs(x.settings?.cover || {}), ...imageRefs(x.settings?.subtitle || {})].includes(id)).map(x => `成套模板“${x.name}”`)); if (uses.length) throw new Error(`图片正被以下配置引用：${uses.join('、')}。请先移除引用。`); item.deleted = true; item.updated = new Date().toISOString(); await write(data); return { ok: true }; });
  }
  async function imagePath(id) { return serial(async () => { const data = await read(); const item = data.images.find(x => x.id === idOf(id) && !x.deleted); if (!item) throw fail('ASSET_UNAVAILABLE', '图片不存在。'); return (await verifyRecord('images', item)).file; }); }
  async function importFont({ name, extension, bytes }) {
    return serial(async () => {
      const data = await read(); name = nameOf(name);
      if (!['ttf','otf'].includes(extension) || !Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > 20 * 1024 * 1024 || !['00010000','4f54544f','74727565'].includes(bytes.subarray(0, 4).toString('hex'))) throw new Error('字体文件无效。');
      checkUnique(data.fonts, name);
      const id = randomUUID(), file = `${id}.${extension}`, fontDir = path.join(dir, 'fonts');
      await fs.mkdir(fontDir, { recursive: true });
      await fs.writeFile(path.join(fontDir, file), bytes, { flag: 'wx' });
      const now = new Date().toISOString(), item = { id, name, file, sha256: hashBytes(bytes), created: now, updated: now };
      data.fonts.push(item);
      try { await write(data); } catch (error) { await fs.rm(path.join(fontDir, file), { force: true }).catch(() => {}); throw error; }
      return item;
    });
  }
  async function readFont(id) {
    return serial(async () => { const data = await read(); const item = data.fonts.find(x => x.id === idOf(id) && !x.deleted); if (!item) throw fail('ASSET_UNAVAILABLE', '字体不存在。'); return verifyRecord('fonts', item); });
  }
  async function removeFont(id) {
    return serial(async () => { const data = await read(); const item = data.fonts.find(x => x.id === idOf(id) && !x.deleted); if (!item) throw new Error('字体不存在。'); const uses = data.configs.filter(x => !x.deleted && x.type === 'cover' && x.settings.customFontId === id).map(x => x.name); uses.push(...data.templates.filter(x => !x.deleted && x.settings?.cover?.customFontId === id).map(x => `成套模板“${x.name}”`)); if (uses.length) throw new Error(`字体正被以下配置引用：${uses.join('、')}。`); item.deleted = true; item.updated = new Date().toISOString(); await write(data); return { ok: true }; });
  }
  async function migrateLegacy() {
    return serial(async () => {
      const data = await read(), warnings = [];
      for (const spec of [{ key: 'logo', category: 'ip', folder: 'logos' }, { key: 'mask', category: 'background', folder: 'masks' }]) {
        if (data.migrations[spec.key]) continue;
        let old;
        try { old = JSON.parse(await fs.readFile(path.join(root, `${spec.key}-settings.json`), 'utf8')); }
        catch (error) { if (error.code !== 'ENOENT') warnings.push(`旧${spec.key}设置无法读取，未迁移。`); continue; }
        if (!old.file) continue;
        if (typeof old.file !== 'string' || !/^[0-9a-f-]{36}\.png$/i.test(old.file)) { warnings.push(`旧${spec.key}素材路径无效，未迁移。`); continue; }
        const source = path.join(root, spec.folder, old.file);
        if (!await fs.stat(source).then(x => x.isFile()).catch(() => false)) { warnings.push(`旧${spec.key}素材文件缺失，未迁移。`); continue; }
        const id = randomUUID(), file = `${id}.png`, imageDir = path.join(dir, 'images');
        await fs.mkdir(imageDir, { recursive: true });
        let name = typeof old.name === 'string' ? old.name.trim().slice(0, 50) : '';
        if (!name || /[\x00-\x1f]/.test(name)) name = spec.key === 'logo' ? '原个人 IP 图片' : '原蒙版图片';
        const base = name; let suffix = 2;
        while (data.images.some(x => !x.deleted && x.name.normalize('NFKC').toLocaleLowerCase() === name.normalize('NFKC').toLocaleLowerCase())) name = `${base} (${suffix++})`;
        const sha256 = await copyVerified(source, path.join(imageDir, file));
        const now = new Date().toISOString();
        data.images.push({ id, name, category: spec.category, file, sha256, created: now, updated: now });
        data.migrations[spec.key] = { id, completed: now };
        try { await write(data); } catch (error) { await fs.rm(path.join(imageDir, file), { force: true }).catch(() => {}); throw error; }
      }
      if (!data.migrations.font) {
        let old;
        try { old = JSON.parse(await fs.readFile(path.join(root, 'cover-font-settings.json'), 'utf8')); }
        catch (error) { if (error.code !== 'ENOENT') warnings.push('旧字体设置无法读取，未迁移。'); }
        if (old?.file) {
          if (typeof old.file !== 'string' || !/^[0-9a-f-]{36}\.(ttf|otf)$/i.test(old.file)) warnings.push('旧字体路径无效，未迁移。');
          else {
            const bytes = await fs.readFile(path.join(root, 'cover-fonts', old.file)).catch(() => null);
            if (!bytes || bytes.length < 12 || bytes.length > 20 * 1024 * 1024 || !['00010000','4f54544f','74727565'].includes(bytes.subarray(0, 4).toString('hex'))) warnings.push('旧字体缺失或无效，未迁移。');
            else {
              const id = randomUUID(), file = `${id}${path.extname(old.file).toLowerCase()}`, fontDir = path.join(dir, 'fonts');
              await fs.mkdir(fontDir, { recursive: true });
              let name = typeof old.name === 'string' ? old.name.trim().slice(0, 50) : '';
              if (!name || /[\x00-\x1f]/.test(name)) name = '原自定义字体';
              const base = name; let suffix = 2;
              while (data.fonts.some(x => !x.deleted && x.name.normalize('NFKC').toLocaleLowerCase() === name.normalize('NFKC').toLocaleLowerCase())) name = `${base} (${suffix++})`;
              await fs.writeFile(path.join(fontDir, file), bytes, { flag: 'wx' });
              const now = new Date().toISOString();
              data.fonts.push({ id, name, file, sha256: hashBytes(bytes), created: now, updated: now });
              data.migrations.font = { id, completed: now };
              try { await write(data); } catch (error) { await fs.rm(path.join(fontDir, file), { force: true }).catch(() => {}); throw error; }
            }
          }
        }
      }
      return { warnings };
    });
  }
  return { list, ensureBuiltinPresets, validateCoverPreview, saveConfig, removeConfig, importImage, renameImage, removeImage, imagePath, importFont, readFont, removeFont, migrateLegacy, saveTemplate, removeTemplate, setDefaultTemplate, resolveTemplate };
}
module.exports = { createLibrary, templateDefaults };
