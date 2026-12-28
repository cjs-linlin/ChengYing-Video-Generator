const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ref, computed, watch, nextTick, effectScope } = require('vue');
const { templateDefaults } = require('../desktop/material-library.cjs');
const { useTaskList } = require('../src/home/useTaskList.mjs');
const { useStageDraft } = require('../src/stages/useStageDraft.mjs');
const { newProject, cloneProject, upgradeProject, projectError: stageProjectError } = require('../src/stages/stage-model.mjs');
const { useProductionPreview } = require('../src/stages/useProductionPreview.mjs');
const { OUTPUT_RESOLUTIONS, OUTPUT_FRAME_RATES, outputDimensions }=require('../src/stages/output-spec.mjs');

// Execute the actual setup code: these probes exercise delayed requests rather
// than reimplementing its state transitions. The hidden Electron suite covers DOM.
const setup = require('@vue/compiler-sfc').parse(fs.readFileSync(path.join(__dirname, '../src/App.vue'), 'utf8'))
  .descriptor.scriptSetup.content.replace(/^import .*;\r?$/gm, '');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const response = (settings = templateDefaults()) => ({ draftEpoch: 1, settings, assets: { logo: null, mask: null, font: null, music: null, subtitleMask: null }, templateRef: { id: 'new', revision: 1, name: '新模板' }, warning: '' });
function app(studio, options = {}) {
  const mounted = [], unmounted = [], faces = [], scope = effectScope();
  const context = vm.createContext({
    console, Map, Uint8Array, ref, computed, watch, nextTick, useTaskList,
    useStageDraft, newProject, cloneProject, upgradeProject, useProductionPreview, OUTPUT_RESOLUTIONS, OUTPUT_FRAME_RATES, outputDimensions, stageProjectError, crypto: require('node:crypto'),
    ttsProfileFromVoice: require('../src/tts-profile.mjs').ttsProfileFromVoice,
    subtitleMaskPreviewStyle: require('../src/subtitle-mask.mjs').subtitleMaskPreviewStyle,
    subtitleBoxPreviewStyle: require('../src/subtitle-mask.mjs').subtitleBoxPreviewStyle,
    // DOM notifications are covered by the isolated Electron suite. Keep these
    // state probes independent of Element Plus/CSS loading in a Node VM.
    feedbackRef: ref, useToastFeedback() {},
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, queueMicrotask, onMounted: fn => mounted.push(fn), onUnmounted: fn => unmounted.push(fn),
    voiceLabel: value => value, ElMessageBox: options.messageBox || { confirm: async () => {} },
    window: { studio: { onProgress() {}, ...studio }, scrollTo() {} },
    document: { fonts: { add: face => faces.push(face), delete() {} }, querySelectorAll: () => [] },
    FontFace: options.FontFace,
  });
  scope.run(()=>vm.runInContext(setup + '\nglobalThis.state={stageRequest,musicSpeed,voiceVolume,outputResolution,outputFps,applyLibraryConfig,applyTemplate,newBlankTask,loadTask,openTask,tasks,viewedTask,viewTaskError,stageIsDirty,ttsProfile,initializingDraft,configApplying,voice,rate,appliedTemplateRef,listenToVoice,voiceAuditionPlayer,voicePreview,previewLoading,draftEpoch,error,page,navigateTo,hasDraftSession,subtitleSize,stageNarrations,receiveNarrationProgress,stageSources,prepareStageVideoPreview,previewNotice,previewRequests,stageProject,openPublish,exportScript,refreshLibrary,libraryConfigs};', context));
  context.state.initializingDraft.value = false;
  return { a: context.state, mounted, faces, close: () => { unmounted.forEach(fn => fn());scope.stop(); } };
}

test('配音进度只前进，终态与其他请求不被迟到进度覆盖', t => {
  const { a, close } = app({}); t.after(close);
  a.draftEpoch.value = 3;
  const event = { draftEpoch: 3, stageId: 'stage', requestId: 'current', speechRevision: 2, status: 'preparing' };
  a.stageNarrations.value.stage = { requestId: 'current', speechRevision: 2, status: 'queued' };
  a.receiveNarrationProgress(event); assert.equal(a.stageNarrations.value.stage.status, 'preparing');
  a.receiveNarrationProgress({ ...event, status: 'queued' }); assert.equal(a.stageNarrations.value.stage.status, 'preparing');
  a.stageNarrations.value.stage.status = 'ready';
  a.receiveNarrationProgress(event); assert.equal(a.stageNarrations.value.stage.status, 'ready');
  a.stageNarrations.value.stage.status = 'failed';
  a.receiveNarrationProgress(event); assert.equal(a.stageNarrations.value.stage.status, 'failed');
  a.stageNarrations.value.stage.status = 'queued';
  a.receiveNarrationProgress({ ...event, requestId: 'old' }); assert.equal(a.stageNarrations.value.stage.status, 'queued');
});

