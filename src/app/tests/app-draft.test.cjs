const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { ref, computed, watch, nextTick, effectScope } = require('vue');
const { templateDefaults } = require('../desktop/material-library.cjs');
const { useTaskList } = require('../src/home/useTaskList.mjs');

// Execute the actual setup code: these probes exercise delayed requests rather
// than reimplementing its state transitions. The hidden Electron suite covers DOM.
const setup = fs.readFileSync(path.join(__dirname, '../src/App.vue'), 'utf8')
  .split('<script setup>')[1].split('</script>')[0].replace(/^import .*;\r?$/gm, '');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const response = (settings = templateDefaults()) => ({ draftEpoch: 1, settings, assets: { logo: null, mask: null, font: null, music: null, subtitleMask: null }, templateRef: { id: 'new', revision: 1, name: '新模板' }, warning: '' });
function app(studio, options = {}) {
  const mounted = [], unmounted = [], faces = [], scope = effectScope();
  const context = vm.createContext({
    console, Map, Uint8Array, ref, computed, watch, nextTick, useTaskList,
    setInterval: () => 0, clearInterval() {}, onMounted: fn => mounted.push(fn), onUnmounted: fn => unmounted.push(fn),
    voiceLabel: value => value, ElMessageBox: options.messageBox || { confirm: async () => {} },
    window: { studio: { onProgress() {}, ...studio }, scrollTo() {} },
    document: { fonts: { add: face => faces.push(face), delete() {} } },
    FontFace: options.FontFace,
  });
  scope.run(()=>vm.runInContext(setup + '\nglobalThis.state={applyLibraryConfig,applyTemplate,newBlankTask,loadTask,ttsProfile,initializingDraft,configApplying,voice,rate,titleFont,customFont,previewFontFamily,appliedTemplateRef,listenToVoice,voiceAuditionPlayer,voicePreview,previewLoading,draftEpoch,error,page,navigateTo,hasDraftSession,subtitleSize};', context));
  context.state.initializingDraft.value = false;
  return { a: context.state, mounted, faces, close: () => { unmounted.forEach(fn => fn());scope.stop(); } };
}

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

test('迟到字体仅增强预览，不阻塞也不覆盖新模板业务状态', async t => {
  const pending = deferred();
  class FontFace { constructor(family) { this.family = family; } async load() { await pending.promise; return this; } }
  const { a, close, faces } = app({ libraryUseCover: async () => ({ logo: null, mask: null, font: { name: '旧字体', bytes: [0] } }), libraryUseTemplate: async () => response() }, { FontFace }); t.after(close);
  const cover = templateDefaults().cover; cover.titleFont = 'custom';
  await a.applyLibraryConfig({ id: 'old-cover', type: 'cover', settings: cover });
  assert.equal(a.configApplying.value, false); assert.equal(a.titleFont.value, 'custom');
  await a.applyTemplate({ id: 'new', expectedRevision: 1 });
  pending.resolve(); await nextTick(); await nextTick();
  assert.equal(a.titleFont.value, 'Microsoft YaHei'); assert.equal(a.customFont.value, null); assert.equal(faces.length, 0);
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
  const studio = { listTasks:async()=>[], getDraftState: async () => ({ draftEpoch: epoch }), newDraft: async ({ expectedDraftEpoch }) => expectedDraftEpoch === epoch ? { ...response(), draftEpoch: ++epoch } : { error: 'STALE_DRAFT' }, listVoices: async () => ({ voices: [], live: false }), getExportDirectory: async () => ({}), listMusic: async () => [], listCoverFonts: async () => [], libraryList: async () => ({ configs: [], images: [], templates: [] }) };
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
