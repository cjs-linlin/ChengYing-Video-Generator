const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createWorkspaceSettings, ordinaryDirectory } = require('./workspace-settings.cjs');
const { createTaskRepository } = require('./task-repository.cjs');
const { createArchiveService } = require('./archive-service.cjs');
const { runBackend, throwIfAborted, notify } = require('./backend-runner.cjs');
const { copyVerified, hashFile } = require('./asset-integrity.cjs');
const { requireImplemented, normalizeVoiceSettings } = require('./tts-selection.cjs');
const { regularFile } = require('./cover-source.cjs');
const { normalizeProject, upgradeProject, normalizeText, canonicalNarrationRequest, UUID, projectError } = require('./project-model.cjs');
const { buildTimeline } = require('./timeline-plan.cjs');
const { productionSettings, outputSpec } = require('./output-spec.cjs');
const { createNarrationService, validateArtifact, wavFacts } = require('./narration-service.cjs');
const { withTiming, timed } = require('./performance-timing.cjs');

const settingKeys = ['voice', 'rate', 'tts', 'subtitle', 'subtitleMask', 'subtitleMaskStyle', 'subtitleFont', 'subtitleSize', 'subtitleColor', 'subtitlePosition', 'music', 'volume', 'musicSpeed', 'musicFadeOut', 'voiceVolume', 'outputResolution', 'outputFps', 'videoAspect', 'exportScript'];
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