test('确认页保留轻量导出确认，不再暴露封面设置',async t=>{
 const {a,close}=app({});t.after(close);const project=newProject(),stage=project.stages[0];
 stage.text='公开短句。';stage.source={token:require('node:crypto').randomUUID(),inSeconds:0,outSeconds:1.236};
 a.stageProject.value=project;a.stageSources.value[stage.source.token]={token:stage.source.token,duration:1.236,width:320,height:480};
 await a.openPublish();
 assert.equal(a.page.value,'publish');assert.equal(a.exportScript.value,true);
 assert.equal(Object.hasOwn(a,'coverSource'),false);assert.equal(Object.hasOwn(a,'coverSettings'),false);
});

test('阶段兼容预览途中套模板保留同一原片，完成结果仍生效且不循环转换', async t => {
  const pending = deferred(); let calls = 0;
  const { a, close } = app({ videoPreview: () => { calls++; return pending.promise; }, libraryUseTemplate: async () => response() }); t.after(close);
  a.draftEpoch.value = 1;
  const token = 'authorized-source', url = 'studio-media://local/original-avi', compatible = 'studio-media://local/compatible-mp4';
  a.stageSources.value = { [token]: { token, url, name: '原片.avi' } };
  const source = a.stageSources.value[token];
  const work = a.prepareStageVideoPreview({ token, url });
  await a.applyTemplate({ id: 'new', expectedRevision: 1 });
  assert.equal(a.stageSources.value[token], source); assert.equal(a.draftEpoch.value, 1);
  await a.prepareStageVideoPreview({ token, url }); assert.equal(calls, 1);
  pending.resolve({ url: compatible }); await work;
  assert.equal(source.url, compatible); assert.equal(source.previewFallback, true); assert.equal(a.previewRequests.size, 0);
  await a.prepareStageVideoPreview({ token, url: compatible });
  assert.equal(calls, 1, '兼容预览自身失败不能再次转换');
});

test('阶段兼容预览换草稿后丢弃迟到结果，不覆盖新任务提示', async t => {
  const pending = deferred();
  const { a, close } = app({ videoPreview: () => pending.promise }); t.after(close);
  a.draftEpoch.value = 1;
  const token = 'authorized-source', url = 'studio-media://local/original-avi';
  a.stageSources.value = { [token]: { token, url } };
  const source = a.stageSources.value[token], work = a.prepareStageVideoPreview({ token, url });
  a.draftEpoch.value = 2; a.previewNotice.value = '新任务提示';
  pending.resolve({ url: 'studio-media://local/late-compatible' }); await work;
  assert.equal(source.url, url); assert.equal(source.previewFallback, undefined);
  assert.equal(a.previewNotice.value, '新任务提示'); assert.equal(a.previewRequests.size, 0);
});

test('阶段兼容预览同token描述符被替换后，不把旧成功或失败关联到新原片', async t => {
  for (const outcome of ['success', 'failure']) {
    let finish;
    const pending = new Promise((resolve, reject) => { finish = () => outcome === 'success' ? resolve({ url: 'studio-media://local/late-compatible' }) : reject(new Error('旧转换失败')); });
    const { a, close } = app({ videoPreview: () => pending }); t.after(close);
    a.draftEpoch.value = 1;
    const token = 'authorized-source', url = 'studio-media://local/original-avi';
    a.stageSources.value = { [token]: { token, url, name: '旧描述符' } };
    const source = a.stageSources.value[token], work = a.prepareStageVideoPreview({ token, url });
    // Keep the URL and epoch equal so this specifically checks descriptor identity.
    a.stageSources.value = { [token]: { token, url, name: '新描述符' } }; a.previewNotice.value = '新原片提示';
    finish(); await work;
    assert.equal(a.stageSources.value[token].url, url); assert.equal(source.url, url);
    assert.equal(a.stageSources.value[token].previewFallback, undefined); assert.equal(source.previewFallback, undefined);
    assert.equal(a.stageSources.value[token].previewFailed, undefined); assert.equal(source.previewFailed, undefined);
    assert.equal(a.previewNotice.value, '新原片提示'); assert.equal(a.previewRequests.size, 0);
  }
});

