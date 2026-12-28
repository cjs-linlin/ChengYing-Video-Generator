'use strict';

// Owns only the current renderer's authorized sources and narration requests.
// Persisted project tokens are reauthorized when a task is reopened.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { normalizeProject, upgradeProject, narrationKey, canonicalNarrationRequest, requestKey } = require('./core/project-model.cjs');
const { validateArtifact } = require('./core/narration-service.cjs');
const { hashFile } = require('./core/asset-integrity.cjs');
const { buildTimeline } = require('./core/timeline-plan.cjs');
const { productionSettings } = require('./core/output-spec.cjs');
const { withTiming } = require('./core/performance-timing.cjs');
const {ordinaryDirectory,samePath}=require('./core/workspace-settings.cjs');
const SETTINGS = ['voice','rate','tts','voiceVolume','music','volume','musicSpeed','musicFadeOut','videoAspect','outputResolution','outputFps','subtitle','subtitleMask','subtitleMaskStyle','subtitleFont','subtitleSize','subtitleColor','subtitlePosition'];

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail = (message, code = 'INVALID_STAGE_REQUEST') => Object.assign(new Error(message), { code });
const clone = value => JSON.parse(JSON.stringify(value));

function createStageSession({ userDataDir, runtime, runner, narration, mediaUrl, sourceUrl = mediaUrl, revokeUrl, getEpoch, send }) {
  const sources = new Map(), requests = new Map(), adopted = new Map(), audioUrls = new Map();
  let current = null;
  function draftContent(request, owner) {
    const project = normalizeProject(request.project, {allowIncomplete:true,sources:sourceMap(owner)});
    const settings = productionSettings(Object.fromEntries(SETTINGS.filter(key=>request[key]!==undefined).map(key=>[key,request[key]])));
    const previewRevision = request.previewRevision ?? 1;
    if (!Number.isSafeInteger(previewRevision) || previewRevision < 1) throw fail('预览修订编号无效。');
    return {project,settings,previewRevision,signature:requestKey({project,settings,previewRevision})};
  }
  function sameSnapshot(snapshot) {
    return Boolean(current && current.owner===snapshot.owner && getEpoch()===snapshot.draftEpoch && current.signature===snapshot.signature);
  }
  const identity = request => ({ draftEpoch: request.draftEpoch, stageId: request.stageId,
    speechRevision: request.speechRevision, requestId: request.requestId });
  function checkEpoch(epoch) {
    if (!Number.isSafeInteger(epoch) || epoch !== getEpoch()) throw fail('当前稿件已切换，请重新操作。', 'STALE_DRAFT');
  }
  function sourceMap(owner, epoch = getEpoch()) {
    return Object.fromEntries([...sources].filter(([, item]) => item.owner === owner && item.epoch === epoch)
      .map(([token, item]) => [token, item]));
  }
  function publicSource(item) {
    return { token: item.token, name: item.name, url: item.url, size: item.size,
      duration: item.duration, width: item.width, height: item.height,
      displayWidth: item.displayWidth || item.width, displayHeight: item.displayHeight || item.height };
  }
  async function authorize(file, owner, epoch = getEpoch(), name) {
    if (!path.isAbsolute(file)) throw fail('原片路径无效。');
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0) throw fail('原片不是可读取的普通文件。', 'ASSET_UNAVAILABLE');
    const info = JSON.parse(await runner(runtime.backend('stage-media', ['--probe', file]), { timeoutMs: 30000 }));
    if (info.version !== 1 || !Number.isFinite(info.duration) || info.duration <= 0
      || !Number.isSafeInteger(info.width) || !Number.isSafeInteger(info.height)) throw fail('无法读取原片的有效画面时长。');
    const displayWidth = Number.isFinite(info.displayWidth) && info.displayWidth > 0 ? info.displayWidth : info.width;
    const displayHeight = Number.isFinite(info.displayHeight) && info.displayHeight > 0 ? info.displayHeight : info.height;
    const token = randomUUID(), url = sourceUrl(file);
    const item = { token, file, name: name || path.basename(file), url, size: stat.size,
      duration: info.duration, width: info.width, height: info.height, displayWidth, displayHeight, owner, epoch };
    sources.set(token, item); return publicSource(item);
  }
  function publicSources(owner) {
    return Object.fromEntries(Object.entries(sourceMap(owner)).map(([key, item]) => [key, publicSource(item)]));
  }
  function adopt(artifact, owner, epoch = getEpoch()) {
    adopted.set(artifact.key, { artifact, owner, epoch });
  }
  function describeArtifact(artifact) {
    if (!audioUrls.has(artifact.key)) audioUrls.set(artifact.key, mediaUrl(artifact.pcmPath));
    return { artifactToken: randomUUID(), key: artifact.key, audioUrl: audioUrls.get(artifact.key), sampleRate: artifact.sampleRate,
      sampleCount: artifact.sampleCount, splitPoints: artifact.splitPoints, cues: artifact.cues, cacheHit: true, status: 'ready' };
  }
  async function resolveArtifact(input, owner) {
    const key = narration.keyFor(input), saved = adopted.get(key);
    if (saved?.owner === owner && saved.epoch === getEpoch()) {
      try { return { ...await validateArtifact(saved.artifact, canonicalNarrationRequest(input)), cacheHit: true }; }
      catch { adopted.delete(key); }
    }
    return narration.resolve(key);
  }
  function resolveSources(project, owner) {
    const available = sourceMap(owner);
    normalizeProject(project, { allowIncomplete: true, sources: available });
    const used = new Set(project.stages.flatMap(stage => stage.source ? [stage.source.token] : []));
    return Object.fromEntries([...used].map(token => {
      if (!available[token]) throw fail('视频引用已失效，请重新选择。', 'ASSET_UNAVAILABLE');
      const { file, name, duration, width, height, displayWidth, displayHeight } = available[token];
      return [token, { token, file, name, duration, width, height, displayWidth: displayWidth || width, displayHeight: displayHeight || height }];
    }));
  }
  function keyForStage(stage, config) {
    if (!stage?.text?.trim()) return null;
    return narrationKey({ text: stage.text, voice: config.voice, rate: config.rate, tts: config.tts });
  }
  function stillCurrent(item) {
    if (getEpoch() !== item.epoch || !current || current.owner !== item.owner) return false;
    const stage = current.project.stages.find(row => row.id === item.stageId);
    try { return keyForStage(stage, current.config) === item.key; } catch { return false; }
  }
  function sync(request, owner) {
    checkEpoch(request?.draftEpoch);
    const content = draftContent(request,owner), {project,settings} = content;
    const config = { voice: request.voice, rate: request.rate, tts: request.tts };
    current = { ...content, owner, epoch: getEpoch(), draftEpoch:getEpoch(), project: clone(project), settings:clone(settings), config };
    for (const [id, item] of requests) {
      if (!stillCurrent(item)) { item.controller.abort(); requests.delete(id); }
    }
    return { ok: true };
  }
  async function prepare(request, owner) {
    checkEpoch(request?.draftEpoch);
    if (!uuid.test(request.stageId) || !uuid.test(request.requestId)
      || !Number.isSafeInteger(request.speechRevision) || request.speechRevision < 1) throw fail('阶段配音请求无效。');
    const key = narration.keyFor(request), stage = current?.project.stages.find(row => row.id === request.stageId);
    if (current?.owner !== owner || !stage || keyForStage(stage, current.config) !== key) throw fail('本段稿件已改变，请重试当前内容。', 'STALE_NARRATION');
    const previous = requests.get(request.stageId);
    if (previous?.owner === owner && previous.revision > request.speechRevision) throw fail('配音请求已过期。', 'STALE_NARRATION');
    previous?.controller.abort();
    const item = { owner, epoch: getEpoch(), stageId: request.stageId, revision: request.speechRevision,
      requestId: request.requestId, key, controller: new AbortController() };
    requests.set(request.stageId, item);
    const emit = status => {
      if (requests.get(item.stageId) === item && stillCurrent(item)) send(owner, 'narration-progress', { ...identity(request), key, status });
    };
    emit('queued');
    try {
      const artifact = await resolveArtifact(request, owner)
        || await narration.prepare(request, { signal: item.controller.signal, onProgress: value => emit(value?.status || 'preparing') });
      if (item.controller.signal.aborted || requests.get(item.stageId) !== item || !stillCurrent(item)) throw fail('本段稿件已改变，已忽略旧配音。', 'STALE_NARRATION');
      return { ...identity(request), ...describeArtifact(artifact), cacheHit: artifact.cacheHit };
    } finally { if (requests.get(item.stageId) === item) requests.delete(item.stageId); }
  }
  function cancel(request, owner) {
    checkEpoch(request?.draftEpoch);
    const item = requests.get(request.stageId);
    if (item?.owner === owner && (!request.requestId || request.requestId === item.requestId)) {
      item.controller.abort(); requests.delete(request.stageId);
    }
    return { ok: true };
  }
  async function resolveNarrations(project, config, owner = current?.owner) {
    const result = {};
    for (const stage of project.stages) {
      const key = keyForStage(stage, config);
      if (key) result[stage.id] = await resolveArtifact({ ...config, text: stage.text }, owner);
    }
    return result;
  }
  async function restore({ entry, repository, owner, epoch, script }) {
    const { data } = entry, warnings = [], remap = {}, restored = {}, narrationArtifacts = {};
    let project;
    const records = data.project ? data.sources : data.inputVideo ? [{ id: 'single-source', relative: data.source?.relative, file: data.inputVideo, name: data.source?.name }] : [];
    for (const source of records || []) {
      try {
        const file = source.relative ? await repository.safeFile(entry, source.relative) : source.file;
        if (source.sha256 && await hashFile(file) !== source.sha256) throw new Error('归档原片摘要不一致');
        const descriptor = await authorize(file, owner, epoch, source.name);
        remap[source.id] = descriptor.token; restored[descriptor.token] = descriptor;
      } catch { warnings.push(`原片“${source.name || '未命名'}”不可用，请重新选择。`); }
    }
    if (data.project) {
      project = upgradeProject(data.project, { allowIncomplete: true });
      project.stages = project.stages.map(stage => ({ ...stage,
        source: stage.source && remap[stage.source.token] ? { ...stage.source, token: remap[stage.source.token] } : null }));
      for (const row of data.narration || []) {
        const stage = project.stages.find(item => item.id === row.stageId);
        if (!stage) continue;
        try {
          const paths = {};
          for (const role of ['raw', 'pcm', 'events', 'manifest']) paths[role + 'Path'] = await repository.safeFile(entry, row[role + 'Relative']);
          narrationArtifacts[stage.id] = await validateArtifact({ key: row.key, ...paths },
            canonicalNarrationRequest({ text: stage.text, ...data.settings }));
        } catch { warnings.push(`阶段${project.stages.indexOf(stage) + 1}归档配音不可用，可单独重新生成。`); }
      }
    } else {
      const descriptor = Object.values(restored)[0];
      project = upgradeProject({ version: 1, showTags: false, tagPosition: 'left', stages: [{ id: randomUUID(), label: '', text: script,
        source: descriptor ? { token: descriptor.token, inSeconds: 0, outSeconds: descriptor.duration } : null }] },{allowIncomplete:true});
    }
    return { project, sources: restored, narrationArtifacts, remap, warnings };
  }
  async function timeline(request, owner) {
    sync(request, owner);
    const snapshot = current;
    const resolved = await resolveNarrations(snapshot.project, snapshot.config, owner);
    checkEpoch(request.draftEpoch);
    if (!sameSnapshot(snapshot)) throw fail('当前稿件已改变，请重新获取时间线。','STALE_DRAFT');
    if (snapshot.project.stages.some(row => !row.source || !resolved[row.id])) return { timeline: null };
    return { timeline: buildTimeline({ project: snapshot.project, narrations: resolved, fps:snapshot.project.version===2?snapshot.settings.outputFps:30 }) };
  }
  async function previewSnapshot(request,owner) {
    checkEpoch(request?.draftEpoch);
    const content = draftContent(request,owner);
    const state = current;
    if (!state || state.owner!==owner || state.signature!==content.signature) throw fail('预览内容已改变，请先同步当前稿件。','STALE_PREVIEW');
    const stamp = {owner,draftEpoch:getEpoch(),signature:state.signature};
    const isCurrent = ()=>sameSnapshot(stamp);
    const narrations={}, keys=state.project.stages.map(stage=>keyForStage(stage,state.config)).filter(Boolean);
    let release=narration.hold?.(keys)||(()=>{}), complete=true;
    try {
      for (const stage of state.project.stages) {
        const artifact=keyForStage(stage,state.config)?await resolveArtifact({...state.config,text:stage.text},owner):null;
        if (!artifact) {
          complete=false;
          if (request.mode!=='music') throw Object.assign(fail('本段配音尚未准备或已失效。','NARRATION_NOT_READY'),{stageId:stage.id});
        } else narrations[stage.id]=artifact;
        if (!isCurrent()) throw fail('当前稿件已改变，已忽略旧预览。','STALE_PREVIEW');
      }
      const boundary = request.leftStageId !== undefined || request.previewKind === 'publish';
      let sources={},timeline=null;
      if (boundary) {
        sources=resolveSources(state.project,owner);
        for (const source of Object.values(sources)) {
          const stat=await fs.lstat(source.file);
          if (!stat.isFile()||stat.isSymbolicLink()) throw fail('预览原片不可用。','ASSET_UNAVAILABLE');
          source.sha256=await hashFile(source.file);
        }
      }
      if (complete && state.project.stages.every(stage=>stage.source)) timeline=buildTimeline({project:state.project,narrations,fps:state.project.version===2?state.settings.outputFps:30});
      if (boundary && (!timeline || timeline.version!==2)) throw fail('边界预览需要完整的当前阶段工程。','INVALID_PREVIEW');
      if (!isCurrent()) throw fail('当前稿件已改变，已忽略旧预览。','STALE_PREVIEW');
      return {...stamp,previewRevision:state.previewRevision,project:clone(state.project),settings:clone(state.settings),sources,narrations:complete?narrations:{},timeline,
        assets:{musicPath:null,subtitleMaskPath:null},assetHashes:{music:null,subtitleMask:null},
        snapshotKey:requestKey({project:state.project,settings:state.settings,narrations:Object.entries(narrations).map(([id,a])=>({id,key:a.key,hashes:a.hashes,sampleCount:a.sampleCount})),sources}),isCurrent,release};
    } catch(error) {release();throw error;}
  }
  // Transport identity deliberately excludes overlays and live mix controls.
  // Existing render snapshots keep their stricter all-settings signature.
  function frontendSignature(state) {
    return requestKey({version:state.project.version,stages:state.project.stages.map(stage=>({id:stage.id,text:stage.text,source:stage.source,transition:stage.transition})),
      voice:state.settings.voice,rate:state.settings.rate,tts:state.settings.tts,outputFps:state.settings.outputFps,
      music:state.settings.music,musicSpeed:state.settings.musicSpeed});
  }
  async function frontendSnapshot(request,owner) {
    checkEpoch(request?.draftEpoch);
    const content=draftContent(request,owner),state=current,signature=frontendSignature(content),epoch=getEpoch();
    if(!state||state.owner!==owner||frontendSignature(state)!==signature)throw fail('前端预览内容已改变，请先同步当前稿件。','STALE_PREVIEW');
    const isCurrent=()=>getEpoch()===epoch&&current?.owner===owner&&frontendSignature(current)===signature;
    const project=clone(content.project);
    if(request.scope==='stage'){
      const selected=project.stages.find(stage=>stage.id===request.stageId);
      if(!selected)throw fail('试听阶段不存在。');
      // A stage audition has its own honest zero-based duration. Unfinished
      // neighbours cannot prevent listening to an already prepared stage.
      if(project.version===2)selected.transition={mode:'none',durationSeconds:.5};
      project.stages=[selected];
    }
    const keys=[...new Set(project.stages.map(stage=>keyForStage(stage,state.config)).filter(Boolean))];
    const release=narration.hold?.(keys)||(()=>{}),resolved=new Map(),narrations={},missingStageIds=[],available=sourceMap(owner),authorized={};
    try{
      for(const stage of project.stages){
        const key=keyForStage(stage,state.config);
        if(key&&!resolved.has(key))resolved.set(key,await resolveArtifact({...state.config,text:stage.text},owner));
        const artifact=key&&resolved.get(key);
        if(artifact)narrations[stage.id]=artifact;else missingStageIds.push(stage.id);
        if(!isCurrent())throw fail('前端预览内容已改变。','STALE_PREVIEW');
        if(stage.source&&!authorized[stage.source.token]){
          const item=available[stage.source.token];if(!item)throw fail('原片引用已失效。','ASSET_UNAVAILABLE');
          await ordinaryDirectory(fs,path.dirname(item.file));const stat=await fs.lstat(item.file);
          if(!stat.isFile()||stat.isSymbolicLink()||!samePath(item.file,await fs.realpath(item.file)))throw fail('预览原片不可用。','ASSET_UNAVAILABLE');
          authorized[item.token]={token:item.token,file:item.file,url:item.url,width:item.width,height:item.height,displayWidth:item.displayWidth || item.width,displayHeight:item.displayHeight || item.height,duration:item.duration};
        }
      }
      const timeline=!missingStageIds.length&&project.stages.every(stage=>stage.source)?buildTimeline({project,narrations,fps:project.version===2?content.settings.outputFps:30}):null;
      if(!isCurrent())throw fail('前端预览内容已改变。','STALE_PREVIEW');
      return {owner,draftEpoch:epoch,signature,previewRevision:request.previewRevision,project,settings:clone(content.settings),sources:authorized,narrations,missingStageIds,timeline,isCurrent,release,...(request.scope==='stage'?{durationBasis:'stage-preview'}:{})};
    }catch(error){release();throw error;}
  }
  function cancelAll() {
    for (const item of requests.values()) item.controller.abort();
    requests.clear();
  }
  async function retire(keepEpoch = getEpoch()) {
    cancelAll(); current = null;
    for (const [key, item] of adopted) if (item.epoch !== keepEpoch) adopted.delete(key);
    for (const [token, item] of sources) if (item.epoch !== keepEpoch) { revokeUrl?.(item.url); sources.delete(token); }
    for (const url of audioUrls.values()) revokeUrl?.(url);
    audioUrls.clear();
  }
  return { authorize:(...args)=>withTiming(userDataDir,'stage.authorize',{},()=>authorize(...args)), adopt, describeArtifact, resolveArtifact, publicSources, resolveSources, sync, prepare, cancel, cancelAll,
    timeline:(...args)=>withTiming(userDataDir,'stage.timeline',{},()=>timeline(...args)), resolveNarrations, restore, retire,
    previewSnapshot:(...args)=>withTiming(userDataDir,'stage.snapshot',{},()=>previewSnapshot(...args)),
    frontendSnapshot:(...args)=>withTiming(userDataDir,'stage.frontend-snapshot',{},()=>frontendSnapshot(...args)),sameSnapshot };
}

module.exports = { createStageSession };