function projectFields(input, keys) {
  return Object.fromEntries(keys.filter(key => Object.hasOwn(input, key)).map(key => [key, input[key]]));
}
function mediaReport(raw) {
  const report = {};
  for (const key of ['source_seconds', 'voice_seconds', 'speed', 'width', 'height', 'subtitle_events', 'bgm_speed', 'output_seconds']) {
    if (Number.isFinite(raw?.[key]) || key === 'bgm_speed' && raw?.[key] === null) report[key] = raw[key];
  }
  if (raw?.bgm_fade_out_seconds === null) report.bgm_fade_out_seconds = null;
  if (typeof raw?.aspect === 'string') report.aspect = raw.aspect;
  if (Array.isArray(raw?.streams)) report.streams = raw.streams.filter(row => row && typeof row.type === 'string').map(row => ({
    type: row.type, ...(typeof row.duration === 'string' || Number.isFinite(row.duration) ? { duration: row.duration } : {}),
  }));
  for (const key of ['version','sample_rate','total_samples','total_frames','fps','subtitle_end_sample','video_frame_count','video_end_seconds','audio_presented_end_seconds','audio_decoded_sample_count','pcm_end_seconds','tail_error_seconds','mix_version','mix_sample_count','voice_volume','bgm_volume','bgm_fade_out_seconds']) if (Number.isFinite(raw?.[key])) report[key] = raw[key];
  for (const key of ['r_frame_rate','avg_frame_rate','time_base','mix_sha256','video_encoder','video_pixel_format','composition_mode']) if (typeof raw?.[key] === 'string') report[key] = raw[key];
  if (Array.isArray(raw?.video_encoder_attempts)) report.video_encoder_attempts = raw.video_encoder_attempts.filter(row => row && ['h264_nvenc','h264_qsv','h264_amf','libx264'].includes(row.encoder) && typeof row.ok === 'boolean').map(row => ({ encoder: row.encoder, ok: row.ok }));
  if (Array.isArray(raw?.transitions)) report.transitions = raw.transitions.map(row=>Object.fromEntries(['leftStageId','rightStageId','mode','requestedDurationSeconds','requestedFrames','effectiveMode','effectiveFrames','preFrames','postFrames','boundaryFrame','startFrame','endFrame','reason'].filter(key=>Object.hasOwn(row||{},key)).map(key=>[key,row[key]])));
  if (Array.isArray(raw?.stages)) report.stages = raw.stages.map(row => Object.fromEntries(['id','key','sample_count','start_sample','end_sample','source_in_seconds','source_out_seconds','speed','start_frame','end_frame'].filter(key => typeof row?.[key] === 'string' || Number.isFinite(row?.[key])).map(key => [key,row[key]])));
  return report;
}
function createTaskService({ taskRoot, userDataDir, runtime, runner = runBackend, settings, repository, archiveService, narration, labelCacheDir }) {
  const labelCache = path.resolve(labelCacheDir || path.join(userDataDir, 'label-cache'));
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
  function validate(input, project) {
    const s = input.settings, a = input.assets;
    if (s.exportScript !== undefined && typeof s.exportScript !== 'boolean') throw new Error('口播稿导出设置无效。');
    // Archive separators are presentation, not additional spoken text. Only
    // the internally normalized project can select this counting rule.
    const scriptLength = project ? project.stages.reduce((length, stage) => length + normalizeText(stage.text).length, 0) : input.script?.length;
    if (!input.sourceVideo || !path.isAbsolute(input.sourceVideo) || typeof input.script !== 'string' || !input.script.trim() || scriptLength > 30000) throw new Error('请选择视频并输入不超过 30000 字的口播稿。');
    if (!s || typeof s !== 'object') throw new Error('生成参数无效。');
    normalizeVoiceSettings({ ...requireImplemented(s.tts), voice: s.voice, rate: s.rate });
    if (!['9:16', '16:9', '4:3', '1:1', '3:4'].includes(s.videoAspect) || typeof s.subtitle !== 'boolean' || typeof s.subtitleMask !== 'boolean' || typeof s.music !== 'boolean' || !num(s.volume, 0, 5) || !num(s.musicSpeed, .5, 16) || s.musicFadeOut !== undefined && !num(s.musicFadeOut, 0, 5) || s.music && !input.sourceMusic || !['Microsoft YaHei', 'SimHei', 'SimSun'].includes(s.subtitleFont) || ![12, 14, 17, 20, 24, 28, 32].includes(s.subtitleSize) || !['white', 'yellow'].includes(s.subtitleColor) || !['low', 'bottom', 'raised', 'higher'].includes(s.subtitlePosition)) throw new Error('生成参数无效。');
    const mask = s.subtitleMaskStyle;
    if (mask != null && (!['color', 'image'].includes(mask.mode) || !color(mask.color) || !num(mask.opacity, 0, 100) || s.subtitle && s.subtitleMask && mask.mode === 'image' && !a.subtitleMask)) throw new Error('字幕蒙版设置无效或图片未选择。');
  }
  async function runTask(input, options = {}) {
    if (input?.project !== undefined) return runMultistage(input, options);
    const request = { sourceVideo: input.sourceVideo, sourceMusic: input.sourceMusic || null, script: input.script, settings: clone(input.settings || {}), assets: Object.fromEntries([...assetRoles, 'coverImage', 'coverImageHash'].filter(role => input.assets?.[role] !== undefined).map(role => [role, input.assets[role]])), templateRef: captureTemplateRef(input.templateRef), expectedAssetHashes: captureExpectedHashes(input.expectedAssetHashes) };
    request.settings = Object.fromEntries(settingKeys.filter(key => request.settings[key] !== undefined).map(key => [key, request.settings[key]]));
    const selection = requireImplemented(request.settings.tts);
    if (selection.provider !== 'edge' || selection.pitch) throw Object.assign(new Error('请在阶段制作页使用此配音配置。'), { code: 'STAGE_PROJECT_REQUIRED' });
    if (request.settings.tts !== undefined) request.settings.tts = selection;
    validate(request); throwIfAborted(options.signal);
    const s = request.settings, sourceAssets = request.assets;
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
      const ext = path.extname(request.sourceVideo).toLowerCase();
      if (!/^\.[a-z0-9]{1,10}$/.test(ext)) throw new Error('原片文件扩展名无效。');
      const files = [{ role: 'source', source: request.sourceVideo, relative: '原片/source' + ext }];
      const selected = {
        music: s.music && request.sourceMusic,
        subtitleMask: s.subtitle && s.subtitleMask && s.subtitleMaskStyle?.mode === 'image' && sourceAssets.subtitleMask,
      };
      for (const [role, source] of Object.entries(selected)) {
        if (!source) continue;
        const extension = path.extname(source).toLowerCase();
        const allowed = role === 'music' ? ['.mp3', '.wav', '.m4a', '.aac', '.ogg'] : ['.png'];
        if (!allowed.includes(extension)) throw Object.assign(new Error('素材文件格式无效：' + role), { code: 'ASSET_UNAVAILABLE' });
        const base = role === 'subtitleMask' ? 'subtitle-mask' : role;
        files.push({ role, source, relative: '任务素材/' + base + extension, expectedSha256: request.expectedAssetHashes[role] });
      }
      const committed = await archiveService.prepareAndCommit({ id, jobId, root, files, script: request.script,
        buildRecord(facts) {
          const assets = Object.fromEntries(assetRoles.map(role => [role, null])), assetHashes = blankHashes();
          const source = projectFields(facts.find(f => f.role === 'source'), ['name', 'size', 'sha256', 'relative']);
          for (const fact of facts.filter(f => f.role !== 'source')) {
            assets[fact.role] = fact.relative;
            assetHashes[fact.role] = fact.sha256;
          }
          return { format: 'studio-task', schemaVersion: 1, id, created: new Date().toISOString(), status: 'running', ownerPid: process.pid,
            name: request.script.trim().slice(0, 32), templateRef: request.templateRef, settings: s, assets, assetHashes, source, artifacts: { script: '口播稿.txt' } };
        },
      }, { signal: options.signal, onProgress: publish });
      folder = committed.folder;
      const entry = await repository.locate(id); repository.assertCapability(entry, 'edit');
      const { assets } = entry.data;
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
      if (s.music) args.push('--bgm', entry.data.inputMusic, '--bgm-volume', String(s.volume), '--bgm-speed', String(s.musicSpeed), '--music-fade-out', String(s.musicFadeOut ?? 1.5));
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
      return { id, jobId, folder, report, videoPath, assets, assetHashes: entry.data.assetHashes };
    } catch (error) {
      if (folder && !mediaComplete) {
        const status = options.signal?.aborted || error.name === 'AbortError' ? 'cancelled' : 'failed';
        await repository.updateCurrent(id, { status, error: error.message }).catch(() => {});
      }
      throw Object.assign(error, { jobId, id, committed: Boolean(folder) });
    } finally { if (release) await release().catch(() => {}); }
  }
  async function runMultistage(input, options = {}) {
    const project=upgradeProject(clone(input.project)), sources=clone(input.sources || {}), adoptedNarration=clone(input.narration || {}), s=productionSettings(projectFields(clone(input.settings || {}),settingKeys)), sourceAssets={...input.assets};
    if (s.musicSpeed === undefined) s.musicSpeed = 1;
    const script=project.stages.map(stage=>normalizeText(stage.text)).join('\n');
    const name = typeof input.name === 'string' && input.name.trim() && input.name.trim().length <= 200 && !/[\x00-\x1f]/.test(input.name) ? input.name.trim() : script.slice(0,32);
    const sourceIds=[...new Set(project.stages.map(stage=>stage.source.token))];
    for(const token of sourceIds)if(!UUID.test(token)||sources[token]?.token!==token||typeof sources[token].file!=='string'||!path.isAbsolute(sources[token].file))throw projectError('原片授权已失效，请重新选择。',project.stages.find(stage=>stage.source.token===token).id);
    const request={sourceVideo:sources[sourceIds[0]].file,sourceMusic:input.sourceMusic||null,script,settings:s,assets:sourceAssets};
    requireImplemented(s.tts);validate(request, project);
    if(s.subtitleMaskStyle)s.subtitleMaskStyle=projectFields(s.subtitleMaskStyle,['mode','color','opacity']);
    const templateRef=captureTemplateRef(input.templateRef),expectedHashes=captureExpectedHashes(input.expectedAssetHashes);
    narration ??= createNarrationService({userDataDir,runtime,runner});
    const id=options.taskId||new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8),jobId=options.jobId||randomUUID();
    let release,releaseAudio,folder,planPath,mediaComplete=false,lastProgress;
    const publish=event=>{lastProgress=event;notify(options.onArchiveProgress,event);};
    publish({jobId,taskId:id,phase:'preparing',copiedBytes:0,totalBytes:0,currentFile:''});
    try{
      throwIfAborted(options.signal);
      const root=options.root||(await settings.read()).archiveRoot;
      release=await lockTask(id);await settings.ensureArchiveRoot(root);
      const trusted={};
      for(const token of sourceIds){
        throwIfAborted(options.signal);const source=sources[token];await regularFile(source.file);
        const actual=JSON.parse(await runner(runtime.backend('stage-media',['--probe',source.file]),{signal:options.signal,onProgress:options.onProgress,timeoutMs:30000}));
        if(actual?.version!==1||!Number.isFinite(actual.duration)||actual.duration<=0||!Number.isSafeInteger(actual.width)||actual.width<1||!Number.isSafeInteger(actual.height)||actual.height<1)throw new Error('原片视频信息无效。');
        trusted[token]={...source,...actual};
      }
      normalizeProject(project,{sources:trusted});
      const voices={},voiceInputs=Object.fromEntries(project.stages.map(stage=>[stage.id,{text:stage.text,voice:s.voice,rate:s.rate,tts:s.tts}]));
      releaseAudio=narration.hold(project.stages.map(stage=>narration.keyFor(voiceInputs[stage.id])));
      await timed('task.narration',{stageCount:project.stages.length},async()=>{
      for(const stage of project.stages){
        throwIfAborted(options.signal);const voiceInput=voiceInputs[stage.id],key=narration.keyFor(voiceInput),adopted=adoptedNarration[stage.id];
        if(adopted?.key===key)try{voices[stage.id]=await validateArtifact(adopted,canonicalNarrationRequest(voiceInput));}catch{}
        if(!voices[stage.id]) {
          try { voices[stage.id]=await narration.prepare(voiceInput,{signal:options.signal,onProgress:event=>{publish({...lastProgress,phase:'narration',stageId:stage.id,message:event.message||'正在准备阶段配音…',narrationStatus:event.status});notify(options.onNarrationProgress,{stageId:stage.id,...event});}}); }
          catch(error){notify(options.onNarrationProgress,{stageId:stage.id,status:'failed',key,error:error.message});throw Object.assign(error,{stageId:stage.id});}
        }
      }
      });
      const timeline=buildTimeline({project,narrations:voices,fps:s.outputFps}), dimensions=outputSpec(s);
      // Cue payloads belong to the archived per-stage events. Keep the task's
      // bounded metadata to the sample/frame facts needed to reopen it.
      const timelineSnapshot={
        ...projectFields(timeline,['version','sampleRate','fps','totalSamples','totalFrames']),
        stages:timeline.stages.map(stage=>projectFields(stage,['id','key','sampleCount','startSample','endSample','startFrame','endFrame','speed'])),
        transitions:timeline.transitions,
      };
      const files=[];
      for(const token of sourceIds){const source=trusted[token],ext=path.extname(source.file).toLowerCase();if(!/^\.[a-z0-9]{1,10}$/.test(ext))throw new Error('原片扩展名无效。');files.push({role:'source:'+token,source:source.file,relative:'原片/source-'+token+ext});}
      for(const stage of project.stages){const audio=voices[stage.id];for(const[role,extension]of Object.entries({raw:'mp3',pcm:'wav',events:'json',manifest:'json'}))files.push({role:'voice:'+stage.id+':'+role,source:audio[role+'Path'],relative:`任务素材/voice-${stage.id}.${role}.${extension}`,expectedSha256:role==='manifest'?await hashFile(audio.manifestPath):audio.hashes[role]});}
      const selected={music:s.music&&request.sourceMusic,subtitleMask:s.subtitle&&s.subtitleMask&&s.subtitleMaskStyle?.mode==='image'&&sourceAssets.subtitleMask};
      for(const[role,source]of Object.entries(selected)){
        if(!source)continue;const ext=path.extname(source).toLowerCase(),allowed=role==='music'?['.mp3','.wav','.m4a','.aac','.ogg']:['.png'];if(!allowed.includes(ext))throw new Error('素材文件格式无效：'+role);
        files.push({role,source,relative:'任务素材/'+(role==='subtitleMask'?'subtitle-mask':role)+ext,expectedSha256:expectedHashes[role]});
      }
      const committed=await archiveService.prepareAndCommit({id,jobId,root,files,script,buildRecord(facts){
        const assets=Object.fromEntries(assetRoles.map(role=>[role,null])),assetHashes=blankHashes();
        const archivedSources=sourceIds.map(token=>({id:token,...projectFields(facts.find(f=>f.role==='source:'+token),['name','size','sha256','relative'])}));
        const archivedNarration=project.stages.map(stage=>{const audio=voices[stage.id],row={stageId:stage.id,key:audio.key,sampleRate:48000,sampleCount:audio.sampleCount,hashes:{}};for(const role of ['raw','pcm','events','manifest']){const fact=facts.find(f=>f.role==='voice:'+stage.id+':'+role);row[role+'Relative']=fact.relative;row.hashes[role]=fact.sha256;}return row;});
        for(const fact of facts.filter(f=>Object.hasOwn(selected,f.role))){assets[fact.role]=fact.relative;assetHashes[fact.role]=fact.sha256;}
        return{format:'studio-task',schemaVersion:3,id,created:new Date().toISOString(),status:'running',ownerPid:process.pid,name,templateRef,settings:s,assets,assetHashes,project,sources:archivedSources,narration:archivedNarration,timeline:timelineSnapshot,artifacts:{script:'口播稿.txt'}};
      }},{signal:options.signal,onProgress:publish});
      folder=committed.folder;const entry=await repository.locate(id);repository.assertCapability(entry,'edit');
      const plan={version:2,purpose:'production',sampleRate:48000,...dimensions,totalSamples:timeline.totalSamples,totalFrames:timeline.totalFrames,transitions:timeline.transitions,showTags:project.showTags,tagPosition:project.tagPosition,settings:s,assets:{subtitleMaskPath:entry.data.assets.subtitleMask?await repository.safeFile(entry,entry.data.assets.subtitleMask):null,musicPath:entry.data.assets.music?await repository.safeFile(entry,entry.data.assets.music):null},stages:[]};
      for(const stage of project.stages){const audio=entry.data.narration.find(a=>a.stageId===stage.id),fact=timeline.stages.find(f=>f.id===stage.id),narrationPaths={key:audio.key,sampleCount:audio.sampleCount};for(const role of ['raw','pcm','events','manifest'])narrationPaths[role+'Path']=await repository.safeFile(entry,audio[role+'Relative']);plan.stages.push({...fact,label:stage.label,text:normalizeText(stage.text),source:{path:await repository.safeFile(entry,entry.data.sources.find(source=>source.id===stage.source.token).relative),inSeconds:stage.source.inSeconds,outSeconds:stage.source.outSeconds},narration:narrationPaths});}
      planPath=path.join(folder,'.render-plan-'+randomUUID()+'.json');await fs.writeFile(planPath,JSON.stringify(plan,null,2),{flag:'wx'});
      throwIfAborted(options.signal);publish({...lastProgress,phase:'rendering',currentFile:'',message:'正在生成多阶段视频…'});
      const report=mediaReport(JSON.parse(await runner(runtime.backend('stage-media',['--plan',planPath,'--output',path.join(folder,'成片'),'--label-cache',labelCache]),{signal:options.signal,onProgress:options.onProgress})));
      const frameRate=value=>{if(typeof value!=='string'||!/^\d+\/\d+$/.test(value))return NaN;const[a,b]=value.split('/').map(Number);return b>0?a/b:NaN;};
      if(report.version!==2||report.sample_rate!==48000||report.total_samples!==timeline.totalSamples||report.total_frames!==timeline.totalFrames||report.video_frame_count!==timeline.totalFrames||report.fps!==timeline.fps||report.width!==dimensions.width||report.height!==dimensions.height||frameRate(report.r_frame_rate)!==timeline.fps||frameRate(report.avg_frame_rate)!==timeline.fps||!num(report.tail_error_seconds,-1e-7,1/timeline.fps+1e-7)||!num(report.audio_presented_end_seconds,timeline.totalSamples/48000-1e-7,Number.MAX_VALUE)||report.audio_decoded_sample_count<timeline.totalSamples||report.mix_version!==1||report.mix_sample_count!==timeline.totalSamples||!/^[a-f0-9]{64}$/.test(report.mix_sha256)||report.voice_volume!==s.voiceVolume||report.bgm_volume!==(s.music?s.volume:0)||report.bgm_speed!==(s.music?s.musicSpeed:null)||report.bgm_fade_out_seconds!==(s.music?Math.min(s.musicFadeOut,timeline.totalSamples/48000):null)||report.stages?.length!==project.stages.length||report.stages.some((row,index)=>row.id!==project.stages[index].id||row.sample_count!==timeline.stages[index].sampleCount||row.key!==timeline.stages[index].key||row.start_frame!==timeline.stages[index].startFrame||row.end_frame!==timeline.stages[index].endFrame)||report.transitions?.length!==timeline.transitions.length||report.transitions.some((row,i)=>Object.keys(timeline.transitions[i]).some(key=>row[key]!==timeline.transitions[i][key])))throw new Error('后台成片帧数、音频样本、输出规格或转场报告与计划不一致。');
      if(!Number.isSafeInteger(report.audio_decoded_sample_count)||report.audio_decoded_sample_count<timeline.totalSamples||!Number.isFinite(frameRate(report.time_base))||Math.abs(report.video_end_seconds-timeline.totalFrames/timeline.fps)>1e-7||!Number.isFinite(report.video_end_seconds)||!Number.isFinite(report.pcm_end_seconds)||Math.abs(report.pcm_end_seconds-timeline.totalSamples/48000)>1e-7||!Number.isSafeInteger(report.subtitle_end_sample)||report.subtitle_end_sample<0||report.subtitle_end_sample>timeline.totalSamples||report.stages.some((row,index)=>row.start_sample!==timeline.stages[index].startSample||row.end_sample!==timeline.stages[index].endSample||row.speed!==timeline.stages[index].speed||row.source_in_seconds!==project.stages[index].source.inSeconds||row.source_out_seconds!==project.stages[index].source.outSeconds))throw new Error('后台音画时钟或阶段报告缺少有效事实。');
      const mixedPath=await repository.safeFile(entry,'成片/mix.wav');
      const mixedFacts=await wavFacts(mixedPath);
      if(mixedFacts.samples!==timeline.totalSamples||mixedFacts.sha256!==report.mix_sha256)throw new Error('实际混音文件与后台报告不一致。');
      const videoPath=await repository.safeFile(entry,'成片/final.mp4');if(!num(report.output_seconds,Number.MIN_VALUE,Number.MAX_VALUE)||!(await fs.stat(videoPath)).size)throw new Error('后台未生成有效视频或报告。');
      const artifacts={script:'口播稿.txt',video:'成片/final.mp4'};for(const[key,name]of Object.entries({report:'report.json',voice:'voice.wav',mix:'mix.wav',subtitle:'subtitle.srt',renderPlan:'render-plan.json'}))try{await repository.safeFile(entry,'成片/'+name);artifacts[key]='成片/'+name;}catch(error){if(error.code!=='ENOENT')throw error;}
      await repository.updateCurrent(id,{status:'completed',report,artifacts});mediaComplete=true;
      return{id,jobId,folder,report,videoPath,assets:entry.data.assets,assetHashes:entry.data.assetHashes,project,timeline};
    }catch(error){if(folder&&!mediaComplete)await repository.updateCurrent(id,{status:options.signal?.aborted||error.name==='AbortError'?'cancelled':'failed',error:error.message}).catch(()=>{});throw Object.assign(error,{jobId,id,committed:Boolean(folder)});}
    finally{if(planPath)await fs.rm(planPath,{force:true}).catch(()=>{});releaseAudio?.();if(release)await release().catch(()=>{});}
  }
  return { runTask:(input,options)=>{
    const details={stageCount:input?.project?.stages?.length||1,fps:input?.settings?.outputFps};
    return withTiming(userDataDir,'task.generate',details,async()=>{const result=await runTask(input,options);details.taskId=result.id;details.jobId=result.jobId;return result;});
  }, lockTask, retryCleanup: archiveService.retryCleanup };
}

module.exports = { createTaskService, taskAsset };
