const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createWorkspaceSettings, ordinaryDirectory } = require('./workspace-settings.cjs');
const { createTaskRepository } = require('./task-repository.cjs');
const { createArchiveService } = require('./archive-service.cjs');
const { runBackend, throwIfAborted, notify } = require('./backend-runner.cjs');
const { copyVerified, hashFile } = require('./asset-integrity.cjs');
const { requireImplemented } = require('./tts-selection.cjs');
const { normalizeCoverSource, resolveCoverImage, regularFile, sourceFacts, invalid } = require('./cover-source.cjs');

const platformNames = { xiaohongshu: '小红书', douyin: '抖音', shipinhao: '视频号' };
const coverDefaults = { frame_seconds: 0, mask_mode: 'white', mask_opacity: 50, logo_position: 'right', logo_size: 22, title_position: 'middle', title_color: '#161616', title_align: 'center', title_font: 'Microsoft YaHei', title_size: 84, title_weight: 'normal', title_outline: true, title_effect: 'plain' };
const fonts = ['Microsoft YaHei', 'SimHei', 'SimSun', 'KaiTi', 'FangSong', 'LiSu', 'YouYuan', 'STCaiyun', 'STHupo', 'STLiti', 'STXinwei', 'STXingkai', 'custom'];
const settingKeys = ['voice', 'rate', 'tts', 'subtitle', 'subtitleMask', 'subtitleMaskStyle', 'subtitleFont', 'subtitleSize', 'subtitleColor', 'subtitlePosition', 'music', 'volume', 'musicSpeed', 'videoAspect', 'coverTitle', 'coverStyle', 'platforms', 'coverSource', 'exportScript'];
const num = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const color = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const clone = value => JSON.parse(JSON.stringify(value));
const assetRoles = ['logo', 'mask', 'font', 'music', 'subtitleMask'];
const blankHashes = () => Object.fromEntries(assetRoles.map(role => [role, null]));
function captureTemplateRef(value) {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.id) || !Number.isSafeInteger(value.revision) || value.revision < 1 || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 60 || /[\x00-\x1f]/.test(value.name)) throw Object.assign(new Error('成套模板来源记录无效。'), { code: 'INVALID_TEMPLATE' });
  return { id: value.id, revision: value.revision, name: value.name };
}
function captureExpectedHashes(value) {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw Object.assign(new Error('素材 hash 记录无效。'), { code: 'ASSET_UNAVAILABLE' });
  const result = {};
  for (const role of assetRoles) if (Object.hasOwn(value, role)) {
    const hash = value[role];
    if (hash !== null && (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) throw Object.assign(new Error('素材 hash 记录无效。'), { code: 'ASSET_UNAVAILABLE' });
    result[role] = hash;
  }
  return result;
}

function taskAsset(folder, relative) {
  return typeof relative === 'string' && /^任务素材[\\/](logo|mask|font|music|subtitle-mask)\.[a-z0-9]+$/i.test(relative) ? path.join(folder, relative) : null;
}
function coverRow(input) {
  const row = { ...coverDefaults };
  for (const key of [...Object.keys(coverDefaults), 'cover_text']) if (input[key] !== undefined) row[key] = input[key];
  if (typeof row.cover_text !== 'string' || !row.cover_text.trim() || row.cover_text.length > 40 || !num(row.frame_seconds, 0, Number.MAX_SAFE_INTEGER) || !['white', 'custom'].includes(row.mask_mode) || !num(row.mask_opacity, 0, 100) || !['left', 'center', 'right'].includes(row.logo_position) || !Number.isInteger(row.logo_size) || !num(row.logo_size, 5, 50) || !['top', 'middle', 'bottom'].includes(row.title_position) || !color(row.title_color) || !['left', 'center', 'right'].includes(row.title_align) || !fonts.includes(row.title_font) || !Number.isInteger(row.title_size) || !num(row.title_size, 48, 240) || !['normal', 'bold'].includes(row.title_weight) || typeof row.title_outline !== 'boolean' || !['plain', 'shadow', 'stereo', 'double', 'gradient'].includes(row.title_effect)) throw new Error('封面参数无效，请检查标题、字体、蒙版和位置。');
  return row;
}

function projectFields(input, keys) {
  return Object.fromEntries(keys.filter(key => Object.hasOwn(input, key)).map(key => [key, input[key]]));
}
function mediaReport(raw) {
  const report = {};
  for (const key of ['source_seconds', 'voice_seconds', 'speed', 'width', 'height', 'subtitle_events', 'bgm_speed', 'output_seconds']) {
    if (Number.isFinite(raw?.[key]) || key === 'bgm_speed' && raw?.[key] === null) report[key] = raw[key];
  }
  if (typeof raw?.aspect === 'string') report.aspect = raw.aspect;
  if (Array.isArray(raw?.streams)) report.streams = raw.streams.filter(row => row && typeof row.type === 'string').map(row => ({
    type: row.type, ...(typeof row.duration === 'string' || Number.isFinite(row.duration) ? { duration: row.duration } : {}),
  }));
  return report;
}
function createTaskService({ taskRoot, userDataDir, runtime, runner = runBackend, settings, repository, archiveService }) {
  settings ??= createWorkspaceSettings({ userDataDir, defaultArchiveRoot: taskRoot });
  repository ??= createTaskRepository({ settings, userDataDir });
  archiveService ??= createArchiveService({ repository });
  const { lockTask } = repository;
  async function ensureDirectory(parent, name) {
    await ordinaryDirectory(fs, parent);
    const dir = path.join(parent, name); await fs.mkdir(dir, { recursive: true });
    const stat = await fs.lstat(dir); if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('任务输出目录包含链接或异常文件。');
    return dir;
  }
  async function freezeSource(entry, input, assets, expectedHash, owned) {
    const { folder, data } = entry;
    const source = normalizeCoverSource(input, { allowToken: true });
    let file;
    if (source.kind === 'image') {
      if (source.image_token) {
        if (typeof assets.coverImage !== 'string' || !path.isAbsolute(assets.coverImage) || path.extname(assets.coverImage).toLowerCase() !== '.png') throw invalid('封面图片授权已失效，请重新选择。');
        await regularFile(assets.coverImage); await ensureDirectory(folder, '任务素材');
        source.image_ref = `任务素材/cover-image-${randomUUID()}.png`;
        file = path.join(folder, ...source.image_ref.split('/')); owned.push(file);
        await copyVerified(assets.coverImage, file, expectedHash);
      } else file = await resolveCoverImage(folder, source.image_ref);
    } else file = source.kind === 'final' ? await repository.safeFile(entry, '成片/final.mp4') : data.inputVideo;
    source.snapshot = await sourceFacts(file, source.kind, data.id);
    delete source.image_token;
    return { source, file };
  }
  async function savePlatformLocked({ taskId, platform, row: inputRow, assets = {} }, options, frozenHashes) {
    throwIfAborted(options.signal);
    if (!Object.hasOwn(platformNames, platform)) throw new Error('平台无效。');
    const entry = await repository.locate(taskId);
    repository.assertCapability(entry, 'edit');
    const row = coverRow(inputRow), { folder, data } = entry;
    if (row.mask_mode === 'custom' && !assets.mask || row.title_font === 'custom' && !assets.font) throw new Error('封面素材缺失，请重新选择。');
    const platforms = await ensureDirectory(folder, '平台素材');
    const base = await ensureDirectory(platforms, platformNames[platform]);
    const metaPath = path.join(base, '编辑数据.json'), coverPath = path.join(base, '封面.jpg');
    let previous = {}, previousBytes;
    try { await repository.safeFile(entry, path.relative(folder, metaPath)); previousBytes = await fs.readFile(metaPath); previous = JSON.parse(previousBytes.toString('utf8')); if (!previous || typeof previous !== 'object' || Array.isArray(previous)) throw new Error('平台编辑数据无效。'); }
    catch (error) { if (error.code !== 'ENOENT') throw new Error(`平台编辑数据无法解析：${error.message}`); }
    // A valid request cannot overwrite a corrupt or future on-disk source.
    if (Object.hasOwn(previous, 'cover_source')) normalizeCoverSource(previous.cover_source);
    const requestedSource = Object.hasOwn(inputRow, 'cover_source') ? inputRow.cover_source : Object.hasOwn(previous, 'cover_source') ? previous.cover_source : Object.hasOwn(inputRow, 'frame_seconds') ? undefined : data.settings?.coverSource;
    const sourceInput = normalizeCoverSource(requestedSource, { legacySeconds: row.frame_seconds, allowToken: true });
    const assetDir = await ensureDirectory(base, '配置素材'), refs = {}, resolved = {};
    const owned = []; let committed = false;
    const stage = path.join(folder, `.cover-${randomUUID()}`);
    try {
      if (sourceInput.kind === 'image' && !sourceInput.image_token) {
        const known = [previous.cover_source, data.settings?.coverSource].find(item => item?.kind === 'image' && item.image_ref === sourceInput.image_ref);
        if (known?.snapshot?.sha256 && await hashFile(await resolveCoverImage(folder, sourceInput.image_ref)) !== known.snapshot.sha256) throw invalid('任务封面图片已变化，请重新选择。');
      }
      const background = await freezeSource(entry, sourceInput, assets, assets.coverImageHash, owned);
      for (const kind of ['logo', 'mask', 'font']) {
        const source = kind === 'mask' && row.mask_mode !== 'custom' || kind === 'font' && row.title_font !== 'custom' ? null : assets[kind];
        refs[kind] = null; resolved[kind] = null;
        if (!source) continue;
        const ext = path.extname(source).toLowerCase();
        if (!(kind === 'font' ? ['.ttf', '.otf'] : ['.png']).includes(ext) || !await fs.stat(source).then(x => x.isFile()).catch(() => false)) throw new Error(`封面 ${kind} 素材缺失或格式无效。`);
        refs[kind] = randomUUID() + ext; resolved[kind] = path.join(assetDir, refs[kind]);
        owned.push(resolved[kind]);
        await copyVerified(source, resolved[kind], frozenHashes ? frozenHashes[kind] : undefined);
      }
      const effective = { ...(entry.kind === 'legacy' ? previous : {}), ...row, frame_seconds: background.source.original_seconds, cover_source: background.source, asset_snapshot: refs };
      for (const key of ['coverUrl', 'coverImage', 'sourceError', 'readOnly', 'image_token']) delete effective[key];
      await fs.mkdir(stage);
      const args = [background.source.kind === 'image' ? '--image' : '--video', background.file, '--folder', stage];
      for (const [kind, flag] of [['logo', '--logo'], ['mask', '--mask'], ['font', '--font-file']]) if (resolved[kind]) args.push(flag, resolved[kind]);
      await runner(runtime.backend('platform', args), { ...options, input: { platform, data: effective } });
      throwIfAborted(options.signal);
      const stagedBase = path.join(stage, '平台素材', platformNames[platform]);
      const newCover = path.join(stagedBase, '封面.jpg'), newMeta = path.join(stagedBase, '编辑数据.json');
      if (!(await fs.stat(newCover)).size) throw new Error('后台未生成有效封面。');
      const generated = JSON.parse(await fs.readFile(newMeta, 'utf8'));
      if (!generated || typeof generated !== 'object' || Array.isArray(generated)) throw new Error('后台未生成有效封面记录。');
      // Persist our canonical facts rather than trusting backend schema additions.
      await fs.writeFile(newMeta, JSON.stringify(effective, null, 2), 'utf8');
      const oldCover = await repository.safeFile(entry, path.relative(folder, coverPath)).then(file => fs.readFile(file)).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      const backup = path.join(stage, 'previous.jpg'); if (oldCover) await fs.writeFile(backup, oldCover);
      throwIfAborted(options.signal);
      let replacedMeta = false;
      const priorMeta = path.join(stage, 'previous.json');
      if (previousBytes) await fs.writeFile(priorMeta, previousBytes);
      await fs.rename(newCover, coverPath);
      try {
        await fs.rename(newMeta, metaPath); replacedMeta = true;
        if (entry.kind === 'current' && !data.artifacts?.covers?.[platform]) {
          const prefix = '平台素材/' + platformNames[platform] + '/';
          const covers = { ...data.artifacts?.covers, [platform]: { image: prefix + '封面.jpg', editing: prefix + '编辑数据.json' } };
          await repository.updateCurrent(taskId, { artifacts: { ...data.artifacts, covers } });
        }
      } catch (error) {
        if (replacedMeta) { if (previousBytes) await fs.rename(priorMeta, metaPath); else await fs.rm(metaPath, { force: true }); }
        if (oldCover) await fs.rename(backup, coverPath); else await fs.rm(coverPath, { force: true });
        throw error;
      }
      committed = true;
      return { coverPath, row: effective, coverImagePath: background.source.kind === 'image' ? background.file : null };
    } finally {
      await fs.rm(stage, { recursive: true, force: true }).catch(() => {});
      if (!committed) await Promise.all(owned.map(file => fs.rm(file, { force: true }).catch(() => {})));
    }
  }
  async function savePlatform(input, options = {}) {
    const request = clone(input), release = await lockTask(request.taskId);
    try { return await savePlatformLocked(request, options); } finally { await release().catch(() => {}); }
  }
  function validate(input) {
    const s = input.settings, a = input.assets;
    s.coverSource = normalizeCoverSource(s.coverSource, { legacySeconds: s.coverStyle?.frame_seconds ?? 0, allowToken: true });
    if (s.coverSource.kind === 'final') throw invalid('生成前只能选择原片画面或上传图片。');
    if (s.exportScript !== undefined && typeof s.exportScript !== 'boolean') throw new Error('口播稿导出设置无效。');
    if (!input.sourceVideo || !path.isAbsolute(input.sourceVideo) || typeof input.script !== 'string' || !input.script.trim() || input.script.length > 30000) throw new Error('请选择视频并输入不超过 30000 字的口播稿。');
    if (!s || typeof s !== 'object' || !Array.isArray(s.platforms) || s.platforms.some(x => typeof x !== 'string' || !Object.hasOwn(platformNames, x)) || typeof s.coverTitle !== 'string' || s.coverTitle.length > 40 || s.platforms.length && !s.coverTitle.trim()) throw new Error('请选择平台并填写不超过 40 字的封面标题。');
    if (typeof s.voice !== 'string' || !/^zh-(CN|HK|TW)-[A-Za-z0-9-]+Neural$/.test(s.voice) || !num(s.rate, .75, 1.5) || !['9:16', '16:9', '4:3', '1:1', '3:4'].includes(s.videoAspect) || typeof s.subtitle !== 'boolean' || typeof s.subtitleMask !== 'boolean' || typeof s.music !== 'boolean' || !num(s.volume, 0, .5) || !num(s.musicSpeed, .5, 4) || s.music && !input.sourceMusic || !['Microsoft YaHei', 'SimHei', 'SimSun'].includes(s.subtitleFont) || ![12, 14, 17, 20, 24, 28, 32].includes(s.subtitleSize) || !['white', 'yellow'].includes(s.subtitleColor) || !['low', 'bottom', 'raised', 'higher'].includes(s.subtitlePosition)) throw new Error('生成参数无效。');
    const mask = s.subtitleMaskStyle;
    if (mask != null && (!['color', 'image'].includes(mask.mode) || !color(mask.color) || !num(mask.opacity, 0, 100) || s.subtitle && s.subtitleMask && mask.mode === 'image' && !a.subtitleMask)) throw new Error('字幕蒙版设置无效或图片未选择。');
    if (s.platforms.length) { const row = coverRow({ ...s.coverStyle, cover_text: s.coverTitle }); if (row.mask_mode === 'custom' && !a.mask || row.title_font === 'custom' && !a.font) throw new Error('封面素材缺失，请重新选择。'); }
  }
  async function runTask(input, options = {}) {
    const request = { sourceVideo: input.sourceVideo, sourceMusic: input.sourceMusic || null, script: input.script, settings: clone(input.settings || {}), assets: Object.fromEntries([...assetRoles, 'coverImage', 'coverImageHash'].filter(role => input.assets?.[role] !== undefined).map(role => [role, input.assets[role]])), templateRef: captureTemplateRef(input.templateRef), expectedAssetHashes: captureExpectedHashes(input.expectedAssetHashes) };
    request.settings = Object.fromEntries(settingKeys.filter(key => request.settings[key] !== undefined).map(key => [key, request.settings[key]]));
    const selection = requireImplemented(request.settings.tts);
    if (request.settings.tts !== undefined) request.settings.tts = selection;
    validate(request); throwIfAborted(options.signal);
    const s = request.settings, sourceAssets = request.assets;
    if (s.coverStyle) {
      const style = coverRow({ ...s.coverStyle, cover_text: s.coverTitle?.trim() || '封面' });
      s.coverStyle = projectFields(style, Object.keys(coverDefaults));
    }
    if (s.subtitleMaskStyle) s.subtitleMaskStyle = projectFields(s.subtitleMaskStyle, ['mode', 'color', 'opacity']);
    const id = options.taskId || new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8);
    const jobId = options.jobId || randomUUID();
    let release, folder, mediaComplete = false, lastProgress;
    const publish = event => { lastProgress = event; notify(options.onArchiveProgress, event); };
    publish({ jobId, taskId: id, phase: 'preparing', copiedBytes: 0, totalBytes: 0, currentFile: '' });
    try {
      const root = options.root || (await settings.read()).archiveRoot;
      release = await lockTask(id);
      await settings.ensureArchiveRoot(root);
      throwIfAborted(options.signal);
      const hasCover = s.platforms.length > 0;
      const ext = path.extname(request.sourceVideo).toLowerCase();
      if (!/^\.[a-z0-9]{1,10}$/.test(ext)) throw new Error('原片文件扩展名无效。');
      const files = [{ role: 'source', source: request.sourceVideo, relative: '原片/source' + ext }];
      const selected = {
        logo: hasCover && sourceAssets.logo,
        mask: hasCover && s.coverStyle?.mask_mode === 'custom' && sourceAssets.mask,
        font: hasCover && s.coverStyle?.title_font === 'custom' && sourceAssets.font,
        music: s.music && request.sourceMusic,
        subtitleMask: s.subtitle && s.subtitleMask && s.subtitleMaskStyle?.mode === 'image' && sourceAssets.subtitleMask,
        coverImage: s.coverSource.kind === 'image' && sourceAssets.coverImage,
      };
      if (s.coverSource.kind === 'image' && !selected.coverImage) throw invalid('封面图片授权已失效。');
      for (const [role, source] of Object.entries(selected)) {
        if (!source) continue;
        const extension = path.extname(source).toLowerCase();
        const allowed = role === 'font' ? ['.ttf', '.otf'] : role === 'music' ? ['.mp3', '.wav', '.m4a', '.aac', '.ogg'] : ['.png'];
        if (!allowed.includes(extension)) throw Object.assign(new Error('素材文件格式无效：' + role), { code: 'ASSET_UNAVAILABLE' });
        const base = role === 'coverImage' ? 'cover-image-' + randomUUID() : role === 'subtitleMask' ? 'subtitle-mask' : role;
        files.push({ role, source, relative: '任务素材/' + base + extension, expectedSha256: role === 'coverImage' ? sourceAssets.coverImageHash : request.expectedAssetHashes[role] });
      }
      const committed = await archiveService.prepareAndCommit({ id, jobId, root, files, script: request.script,
        buildRecord(facts) {
          const assets = Object.fromEntries(assetRoles.map(role => [role, null])), assetHashes = blankHashes();
          const source = projectFields(facts.find(f => f.role === 'source'), ['name', 'size', 'sha256', 'relative']);
          for (const fact of facts.filter(f => f.role !== 'source')) {
            assets[fact.role] = fact.relative;
            if (fact.role !== 'coverImage') assetHashes[fact.role] = fact.sha256;
          }
          const background = s.coverSource.kind === 'image' ? facts.find(f => f.role === 'coverImage') : source;
          delete s.coverSource.image_token;
          s.coverSource.image_ref = s.coverSource.kind === 'image' ? background.relative : null;
          s.coverSource.snapshot = projectFields(background, ['name', 'size', 'sha256']);
          return { format: 'studio-task', schemaVersion: 1, id, created: new Date().toISOString(), status: 'running', ownerPid: process.pid,
            name: request.script.trim().slice(0, 32), templateRef: request.templateRef, settings: s, assets, assetHashes, source, artifacts: { script: '口播稿.txt' } };
        },
      }, { signal: options.signal, onProgress: publish });
      folder = committed.folder;
      const entry = await repository.locate(id); repository.assertCapability(entry, 'edit');
      const { assets, assetHashes: hashes } = entry.data;
      const textFile = await repository.safeFile(entry, '口播稿.txt');
      publish({ ...lastProgress, phase: 'rendering', currentFile: '' });
      const output = path.join(folder, '成片');
      try { await ordinaryDirectory(fs, output); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const args = ['--video', entry.data.inputVideo, '--text', textFile, '--output', output, '--provider', 'edge', '--voice', s.voice, '--rate', String(s.rate), '--aspect', s.videoAspect];
      if (!s.subtitle) args.push('--no-subtitle'); if (!s.subtitleMask) args.push('--no-subtitle-mask');
      if (s.subtitleMaskStyle) {
        const mask = s.subtitleMaskStyle;
        args.push('--subtitle-mask-mode', mask.mode, '--subtitle-mask-color', mask.color, '--subtitle-mask-opacity', String(mask.opacity));
        if (assets.subtitleMask) args.push('--subtitle-mask-image', await repository.safeFile(entry, assets.subtitleMask));
      }
      args.push('--subtitle-font', s.subtitleFont, '--subtitle-size', String(s.subtitleSize), '--subtitle-color', s.subtitleColor, '--subtitle-position', s.subtitlePosition);
      if (s.music && !entry.data.inputMusic) throw new Error('归档背景音乐缺失。');
      if (s.music) args.push('--bgm', entry.data.inputMusic, '--bgm-volume', String(s.volume), '--bgm-speed', String(s.musicSpeed));
      throwIfAborted(options.signal);
      if (!entry.data.inputVideo) throw new Error('归档原片缺失，请检查任务文件夹。');
      const report = mediaReport(JSON.parse(await runner(runtime.backend('media', args), options)));
      const videoPath = await repository.safeFile(entry, '成片/final.mp4');
      if (!report || !num(report.output_seconds, Number.MIN_VALUE, Number.MAX_VALUE) || !(await fs.stat(videoPath)).size) throw new Error('后台未生成有效视频或报告。');
      const artifacts = { script: '口播稿.txt', video: '成片/final.mp4' };
      for (const [key, name] of Object.entries({ report: 'report.json', voice: 'voice.mp3', subtitle: 'subtitle.srt', events: 'voice.events.json' })) {
        try { await repository.safeFile(entry, '成片/' + name); artifacts[key] = '成片/' + name; } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      await repository.updateCurrent(id, { status: 'completed', report, artifacts }); mediaComplete = true;
      const coverResults = {}, coverWarnings = []; let coverCancelled = false;
      for (const platform of [...new Set(s.platforms)]) {
        if (options.signal?.aborted) { coverCancelled = true; coverWarnings.push('封面制作已取消，成片和已保存封面保留。'); break; }
        notify(options.onProgress, `正在生成${platformNames[platform]}封面…`);
        try {
          coverResults[platform] = await savePlatformLocked({ taskId: id, platform, row: { ...s.coverStyle, cover_text: s.coverTitle, cover_source: s.coverSource }, assets: { logo: taskAsset(folder, assets.logo), mask: taskAsset(folder, assets.mask), font: taskAsset(folder, assets.font) } }, options, hashes);
        } catch (error) {
          if (options.signal?.aborted || error.name === 'AbortError') { coverCancelled = true; coverWarnings.push('封面制作已取消，成片和已保存封面保留。'); break; }
          coverWarnings.push(`${platformNames[platform]}：${error.message}`);
        }
      }
      try { await repository.updateCurrent(id, { coverWarnings, coverCancelled }); } catch (error) { coverWarnings.push(`封面状态未能保存：${error.message}`); }
      return { id, jobId, folder, report, videoPath, assets, assetHashes: hashes, coverResults, coverWarnings, coverCancelled, coverSource: s.coverSource };
    } catch (error) {
      if (folder && !mediaComplete) {
        const status = options.signal?.aborted || error.name === 'AbortError' ? 'cancelled' : 'failed';
        await repository.updateCurrent(id, { status, error: error.message }).catch(() => {});
      }
      throw Object.assign(error, { jobId, id, committed: Boolean(folder) });
    } finally { if (release) await release().catch(() => {}); }
  }
  return { runTask, savePlatform, lockTask, retryCleanup: archiveService.retryCleanup };
}

module.exports = { createTaskService, taskAsset };
