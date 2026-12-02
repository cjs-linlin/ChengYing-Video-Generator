const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const manifest = require('./assets/fonts/manifest.json');

const root = path.join(__dirname, 'assets', 'fonts');
const DEFAULT_COVER_FONT = manifest.defaultId;
const BUILTIN_COVER_FONTS = Object.freeze(manifest.fonts.map(font => Object.freeze({ ...font, builtin:true })));
const SYSTEM_COVER_FONT_IDS = Object.freeze(['Microsoft YaHei','SimHei','SimSun','KaiTi','FangSong','LiSu','YouYuan','STCaiyun','STHupo','STLiti','STXinwei','STXingkai']);
const COVER_FONT_IDS = Object.freeze([...BUILTIN_COVER_FONTS.map(font => font.id), ...SYSTEM_COVER_FONT_IDS, 'custom']);
const isBuiltinCoverFont = id => BUILTIN_COVER_FONTS.some(font => font.id === id);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function assetPath(relative) {
  if (typeof relative !== 'string' || !/^[a-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(relative)) throw new Error('内置字体文件引用无效。');
  return path.join(root,...relative.split('/'));
}
async function readBuiltinCoverFont(id) {
  const font = BUILTIN_COVER_FONTS.find(item => item.id === id);
  if (!font) throw new Error('内置标题字体不存在。');
  const file = assetPath(font.file), licenseFile = assetPath(font.licenseFile);
  for (const target of [path.dirname(file),file,licenseFile]) {
    const stat = await fs.lstat(target);
    if (stat.isSymbolicLink() || path.resolve(await fs.realpath(target)).toLowerCase() !== path.resolve(target).toLowerCase()) throw new Error('内置字体包含异常路径。');
  }
  const [bytes, licenseBytes] = await Promise.all([fs.readFile(file),fs.readFile(licenseFile)]);
  if (bytes.length !== font.size || digest(bytes) !== font.sha256 || digest(licenseBytes) !== font.licenseSha256) throw new Error('内置字体或许可文件校验失败，请恢复应用资源。');
  return { ...font, file, licenseFile, bytes };
}
async function listBuiltinCoverFonts({ withBytes = false } = {}) {
  if (withBytes) return Promise.all(BUILTIN_COVER_FONTS.map(font => readBuiltinCoverFont(font.id)));
  return BUILTIN_COVER_FONTS.map(font => ({ ...font }));
}
module.exports = { DEFAULT_COVER_FONT, BUILTIN_COVER_FONTS, SYSTEM_COVER_FONT_IDS, COVER_FONT_IDS, isBuiltinCoverFont, listBuiltinCoverFonts, readBuiltinCoverFont };