test('慢单项预设占用短门禁；结束后整套模板可完整套用', async t => {
  const pending = deferred(), settings = templateDefaults(); settings.voice = { voice: 'zh-CN-YunxiNeural', rate: 1.2 };
  let applies = 0;
  const { a, close } = app({ listVoices: () => pending.promise, libraryUseTemplate: async () => { applies++; return response(settings); } }); t.after(close);
  const old = a.applyLibraryConfig({ id: 'old', type: 'voice', settings: { voice: 'zh-CN-XiaoxiaoNeural', rate: .8 } });
  assert.equal(a.configApplying.value, true);
  await a.applyTemplate({ id: 'new', expectedRevision: 1 }); assert.equal(applies, 0);
  pending.resolve({ voices: [{ id: 'zh-CN-XiaoxiaoNeural' }, { id: 'zh-CN-YunxiNeural' }], live: true }); await old;
  assert.equal(a.configApplying.value, false);
  await a.applyTemplate({ id: 'new', expectedRevision: 1 });
  assert.equal(a.voice.value, 'zh-CN-YunxiNeural'); assert.equal(a.rate.value, 1.2); assert.equal(a.appliedTemplateRef.value.id, 'new');
});

test('封面预设已从素材库过滤，不会改变制作配置', async t => {
  const { a, close } = app({ libraryList: async () => ({ configs: [{ id: 'old-cover', type: 'cover', name: '旧封面', settings: templateDefaults().cover }, { id: 'voice', type: 'voice', name: '配音', settings: templateDefaults().voice }], images: [], templates: [] }) }); t.after(close);
  await a.refreshLibrary();
  assert.deepEqual(a.libraryConfigs.value.map(item => item.id), ['voice']);
});

test('同音色模板与新空白都使在途试听失效，改语速暂停旧音频', async t => {
  for (const kind of ['template', 'new']) {
    const pending = deferred(); let plays = 0, pauses = 0;
    const { a, close } = app({ previewVoice: () => pending.promise, libraryUseTemplate: async () => response(), newDraft: async () => ({ ...response(), templateRef: null }) }); t.after(close);
    a.voiceAuditionPlayer.value = { pause() { pauses++; }, async play() { plays++; } };
    const old = a.listenToVoice();
    if (kind === 'template') await a.applyTemplate({ id: 'new', expectedRevision: 1 }); else await a.newBlankTask(true);
    pending.resolve({ url: 'old-audio' }); await old;
    assert.equal(a.voicePreview.value, ''); assert.equal(plays, 0); assert.ok(pauses > 0);
    const before = pauses; a.rate.value = 1.25; assert.ok(pauses > before);
  }
});

test('新renderer首页不改变草稿代次，显式新建才应用默认配置', async t => {
  let epoch = 3;
  const studio = { listTasks:async()=>[], getDraftState: async () => ({ draftEpoch: epoch }), newDraft: async ({ expectedDraftEpoch }) => expectedDraftEpoch === epoch ? { ...response(), draftEpoch: ++epoch } : { error: 'STALE_DRAFT' }, listVoices: async () => ({ voices: [], live: false }), getExportDirectory: async () => ({}), listMusic: async () => [], libraryList: async () => ({ configs: [], images: [], templates: [] }) };
  for (let index = 0; index < 2; index++) {
    const { a, mounted, close } = app(studio); t.after(close); await mounted[0]();
    assert.equal(a.error.value, ''); assert.equal(a.draftEpoch.value, 3 + index); assert.equal(a.page.value,'tasks');
    await a.newBlankTask();assert.equal(a.draftEpoch.value,4+index);assert.equal(a.page.value,'create');
  }
});

test('恢复任务保留显式无效的配音选择，由执行层拒绝而不改成Edge', async t => {
  const { a, close } = app({ loadTask: async () => ({ id: 'old', script: '旧稿件', video: null, music: null, result: null, settings: { tts: false, platforms: [] } }) }); t.after(close);
  await a.loadTask('old');
  assert.equal(a.ttsProfile.value, false);
});

test('首页眼睛立即用列表信息切页，不恢复编辑素材；迟到查看结果不能覆盖后打开的任务', async t => {
  const pending = new Map([['one', deferred()], ['two', deferred()]]);
  let draftLoads = 0;
  const { a, close } = app({ inspectTask: id => pending.get(id).promise,
    loadTask: async () => { draftLoads++; throw Error('查看禁止恢复编辑素材'); } });
  t.after(close);
  a.tasks.value = ['one','two'].map(id => ({ id, name: id, status: 'completed', kind: 'current', capabilities: { view:true, edit:true, export:true } }));
  const first = a.openTask('one');
  assert.equal(a.page.value, 'task-view');
  assert.equal(a.viewedTask.value.name, 'one');
  assert.equal(a.viewedTask.value.loading, true);
  const second = a.openTask('two');
  pending.get('two').resolve({ id:'two', name:'second', capabilities:{edit:true}, result:{ video:'studio-media://local/final-two' } });
  await second;
  pending.get('one').resolve({ id:'one', name:'late result' });
  await first;
  assert.equal(a.viewedTask.value.name, 'second');
  assert.equal(a.viewedTask.value.result.video, 'studio-media://local/final-two');
  assert.equal(draftLoads, 0);
});

