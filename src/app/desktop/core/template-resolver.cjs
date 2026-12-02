const fs = require('node:fs/promises');
const path = require('node:path');
const { templateDefaults } = require('../material-library.cjs');
const { hashFile } = require('./asset-integrity.cjs');
const { selectionFromVoice, requireImplemented } = require('./tts-selection.cjs');
const { DEFAULT_COVER_MASK_COLOR } = require('./cover-mask.cjs');

const roles = ['logo', 'mask', 'font', 'music', 'subtitleMask'];
const emptyAssets = () => Object.fromEntries(roles.map(role => [role, null]));
const clone = value => JSON.parse(JSON.stringify(value));
function templateError(code, message) { return Object.assign(new Error(message), { code }); }

// Resolve a complete snapshot before the Electron adapter changes any selections.
function createTemplateResolver({ library, userDataDir, getVoices = () => ({ live: false, voices: [] }) }) {
  function voiceWarning(settings) {
    const selection = requireImplemented(selectionFromVoice(settings));
    if (selection.provider === 'connection') return '';
    const catalogue = getVoices();
    if (catalogue.live && !catalogue.voices.some(item => item.id === settings.voice)) throw templateError('INVALID_TEMPLATE', '模板音色已不可用，请编辑配音后重试。');
    return catalogue.live ? '' : '音色目录尚未在线确认，已保留模板音色；可稍后刷新或试听。';
  }
  async function prepareTemplate({ id, expectedRevision }) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) throw templateError('INVALID_TEMPLATE', '模板修订号无效，请刷新素材库。');
    const { item, assets } = await library.resolveTemplate(id);
    if (item.revision !== expectedRevision) throw templateError('REVISION_CONFLICT', '模板已更新，请刷新后重新套用。');
    const warning = voiceWarning(item.settings.voice);
    const settings = clone(item.settings);
    // Defaults belong to this detached editor draft, never to the saved snapshot.
    settings.cover.maskColor ??= DEFAULT_COVER_MASK_COLOR;
    return { settings, templateRef: { id: item.id, revision: item.revision, name: item.name },
      assets, assetHashes: Object.fromEntries(roles.map(role => [role, assets[role]?.hash || null])), warning };
  }
  async function legacyDefaults() {
    const settings = templateDefaults(), assets = emptyAssets();
    try {
      const data = await library.list();
      for (const spec of [
        { role: 'logo', folder: 'logos', settings: 'logo-settings.json', category: 'ip', name: '个人 IP 图片' },
        { role: 'mask', folder: 'masks', settings: 'mask-settings.json', category: 'background', name: '自定义蒙版' },
        { role: 'font', folder: 'cover-fonts', settings: 'cover-font-settings.json', name: '自定义字体' }
      ]) {
        let saved;
        try { saved = JSON.parse(await fs.readFile(path.join(userDataDir, spec.settings), 'utf8')); }
        catch (error) { if (error.code === 'ENOENT') continue; throw error; }
        if (!saved.file) continue;
        if (typeof saved.file !== 'string' || !(spec.role === 'font' ? /^[0-9a-f-]{36}\.(ttf|otf)$/i : /^[0-9a-f-]{36}\.png$/i).test(saved.file)) throw new Error(`${spec.name}记录无效`);
        const legacyFile = path.join(userDataDir, spec.folder, saved.file), hash = await hashFile(legacyFile);
        const known = (spec.role === 'font' ? data.fonts : data.images).find(item => !item.missing && item.sha256 === hash && (spec.role === 'font' || item.category === spec.category));
        let resolved;
        if (known) {
          const file = spec.role === 'font' ? (await library.readFont(known.id)).file : await library.imagePath(known.id);
          if (await hashFile(file) !== hash) throw new Error(`${spec.name}在读取期间发生变化`);
          resolved = { id: known.id, file, name: known.name, hash, ...(spec.category ? { category: spec.category } : {}) };
        } else resolved = { id: null, file: legacyFile, name: saved.name || spec.name, hash, ...(spec.category ? { category: spec.category } : {}) };
        if (spec.role === 'font') resolved.bytes = await fs.readFile(resolved.file);
        assets[spec.role] = resolved;
      }
      if (assets.mask) { settings.cover.maskMode = 'custom'; settings.cover.maskImageId = assets.mask.id; }
      if (assets.logo) settings.cover.ipImageId = assets.logo.id;
      if (assets.font) { settings.cover.titleFont = 'custom'; settings.cover.customFontId = assets.font.id; }
      return { settings, assets, templateRef: null, assetHashes: Object.fromEntries(roles.map(role => [role, assets[role]?.hash || null])), warning: '' };
    } catch (error) {
      return { settings: templateDefaults(), assets: emptyAssets(), templateRef: null, assetHashes: emptyAssets(), warning: `旧默认素材不可用，已使用基础配置：${error.message}` };
    }
  }
  async function prepareNewDraft() {
    const migration = await library.migrateLegacy();
    await library.ensureBuiltinPresets();
    const data = await library.list();
    let warning = '';
    if (data.defaultTemplateId) {
      const item = data.templates.find(item => item.id === data.defaultTemplateId);
      try {
        if (!item) throw new Error('默认模板已不存在');
        const prepared = await prepareTemplate({ id: item.id, expectedRevision: item.revision });
        prepared.warning = [...(migration.warnings || []), prepared.warning].filter(Boolean).join('；');
        return prepared;
      } catch (error) { warning = `默认模板不可用，已回到基础配置：${error.message}`; }
    }
    const fallback = await legacyDefaults();
    fallback.warning = [...(migration.warnings || []), warning, fallback.warning].filter(Boolean).join('；');
    return fallback;
  }
  return { prepareTemplate, prepareNewDraft };
}

module.exports = { createTemplateResolver, templateError, emptyAssets };
