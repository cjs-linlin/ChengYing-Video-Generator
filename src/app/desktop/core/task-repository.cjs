const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { validId } = require('../task-safety.cjs');
const { ordinaryDirectory, samePath } = require('./workspace-settings.cjs');
const { normalizeProject, UUID } = require('./project-model.cjs');
const { buildTimeline } = require('./timeline-plan.cjs');
const { productionSettings } = require('./output-spec.cjs');

const fail = (message, code) => Object.assign(new Error(message), { code });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const statuses = ['running', 'completed', 'cancelled', 'failed'];
const capabilities = kind => ({
  view: ['current', 'legacy', 'future'].includes(kind),
  edit: ['current', 'legacy'].includes(kind),
  export: ['current', 'legacy', 'future'].includes(kind),
  delete: ['current', 'legacy'].includes(kind),
  openFolder: ['current', 'legacy', 'future'].includes(kind),
});
function requireId(id) { if (!validId(id)) throw fail('任务编号无效。', 'INVALID_TASK_ID'); }
function fileParts(relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative)) throw fail('任务文件引用无效。', 'UNSAFE_FILE');
  const parts = relative.split(/[\\/]/);
  if (parts.some(x => !x || x === '.' || x === '..' || /[:\x00-\x1f]/.test(x))) throw fail('任务文件引用越界。', 'UNSAFE_FILE');
  return parts;
}
function createTaskRepository({ settings, userDataDir, io = fs }) {
  let index = new Map();
  const held = new Set();
  async function roots() {
    if (settings.rootStates) return settings.rootStates();
    const { knownArchiveRoots } = await settings.read();
    return Promise.all(knownArchiveRoots.map(async root => {
      try { await ordinaryDirectory(io, root); return { root, state: 'available' }; }
      catch (error) { return { root, state: 'unavailable', message: error.message }; }
    }));
  }
  async function safeFile(entry, relative) {
    const parts = fileParts(relative);
    await ordinaryDirectory(io, entry.root);
    let dir = path.join(entry.root, entry.id);
    if (!samePath(dir, entry.folder)) throw fail('任务路径不匹配。', 'UNSAFE_FILE');
    await ordinaryDirectory(io, dir);
    for (const part of parts.slice(0, -1)) { dir = path.join(dir, part); await ordinaryDirectory(io, dir); }
    const file = path.join(dir, parts.at(-1)), stat = await io.lstat(file);
    if (stat.isSymbolicLink() || !stat.isFile() || !samePath(file, await io.realpath(file))) throw fail('任务文件包含链接或异常类型。', 'UNSAFE_FILE');
    return file;
  }
  async function inspectEntry(root, id) {
    const folder = path.join(root, id);
    const make = (kind, data = {}, schemaVersion = null, warning) => ({ id, root, folder, kind, schemaVersion, data, capabilities: capabilities(kind), ...(warning ? { warning } : {}) });
    try { await ordinaryDirectory(io, folder); }
    catch (error) { if (error.code === 'ENOENT') return null; return make('corrupt', {}, null, error.message); }
    try {
      const found = [];
      for (const name of ['meta.json', 'task.json']) {
        try { await safeFile({ id, root, folder }, name); found.push(name); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      if (found.length !== 1) throw new Error(found.length ? '任务存在两份主记录，请核对。' : '缺少任务主记录。');
      const file = path.join(folder, found[0]);
      if ((await io.stat(file)).size > 2 * 1024 * 1024) throw new Error('任务记录过大。');
      const data = JSON.parse(await io.readFile(file, 'utf8'));
      if (!plain(data) || data.id !== id) throw new Error('任务记录与编号不匹配。');
      const versions = ['schemaVersion', 'version'].filter(k => Object.hasOwn(data, k)).map(k => data[k]);
      if (versions.some(v => !Number.isSafeInteger(v) || v < 1)) throw new Error('任务记录版本无效。');
      for (const value of [data.project?.version,data.timeline?.version,data.report?.version]) if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) throw new Error('任务内部版本无效。');
      const futureVersion = data.version > 1 || data.schemaVersion > (found[0] === 'meta.json' ? 3 : 1) || data.project?.version > 2 || data.timeline?.version > 2 || data.report?.version > 2;
      if (futureVersion) return make('future', { id, name: typeof data.name === 'string' ? data.name : id, created: typeof data.created === 'string' ? data.created : '', status: statuses.includes(data.status) ? data.status : 'unknown' }, Math.max(...versions), '此任务由较新版本创建，可查看已有产物。');
      if (!(statuses.includes(data.status) || found[0] === 'task.json' && data.status === 'interrupted') || data.settings !== undefined && !plain(data.settings) ||
          ['name', 'created'].some(key => data[key] !== undefined && typeof data[key] !== 'string')) throw new Error('无法识别任务状态或配置。');
      if (found[0] === 'task.json' && !versions.length) {
        if (![data.settings, data.report].some(plain) && ![data.inputVideo, data.created, data.name].some(x => typeof x === 'string' && x)) throw new Error('旧记录缺少可识别的任务字段。');
        if (['inputVideo', 'inputMusic'].some(key => data[key] != null && typeof data[key] !== 'string')) throw new Error('旧任务素材引用无效。');
        return make('legacy', data);
      }
      if (found[0] !== 'meta.json' || data.format !== 'studio-task' || ![1,2,3].includes(data.schemaVersion) || !plain(data.settings) || !plain(data.assets)) throw new Error('任务记录格式无效。');
      const sourceRows = data.schemaVersion === 1 ? [data.source] : data.sources;
      if (!Array.isArray(sourceRows) || !sourceRows.length || sourceRows.length > 100) throw new Error('归档原片记录无效。');
      const sourceIds = new Set();
      for (const source of sourceRows) {
        if (!plain(source)) throw new Error('归档原片记录无效。');
        const parts=fileParts(source.relative);
        if(parts.length!==2||parts[0]!=='原片'||typeof source.name!=='string'||!Number.isSafeInteger(source.size)||source.size<0||!/^[0-9a-f]{64}$/.test(source.sha256))throw new Error('归档原片记录无效。');
        if(data.schemaVersion>=2){if(!UUID.test(source.id)||sourceIds.has(source.id)||!new RegExp('^source-'+source.id+'\\.[a-z0-9]{1,10}$','i').test(parts[1]))throw new Error('原片编号无效。');sourceIds.add(source.id);}
      }
      if(data.schemaVersion>=2){
        const project=normalizeProject(data.project);
        if(project.version !== data.schemaVersion-1) throw new Error('任务与工程版本不一致。');
        if(data.schemaVersion===3) {
          if(['voiceVolume','outputResolution','outputFps','musicFadeOut'].some(key=>!Object.hasOwn(data.settings,key))) throw new Error('制作设置快照缺失。');
          productionSettings(data.settings);
        }
        if(project.stages.some(stage=>!sourceIds.has(stage.source.token)))throw new Error('阶段原片引用无效。');
        if(!Array.isArray(data.narration)||data.narration.length!==project.stages.length)throw new Error('阶段配音记录缺失。');
        const narrations={};
        for(const audio of data.narration){
          if(!plain(audio)||!project.stages.some(s=>s.id===audio.stageId)||narrations[audio.stageId]||!/^[a-f0-9]{64}$/.test(audio.key)||audio.sampleRate!==48000||!Number.isSafeInteger(audio.sampleCount)||audio.sampleCount<1)throw new Error('阶段配音记录无效。');
          for(const [role,ext]of Object.entries({raw:'mp3',pcm:'wav',events:'json',manifest:'json'})){
            const ref=audio[role+'Relative'];fileParts(ref);
            if(ref!==`任务素材/voice-${audio.stageId}.${role}.${ext}`||!/^[a-f0-9]{64}$/.test(audio.hashes?.[role]))throw new Error('阶段配音引用无效。');
          }
          narrations[audio.stageId]={key:audio.key,sampleRate:48000,sampleCount:audio.sampleCount,cues:[]};
        }
        const timeline=buildTimeline({project,narrations,fps:data.schemaVersion===3?data.settings.outputFps:30}),saved=data.timeline;
        if(saved?.version!==timeline.version||saved.sampleRate!==48000||saved.fps!==timeline.fps||saved.totalSamples!==timeline.totalSamples||saved.totalFrames!==timeline.totalFrames||!Array.isArray(saved.stages)||saved.stages.length!==timeline.stages.length||saved.stages.some((s,i)=>['id','key','sampleCount','startSample','endSample','startFrame','endFrame','speed'].some(key=>s[key]!==timeline.stages[i][key])))throw new Error('阶段时间线记录无效。');
        if(data.schemaVersion===3 && (!Array.isArray(saved.transitions) || saved.transitions.length!==timeline.transitions.length || saved.transitions.some((row,i)=>Object.keys(timeline.transitions[i]).some(key=>row?.[key]!==timeline.transitions[i][key])))) throw new Error('阶段转场记录无效。');
        if(data.report && data.report.version !== (data.schemaVersion===3?2:1)) throw new Error('任务与媒体报告版本不一致。');
      }
      for (const ref of Object.values(data.assets).filter(x => x !== null)) {
        const parts = fileParts(ref);
        if (parts.length !== 2 || parts[0] !== '任务素材') throw new Error('归档素材记录无效。');
      }
      const resolveOptional = async ref => {
        if (!ref) return null;
        try { return await safeFile({ id, root, folder }, ref); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
      };
      const inputVideos=data.schemaVersion>=2?Object.fromEntries(await Promise.all(data.sources.map(async source=>[source.id,await resolveOptional(source.relative)]))):null;
      return make('current', { ...data, inputVideo: data.schemaVersion>=2?inputVideos[data.project.stages[0].source.token]:await resolveOptional(data.source.relative), ...(inputVideos?{inputVideos}:{}), inputMusic: await resolveOptional(data.assets.music) }, data.schemaVersion);
    } catch (error) { return make('corrupt', {}, null, '任务记录异常：' + error.message); }
  }
  function merge(a, b) {
    if (!a) return b;
    return { id: b.id, root: null, folder: null, data: {}, kind: 'conflict', schemaVersion: null, capabilities: capabilities('conflict'), warning: '多个归档根含有相同任务编号，请核对。' };
  }
  async function list() {
    const next = new Map(), warnings = [];
    for (const { root, state, message } of await roots()) {
      if (state !== 'available') { if (state !== 'uninitialized') warnings.push({ root, code: 'ROOT_UNAVAILABLE', message }); continue; }
      let names;
      try { names = await io.readdir(root); }
      catch (error) { warnings.push({ root, code: 'ROOT_UNAVAILABLE', message: error.message }); continue; }
      for (const name of names) {
        if (name.startsWith('.studio-stage-')) { warnings.push({ root, code: 'ARCHIVE_STAGING', message: '归档目录内有进行中或待核对的临时副本。' }); continue; }
        if (!validId(name)) continue;
        const entry = await inspectEntry(root, name);
        if (entry) next.set(name, merge(next.get(name), entry));
      }
    }
    index = next;
    const items = Array.from(index.values(), ({ id, data, kind, capabilities, warning }) => ({
      id, name: typeof data.name === 'string' ? data.name : id, created: typeof data.created === 'string' ? data.created : '', status: data.status || 'unknown', kind, capabilities, ...(warning ? { warning } : {}),
    })).sort((a, b) => b.id.localeCompare(a.id));
    return { items, warnings };
  }
  async function locate(id) {
    requireId(id);
    let found;
    for (const item of await roots()) {
      if (item.state !== 'available') continue;
      const entry = await inspectEntry(item.root, id);
      if (entry) found = merge(found, entry);
    }
    if (!found) { index.delete(id); throw fail('任务不存在或所在归档目录不可用。', 'TASK_NOT_FOUND'); }
    index.set(id, found); return found;
  }
  function assertCapability(entry, action) {
    if (entry.capabilities[action] !== true) throw fail(entry.warning || '当前任务不支持此操作。', 'TASK_' + entry.kind.toUpperCase());
  }
  async function assertAvailableId(id) {
    try { await locate(id); } catch (err) { if (err.code === 'TASK_NOT_FOUND') return; throw err; }
    throw fail('任务编号已被占用。', 'TASK_EXISTS');
  }
  async function lockTask(id) {
    requireId(id);
    const base = path.join(userDataDir, 'task-locks'), dir = path.join(base, id);
    await io.mkdir(base, { recursive: true }); await ordinaryDirectory(io, base);
    try { await io.mkdir(dir); } catch (err) { if (['EEXIST', 'EPERM', 'EACCES'].includes(err.code)) throw fail('该任务正在由其他工作台处理，请稍后重试。', 'TASK_BUSY'); throw err; }
    held.add(id);
    return async () => { await io.rmdir(dir); held.delete(id); };
  }
  async function writeMeta(folder, record) {
    await ordinaryDirectory(io, folder);
    const temp = path.join(folder, '.meta-' + randomUUID() + '.tmp');
    const handle = await io.open(temp, 'wx');
    try {
      try { await handle.writeFile(JSON.stringify(record, null, 2), 'utf8'); } finally { await handle.close(); }
      await io.rename(temp, path.join(folder, 'meta.json'));
    } finally { await io.rm(temp, { force: true }); }
  }
  async function writeInitial(folder, record) {
    requireId(record.id);
    if (!held.has(record.id)) throw fail('缺少任务写入锁。', 'TASK_LOCK_REQUIRED');
    const root = path.dirname(folder);
    if (!path.basename(folder).startsWith('.studio-stage-') || !(await roots()).some(item => item.state === 'available' && samePath(item.root, root))) throw fail('初始记录只能写入已登记根内的本次临时归档。', 'UNSAFE_FILE');
    await ordinaryDirectory(io, folder);
    const marker = JSON.parse(await io.readFile(path.join(folder, '.studio-owner'), 'utf8'));
    if (marker.id !== record.id || !samePath(marker.root, root) || path.basename(folder) !== '.studio-stage-' + marker.token) throw fail('归档记录所有权不一致。', 'UNSAFE_FILE');
    await writeMeta(folder, record);
  }
  async function updateCurrent(id, patch) {
    const entry = await locate(id);
    if (entry.kind !== 'current') throw fail(entry.warning || '只可更新当前版本任务记录。', 'TASK_READ_ONLY');
    if (!held.has(id)) throw fail('缺少任务写入锁。', 'TASK_LOCK_REQUIRED');
    const { inputVideo, inputVideos, inputMusic, ...record } = entry.data;
    for (const key of Object.keys(patch)) {
      if (!['status', 'error', 'report', 'coverWarnings', 'coverCancelled', 'artifacts'].includes(key)) throw new Error('任务状态字段无效。');
      record[key] = patch[key];
    }
    await writeMeta(entry.folder, record);
  }
  return { list, locate, lockTask, assertCapability, safeFile, assertAvailableId, writeInitial, updateCurrent, forget: id => index.delete(id) };
}
module.exports = { createTaskRepository, fileParts };
