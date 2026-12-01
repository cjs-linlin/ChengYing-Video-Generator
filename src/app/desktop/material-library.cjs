const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { presets } = require('./builtin-presets.cjs');

const TYPES = ['voice', 'subtitle', 'music', 'cover'];
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const imageRefs = settings => [settings.maskImageId, settings.ipImageId, ...(settings.imageIds || [])].filter(Boolean);
const defaults = {
  voice: { voice: 'zh-CN-XiaoxiaoNeural', rate: 1 },
  subtitle: { enabled: true, font: 'Microsoft YaHei', size: 14, color: 'white', position: 'bottom', maskEnabled: true, maskMode: 'color', maskColor: '#000000', maskOpacity: 50, maskImageId: null },
  music: { enabled: false, sourcePath: null, volume: 0.1, speed: 1 },
  cover: { maskMode: 'white', maskOpacity: 50, maskImageId: null, ipImageId: null, logoPosition: 'right', logoSize: 22, titlePosition: 'middle', titleAlign: 'center', titleColor: '#161616', titleFont: 'Microsoft YaHei', customFontId: null, titleSize: 84, titleWeight: 'normal', titleOutline: true, titleEffect: 'plain' }
};
const empty = () => ({ version: 1, configs: [], images: [], fonts: [], migrations: {} });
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
  async function read() {
    let raw;
    try { raw = await fs.readFile(dbPath, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return empty(); throw e; }
    let data;
    try { data = JSON.parse(raw); } catch { throw new Error('素材库数据无法解析，请保留原文件并恢复备份。'); }
    if (data.version !== 1 || !Array.isArray(data.configs) || !Array.isArray(data.images) || !data.migrations || typeof data.migrations !== 'object') throw new Error('素材库版本或数据格式不受支持。');
    if (data.fonts === undefined) data.fonts = [];
    if (!Array.isArray(data.fonts)) throw new Error('素材库字体数据格式无效。');
    return data;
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
    if (type === 'voice') valid = typeof settings.voice === 'string' && /^zh-(CN|HK|TW)-[A-Za-z0-9-]+Neural$/.test(settings.voice) && num(settings.rate, .75, 1.5);
    if (type === 'subtitle') valid = typeof settings.enabled === 'boolean' && one(settings.font, ['Microsoft YaHei', 'SimHei', 'SimSun']) && one(settings.size, [12,14,17,20,24,28,32]) && one(settings.color, ['white', 'yellow']) && one(settings.position, ['low','bottom','raised','higher']) && typeof settings.maskEnabled === 'boolean' && one(settings.maskMode, ['color','image']) && color(settings.maskColor) && num(settings.maskOpacity, 0, 100) && (settings.maskImageId === null || ID.test(settings.maskImageId)) && (!settings.maskEnabled || settings.maskMode !== 'image' || !!settings.maskImageId);
    if (type === 'music') valid = typeof settings.enabled === 'boolean' && (settings.sourcePath === null || (typeof settings.sourcePath === 'string' && path.isAbsolute(settings.sourcePath) && settings.sourcePath.length <= 1024 && !settings.sourcePath.includes('\0'))) && (!settings.enabled || !!settings.sourcePath) && num(settings.volume, 0, .5) && num(settings.speed, .5, 4);
    if (type === 'cover') valid = one(settings.maskMode, ['white','custom']) && num(settings.maskOpacity, 0, 100) && (settings.maskImageId === null || ID.test(settings.maskImageId)) && (settings.ipImageId === null || ID.test(settings.ipImageId)) && (settings.maskMode !== 'custom' || !!settings.maskImageId) && one(settings.logoPosition, ['left','center','right']) && Number.isInteger(settings.logoSize) && num(settings.logoSize, 5, 50) && one(settings.titlePosition, ['top','middle','bottom']) && one(settings.titleAlign, ['left','center','right']) && color(settings.titleColor) && one(settings.titleFont, ['Microsoft YaHei','SimHei','SimSun','KaiTi','FangSong','LiSu','YouYuan','STCaiyun','STHupo','STLiti','STXinwei','STXingkai','custom']) && (settings.customFontId === null || data.fonts.some(x => x.id === settings.customFontId && !x.deleted)) && (settings.titleFont !== 'custom' || !!settings.customFontId) && Number.isInteger(settings.titleSize) && num(settings.titleSize, 48, 240) && one(settings.titleWeight, ['normal','bold']) && typeof settings.titleOutline === 'boolean' && one(settings.titleEffect, ['plain','shadow','stereo','double','gradient']);
    if (!valid) throw new Error('配置参数无效，请检查设置。');
    return JSON.parse(serialized);
  }
  async function ensureBuiltinPresets() {
    return serial(async () => {
      const data = await read();
      if (data.migrations.builtinPresetsV1) return;
      const copied = [], now = new Date().toISOString();
      try {
        for (const preset of presets) {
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
        data.migrations.builtinPresetsV1 = { completed: now };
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
      const images = await Promise.all(data.images.filter(x => !x.deleted).map(async item => ({ ...item, missing: !ID.test(item.id) || item.file !== `${item.id}.png` || !await fs.stat(path.join(dir, 'images', item.file)).then(s => s.isFile()).catch(() => false) })));
      const fonts = await Promise.all(data.fonts.filter(x => !x.deleted).map(async item => ({ ...item, missing: !ID.test(item.id) || !new RegExp(`^${item.id}\\.(ttf|otf)$`, 'i').test(item.file) || !await fs.stat(path.join(dir, 'fonts', item.file)).then(s => s.isFile()).catch(() => false) })));
      return { version: data.version, configs: data.configs.filter(x => !x.deleted), images, fonts };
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
      const now = new Date().toISOString(), item = { id, name, category, file, created: now, updated: now };
      data.images.push(item);
      try { await write(data); } catch (e) { await fs.rm(path.join(imageDir, file), { force: true }).catch(() => {}); throw e; }
      return item;
    });
  }
  async function renameImage(id, name) {
    return serial(async () => { const data = await read(); const item = data.images.find(x => x.id === idOf(id) && !x.deleted); if (!item) throw new Error('图片不存在或已删除。'); name = nameOf(name); checkUnique(data.images, name, id); item.name = name; item.updated = new Date().toISOString(); await write(data); return item; });
  }
  async function removeImage(id) {
    return serial(async () => { const data = await read(); const item = data.images.find(x => x.id === idOf(id) && !x.deleted); if (!item) throw new Error('图片不存在或已删除。'); const uses = data.configs.filter(x => !x.deleted && imageRefs(x.settings || {}).includes(id)); if (uses.length) throw new Error(`图片正被以下配置引用：${uses.map(x => x.name).join('、')}。请先移除引用。`); item.deleted = true; item.updated = new Date().toISOString(); await write(data); return { ok: true }; });
  }
  async function imagePath(id) { return serial(async () => { const data = await read(); const item = data.images.find(x => x.id === idOf(id) && !x.deleted); if (!item || item.file !== `${item.id}.png`) throw new Error('图片不存在。'); const file = path.join(dir, 'images', item.file); if (!await fs.stat(file).then(s => s.isFile()).catch(() => false)) throw new Error('图片文件缺失，请重新上传。'); return file; }); }
  async function importFont({ name, extension, bytes }) {
    return serial(async () => {
      const data = await read(); name = nameOf(name);
      if (!['ttf','otf'].includes(extension) || !Buffer.isBuffer(bytes) || bytes.length < 12 || bytes.length > 20 * 1024 * 1024 || !['00010000','4f54544f','74727565'].includes(bytes.subarray(0, 4).toString('hex'))) throw new Error('字体文件无效。');
      checkUnique(data.fonts, name);
      const id = randomUUID(), file = `${id}.${extension}`, fontDir = path.join(dir, 'fonts');
      await fs.mkdir(fontDir, { recursive: true });
      await fs.writeFile(path.join(fontDir, file), bytes, { flag: 'wx' });
      const now = new Date().toISOString(), item = { id, name, file, created: now, updated: now };
      data.fonts.push(item);
      try { await write(data); } catch (error) { await fs.rm(path.join(fontDir, file), { force: true }).catch(() => {}); throw error; }
      return item;
    });
  }
  async function readFont(id) {
    return serial(async () => { const data = await read(); const item = data.fonts.find(x => x.id === idOf(id) && !x.deleted); if (!item || !new RegExp(`^${id}\\.(ttf|otf)$`, 'i').test(item.file)) throw new Error('字体不存在。'); const file = path.join(dir, 'fonts', item.file); const bytes = await fs.readFile(file).catch(() => { throw new Error('字体文件缺失，请重新导入。'); }); return { name: item.name, bytes, file }; });
  }
  async function removeFont(id) {
    return serial(async () => { const data = await read(); const item = data.fonts.find(x => x.id === idOf(id) && !x.deleted); if (!item) throw new Error('字体不存在。'); const uses = data.configs.filter(x => !x.deleted && x.type === 'cover' && x.settings.customFontId === id); if (uses.length) throw new Error(`字体正被以下配置引用：${uses.map(x => x.name).join('、')}。`); item.deleted = true; item.updated = new Date().toISOString(); await write(data); return { ok: true }; });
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
        await fs.copyFile(source, path.join(imageDir, file));
        const now = new Date().toISOString();
        data.images.push({ id, name, category: spec.category, file, created: now, updated: now });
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
              data.fonts.push({ id, name, file, created: now, updated: now });
              data.migrations.font = { id, completed: now };
              try { await write(data); } catch (error) { await fs.rm(path.join(fontDir, file), { force: true }).catch(() => {}); throw error; }
            }
          }
        }
      }
      return { warnings };
    });
  }
  return { list, ensureBuiltinPresets, validateCoverPreview, saveConfig, removeConfig, importImage, renameImage, removeImage, imagePath, importFont, readFont, removeFont, migrateLegacy };
}
module.exports = { createLibrary };
