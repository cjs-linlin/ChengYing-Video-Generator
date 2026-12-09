const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {productionSettings}=require('../desktop/core/output-spec.cjs');
const {narrationKey}=require('../desktop/core/project-model.cjs');
const {createLibrary}=require('../desktop/material-library.cjs');
test('生产双音量允许500%，仍拒绝越界或伪类型',()=>{
 const s=productionSettings({voiceVolume:5,volume:5,musicSpeed:16});assert.equal(s.voiceVolume,5);assert.equal(s.volume,5);assert.equal(s.musicSpeed,16);
 for(const settings of [{voiceVolume:5.01},{voiceVolume:-.01},{voiceVolume:true},{volume:5.01},{volume:NaN},{volume:'1'},{musicSpeed:16.01}])assert.throws(()=>productionSettings(settings));
 assert.equal(productionSettings().voiceVolume,1);assert.equal(productionSettings().volume,.15);
});
test('增益只影响混音，不能让同稿件重新请求TTS',()=>{
 const input={text:'这是音量测试。',voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'}};
 assert.equal(narrationKey({...input,voiceVolume:1,volume:.15}),narrationKey({...input,voiceVolume:2,volume:1}));
});
test('音乐500%和16倍配置真实保存重开，旧15%含义不变',async()=>{
 const root=path.join(__dirname,'.cache/stage7',randomUUID());await fs.mkdir(root,{recursive:true});
 const lib=createLibrary(root),item=await lib.saveConfig({type:'music',name:'满音量边界',settings:{enabled:false,sourcePath:null,volume:5,speed:16,fadeOut:1.5,category:'通用'}});
 const reopened=(await createLibrary(root).list()).configs.find(n=>n.id===item.id);assert.equal(reopened.settings.volume,5);assert.equal(reopened.settings.speed,16);
 await lib.saveConfig({...item,settings:{...item.settings,volume:.15}});assert.equal((await lib.list()).configs.find(n=>n.id===item.id).settings.volume,.15);
});

test('16倍配音可保存重开，缓存键区分实际语速且旧键不变',async()=>{
 const input={text:'这是音量测试。',voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'}};
 const {canonicalNarrationRequest}=require('../desktop/core/project-model.cjs');
 assert.equal(canonicalNarrationRequest({...input,rate:16}).ratePercent,1500);
 assert.notEqual(narrationKey(input),narrationKey({...input,rate:16}));
 assert.throws(()=>canonicalNarrationRequest({...input,rate:16.01}));
 const root=path.join(__dirname,'.cache/stage7',randomUUID());await fs.mkdir(root,{recursive:true});const lib=createLibrary(root);
 const item=await lib.saveConfig({type:'voice',name:'高速配音',settings:{voice:input.voice,rate:16}});
 assert.equal((await createLibrary(root).list()).configs.find(n=>n.id===item.id).settings.rate,16);
});

test('新建阶段标签默认关闭，恢复已有工程不改变标签开关',async()=>{
 const {newProject}=await import('../src/stages/stage-model.mjs');
 const {normalizeProject}=require('../desktop/core/project-model.cjs');
 const project=newProject();assert.equal(project.showTags,false);
 assert.equal(normalizeProject({...project,showTags:true},{allowIncomplete:true}).showTags,true);
});
