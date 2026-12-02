const fs = require('node:fs/promises');
const path = require('node:path');
const { hashFile } = require('./asset-integrity.cjs');
const { UUID } = require('./project-model.cjs');

const imagePattern = /^任务素材\/cover-image-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png$/i;
const invalid = message => Object.assign(new Error(message || '封面来源无效，请重新选择。'), { code: 'INVALID_COVER_SOURCE' });
function normalizeCoverSource(value, { legacySeconds = 0, allowToken = false } = {}) {
  if (value === undefined) value = { version: 1, kind: 'original', source_id: 'single-source', original_seconds: legacySeconds ?? 0, final_seconds: 0, image_ref: null, snapshot: {} };
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![1,2].includes(value.version) || !['original', 'final', 'image'].includes(value.kind) || value.version === 1 && value.source_id !== 'single-source'
    || value.version === 2 && (value.kind === 'original' ? !UUID.test(value.stage_id) || !UUID.test(value.source_id) : value.stage_id != null && !UUID.test(value.stage_id) || value.source_id != null && !UUID.test(value.source_id))
    || ![value.original_seconds, value.final_seconds].every(x => Number.isFinite(x) && x >= 0 && x <= Number.MAX_SAFE_INTEGER)
    || value.image_ref !== null && (typeof value.image_ref !== 'string' || !imagePattern.test(value.image_ref))
    || !value.snapshot || typeof value.snapshot !== 'object' || Array.isArray(value.snapshot)) throw invalid();
  if (Object.hasOwn(value, 'image_token') && (!allowToken || typeof value.image_token !== 'string' || !value.image_token)) throw invalid('封面图片授权无效，请重新选择。');
  if (value.kind === 'image' && !value.image_ref && !(allowToken && value.image_token)) throw invalid('封面图片引用缺失，请重新选择。');
  return { version: value.version, kind: value.kind, ...(value.version === 1 ? { source_id:'single-source' } : { stage_id:value.stage_id?.toLowerCase() ?? null, source_id:value.source_id?.toLowerCase() ?? null }), original_seconds: value.original_seconds, final_seconds: value.final_seconds, image_ref: value.image_ref,
    snapshot: Object.fromEntries(Object.entries(value.snapshot).filter(([key, v]) => ['name', 'sha256', 'task_id'].includes(key) ? typeof v === 'string' : ['size', 'mtimeMs'].includes(key) && Number.isFinite(v))), ...(allowToken && value.image_token ? { image_token: value.image_token } : {}) };
}
function originalSourceRelative(record, input) {
  const source = normalizeCoverSource(input);
  if (source.kind !== 'original') throw invalid();
  if (source.version === 1) {
    if (record.schemaVersion === 2) throw invalid('请明确选择封面所属阶段。');
    return record.source?.relative ?? null;
  }
  const stage = record.project?.stages?.find(item => item.id === source.stage_id);
  const original = record.sources?.find(item => item.id === source.source_id);
  if (!stage || !original || stage.source?.token !== source.source_id) throw invalid('封面阶段与原片不匹配，请重新选择。');
  if (source.original_seconds < stage.source.inSeconds || source.original_seconds > stage.source.outSeconds) throw invalid('封面时间不在所选阶段原片区间内。');
  return original.relative;
}
async function regularFile(file) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink()) throw invalid('封面来源不可用或包含链接，请重新选择。');
  return stat;
}
async function resolveCoverImage(folder, relative) {
  if (typeof relative !== 'string' || !imagePattern.test(relative)) throw invalid('封面图片引用无效。');
  const file = path.join(folder, ...relative.split('/'));
  const [root, real] = await Promise.all([fs.realpath(folder), fs.realpath(file)]);
  const inside = path.relative(root, real);
  if (!inside || inside.startsWith('..' + path.sep) || inside === '..' || path.isAbsolute(inside)) throw invalid('封面图片超出当前任务。');
  const assetDir = await fs.lstat(path.dirname(file));
  if (!assetDir.isDirectory() || assetDir.isSymbolicLink()) throw invalid('封面图片目录包含链接。');
  await regularFile(file); return file;
}
async function sourceFacts(file, kind, taskId) {
  const stat = await regularFile(file);
  return { name: path.basename(file), size: stat.size, mtimeMs: stat.mtimeMs,
    ...(kind === 'image' ? { sha256: await hashFile(file) } : {}), ...(kind === 'final' ? { task_id: taskId } : {}) };
}
function platformSource(row, settings = {}) {
  return normalizeCoverSource(Object.hasOwn(row, 'cover_source') ? row.cover_source : Object.hasOwn(row, 'frame_seconds') ? undefined : settings.coverSource,
    { legacySeconds: row.frame_seconds ?? 0 });
}
function canonicalPlatform(row, settings = {}) {
  const source = platformSource(row, settings);
  const { coverUrl, coverImage, sourceError, readOnly, ...persistent } = row;
  return { ...persistent, frame_seconds: source.original_seconds, cover_source: source };
}
module.exports = { normalizeCoverSource, originalSourceRelative, resolveCoverImage, regularFile, sourceFacts, platformSource, canonicalPlatform, invalid };
