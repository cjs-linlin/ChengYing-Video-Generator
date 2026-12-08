const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {productionSettings}=require('../desktop/core/output-spec.cjs');
const {narrationKey}=require('../desktop/core/project-model.cjs');
const {createLibrary}=require('../desktop/material-library.cjs');
test('生产音量允许配音200%/音乐100%，仍拒绝越界或伪类型',()=>{
 const s=productionSettings({voiceVolume:2,volume:1});assert.equal(s.voiceVolume,2);assert.equal(s.volume,1);
 for(const settings of [{voiceVolume:2.01},{voiceVolume:-.01},{voiceVolume:true},{volume:1.01},{volume:NaN},{volume:'1'}])assert.throws(()=>productionSettings(settings));
 assert.equal(productionSettings().voiceVolume,1);assert.equal(productionSettings().volume,.15);
});
test('增益只影响混音，不能让同稿件重新请求TTS',()=>{
 const input={text:'这是音量测试。',voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'}};
 assert.equal(narrationKey({...input,voiceVolume:1,volume:.15}),narrationKey({...input,voiceVolume:2,volume:1}));
});
test('音乐100%配置真实保存重开，旧15%含义不变',async()=>{
 const root=path.join(__dirname,'.cache/stage7',randomUUID());await fs.mkdir(root,{recursive:true});
 const lib=createLibrary(root),item=await lib.saveConfig({type:'music',name:'满音量边界',settings:{enabled:false,sourcePath:null,volume:1,speed:1,fadeOut:1.5,category:'通用'}});
 assert.equal((await createLibrary(root).list()).configs.find(n=>n.id===item.id).settings.volume,1);
 await lib.saveConfig({...item,settings:{...item.settings,volume:.15}});assert.equal((await lib.list()).configs.find(n=>n.id===item.id).settings.volume,.15);
});