test('查看中的返回会废弃迟到响应；读取失败允许回首页重试', async t => {
  const job = deferred();
  const { a, close } = app({ inspectTask: () => job.promise }); t.after(close);
  a.tasks.value = [{ id:'one', name:'cached name', capabilities:{view:true} }];
  const opened = a.openTask('one');
  a.page.value = 'tasks';
  job.resolve({ id:'one', name:'late' }); await opened;
  assert.equal(a.page.value, 'tasks'); assert.equal(a.viewedTask.value.name, 'cached name');
  const { a: b, close: closeB } = app({ inspectTask: async () => ({ error:'归档不可用' }) }); t.after(closeB);
  b.tasks.value = [{ id:'one', capabilities:{view:true} }]; await b.openTask('one');
  assert.equal(b.viewTaskError.value, '归档不可用'); assert.equal(b.viewedTask.value, null);
});

test('旧任务遗留封面设置不阻断恢复，也不触发封面加载', async t => {
  const project=newProject();project.stages[0].text='原有口播。';
  let platformLoads=0;
  const {a,close}=app({
    loadTask:async()=>({id:'old',name:'原有任务',script:'原有口播。',project,result:{video:'studio-media://local/final'},settings:{platforms:['xiaohongshu'],coverTitle:'旧标题',coverSource:{kind:'original',original_seconds:0,version:1},coverStyle:{mask_mode:'white'}}}),
    loadPlatforms:async()=>{platformLoads++;return {data:{}};},
  });t.after(close);
  await a.loadTask('old');await nextTick();
  assert.equal(a.error.value,'');assert.equal(a.page.value,'result');assert.equal(a.stageIsDirty.value,false);assert.equal(platformLoads,0);
});

test('从素材库直接套模板或预设后，首页继续编辑不清空配置', async t => {
  for(const kind of ['template','preset']) {
    let creates=0,confirms=0;
    const settings=templateDefaults();settings.voice.rate=1.5;settings.subtitle.size=32;
    const {a,close}=app({listTasks:async()=>[],libraryUseTemplate:async()=>response(settings),libraryUseSubtitleMask:async()=>({}),newDraft:async()=>{creates++;return response();}},{messageBox:{confirm:async()=>{confirms++;throw 'cancel';}}});t.after(close);
    a.page.value='library';
    if(kind==='template')await a.applyTemplate({id:'new',expectedRevision:1});
    else await a.applyLibraryConfig({id:'subtitle',type:'subtitle',settings:settings.subtitle});
    await a.navigateTo('tasks');await a.newBlankTask();
    assert.equal(confirms,1);assert.equal(creates,0);assert.equal(a.page.value,'create');assert.equal(a.subtitleSize.value,32);
    if(kind==='template')assert.equal(a.rate.value,1.5);
  }
});

test('首页新建对话框关闭保留首页，显式继续才回制作', async t=>{
  const {a,close}=app({listTasks:async()=>[],newDraft:async()=>response()},{messageBox:{confirm:async()=>{throw 'close';}}});t.after(close);
  await a.newBlankTask();await a.navigateTo('tasks');await a.newBlankTask();assert.equal(a.page.value,'tasks');assert.equal(a.hasDraftSession.value,true);
});

test('旧任务打开时兼容遗留封面字段且保持导出配置语义', async t => {
  const {a,close}=app({ loadTask: async () => ({ id: 'old', name: '旧任务', script: '旧稿', video: null, music: null, result: { video: 'studio-media://local/final' }, settings: { coverTitle: '旧封面', coverStyle: { mask_mode: 'white' }, coverSource: { kind: 'final', original_seconds: 0, version: 1 }, platforms: ['douyin'], exportScript: true } }) }); t.after(close);
  await a.loadTask('old'); await nextTick();
  assert.equal(a.error.value,''); assert.equal(a.page.value,'result'); assert.equal(a.exportScript.value,true);
  assert.equal(a.stageIsDirty.value,false);
});


test('制作请求以普通对象穿过Electron克隆边界，真实后期设置完整保留',t=>{
 const {a,close}=app({});t.after(close);
 a.ttsProfile.value={provider:'edge',pitch:2};a.musicSpeed.value=1.5;a.voiceVolume.value=.5;a.outputResolution.value='1440p';a.outputFps.value=60;
 const request=structuredClone(a.stageRequest());
 assert.deepEqual(request.tts,{provider:'edge',pitch:2});assert.equal(request.musicSpeed,1.5);assert.equal(request.voiceVolume,.5);assert.equal(request.outputResolution,'1440p');assert.equal(request.outputFps,60);
});
