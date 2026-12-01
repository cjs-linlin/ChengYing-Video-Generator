<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { voiceLabel } from './voice-label.js';
import { ElMessageBox } from 'element-plus';
import { Plus, VideoPlay, Microphone, Headset } from '@element-plus/icons-vue';
import LibraryConfigFields from './LibraryConfigFields.vue';
import TtsConnectionsDialog from './TtsConnectionsDialog.vue';
const props=defineProps({voices:{type:Array,default:()=>[]},fonts:{type:Array,default:()=>[]},projectMusic:{type:Array,default:()=>[]},externalError:{type:String,default:''},coverTitle:{type:String,default:''},hasCoverVideo:Boolean,previewVideoUrl:{type:String,default:''},disabled:Boolean});
const emit=defineEmits(['changed','use','use-template','dirty']);
const clone=value=>JSON.parse(JSON.stringify(value));
const defaults={
 voice:{voice:'zh-CN-XiaoxiaoNeural',rate:1},
 subtitle:{enabled:true,font:'Microsoft YaHei',size:14,color:'white',position:'bottom',maskEnabled:true,maskMode:'color',maskColor:'#000000',maskOpacity:50,maskImageId:null},
 music:{enabled:false,sourcePath:null,volume:.1,speed:1},
 cover:{maskMode:'white',maskOpacity:50,maskImageId:null,ipImageId:null,logoPosition:'right',logoSize:22,titlePosition:'middle',titleAlign:'center',titleColor:'#161616',titleFont:'Microsoft YaHei',customFontId:null,titleSize:84,titleWeight:'normal',titleOutline:true,titleEffect:'plain'}
};
const newTemplate=()=>({...clone(defaults),videoAspect:'9:16'});
const tabs=[{id:'template',label:'成套模板'},{id:'voice',label:'配音'},{id:'subtitle',label:'字幕'},{id:'music',label:'背景音乐'},{id:'cover',label:'封面'},{id:'images',label:'图片素材'}];
const sections=[{id:'voice',label:'配音'},{id:'subtitle',label:'字幕'},{id:'music',label:'背景音乐'},{id:'cover',label:'封面样式'},{id:'aspect',label:'视频比例'}];
const types={template:'成套模板',voice:'配音配置',subtitle:'字幕样式',music:'背景音乐',cover:'封面样式'};
const type=ref('voice'),section=ref('voice'),data=ref({configs:[],images:[],fonts:[],templates:[],defaultTemplateId:null,warnings:[]});
const loading=ref(false),saving=ref(false),mutating=ref(false),assetBusy=ref(false),musicBusy=ref(false),editing=ref(false),editId=ref(null),editRevision=ref(null),name=ref('');
const draft=reactive({}),templateSettings=reactive(newTemplate()),selectedPreset=ref(''),imageFilter=ref('all'),notice=ref(''),error=ref(''),previewWarning=ref(''),baseline=ref('');
const selectedMusic=ref(false),musicPreview=ref(''),voicePreview=ref(''),previewBusy=ref(false),voiceAudio=ref(null),musicAudio=ref(null),editorVersion=ref(0);
const connections=ref([]),connectionsOpen=ref(false),connectionsWarning=ref('');let connectionListRequest=0;
const coverPreviewPlatform=ref('xiaohongshu'),renderedCover=ref(''),coverRenderBusy=ref(false),coverRenderError=ref('');
let disposed=false,voiceRequest=0,musicRequest=0,fontRequest=0,listRequest=0,coverRevision=0,coverTimer=null,coverRunning=false,previewFace=null;
const isTemplate=computed(()=>type.value==='template');
const activeSection=computed(()=>isTemplate.value?section.value:type.value);
const activeDraft=computed(()=>isTemplate.value?templateSettings[section.value]||{}:draft);
const locked=computed(()=>props.disabled||saving.value||mutating.value||assetBusy.value||musicBusy.value||connectionsOpen.value);
const current=computed(()=>isTemplate.value?data.value.templates:data.value.configs.filter(item=>item.type===type.value));
const presetOptions=computed(()=>data.value.configs.filter(item=>item.type===activeSection.value));
const images=computed(()=>data.value.images.filter(item=>imageFilter.value==='all'||item.category===imageFilter.value));
const backgroundImages=computed(()=>data.value.images.filter(item=>item.category==='background'));
const ipImages=computed(()=>data.value.images.filter(item=>item.category==='ip'));
const cover=computed(()=>isTemplate.value?templateSettings.cover:type.value==='cover'?draft:defaults.cover);
const subtitle=computed(()=>isTemplate.value?templateSettings.subtitle:type.value==='subtitle'?draft:defaults.subtitle);
const voice=computed(()=>isTemplate.value?templateSettings.voice:draft);
const voiceUnavailable=computed(()=>voice.value?.provider==='connection');
function voiceName(settings){return settings?.provider==='connection' ? (connections.value.find(item=>item.id===settings.connectionId)?.name||'第三方连接')+' · 未接入' : voiceLabel(props.voices.find(item=>item.id===settings?.voice)||settings?.voice);}
const music=computed(()=>isTemplate.value?templateSettings.music:draft);
const videoAspect=computed(()=>isTemplate.value?templateSettings.videoAspect:'9:16');
const hasCoverPreview=computed(()=>editing.value&&(type.value==='cover'||(isTemplate.value&&activeSection.value==='cover')));
const serializedEditor=()=>JSON.stringify({name:name.value,settings:isTemplate.value?templateSettings:draft});
const dirty=computed(()=>editing.value&&serializedEditor()!==baseline.value);
watch(dirty,value=>emit('dirty',value));
function alive(version){return !disposed&&editing.value&&version===editorVersion.value;}
function stopAudio(){for(const player of [voiceAudio.value,musicAudio.value])if(player){player.pause();try{player.currentTime=0;}catch{}}}
function positionPreviewFrame(event){const player=event.target;try{if(Number.isFinite(player.duration)&&player.duration>0)player.currentTime=Math.min(.05,player.duration/2);}catch{}}
function invalidateEditor(){editorVersion.value++;voiceRequest++;musicRequest++;fontRequest++;previewBusy.value=false;assetBusy.value=false;musicBusy.value=false;voicePreview.value='';previewWarning.value='';stopAudio();}
function finishEdit(){editing.value=false;invalidateEditor();baseline.value='';emit('dirty',false);}
async function confirmLeave(){
 if(locked.value)return false;if(!dirty.value)return true;const version=editorVersion.value;
 try{await ElMessageBox.confirm('当前编辑有未保存的修改，离开后将放弃。','未保存的修改',{type:'warning',confirmButtonText:'放弃修改',cancelButtonText:'继续编辑'});return !disposed&&version===editorVersion.value&&!locked.value;}catch{return false;}
}
async function cancelEdit(){if(await confirmLeave())finishEdit();}
async function reloadTemplate(){
 if(!isTemplate.value||!editId.value||!await confirmLeave())return;
 const version=editorVersion.value,id=editId.value;mutating.value=true;
 try{if(!await refresh()||!alive(version))return;const item=data.value.templates.find(item=>item.id===id);if(!item){error.value='原模板已不存在，当前编辑内容仍保留，可另存为新模板。';return;}mutating.value=false;edit(item);}
 finally{if(!disposed)mutating.value=false;}
}
defineExpose({confirmLeave,refresh,dirty});
async function refresh(){
 const request=++listRequest;loading.value=true;
 try{const result=await window.studio.libraryList();if(disposed||request!==listRequest)return false;if(result.error)throw new Error(result.error);data.value={...result,configs:result.configs||[],images:result.images||[],fonts:result.fonts||[],templates:result.templates||[],defaultTemplateId:result.defaultTemplateId||null,warnings:result.warnings||[]};return true;}
 catch(e){if(!disposed&&request===listRequest)error.value=e.message;return false;}
 finally{if(!disposed&&request===listRequest)loading.value=false;}
}
onMounted(refresh);
async function refreshConnections(){
 const request=++connectionListRequest;
 try{const result=await window.studio.ttsListConnections();if(disposed||request!==connectionListRequest)return;if(result.error)throw new Error(result.error);connections.value=result.items||[];connectionsWarning.value='';}
 catch(e){if(!disposed&&request===connectionListRequest){connections.value=[];connectionsWarning.value=e.message;}}
}
async function connectionsChanged(){await refreshConnections();if(!disposed)emit('changed');}
function openConnections(){if(locked.value)return;voiceRequest++;previewBusy.value=false;voicePreview.value='';stopAudio();connectionsOpen.value=true;}
onMounted(refreshConnections);
function switchType(id){if(locked.value||editing.value)return;invalidateEditor();type.value=id;error.value='';notice.value='';}
function replaceObject(target,value){Object.keys(target).forEach(key=>delete target[key]);Object.assign(target,clone(value));}
function edit(item){
 if(locked.value)return;invalidateEditor();editId.value=item?.id||null;editRevision.value=item?.revision||null;name.value=item?.name||'';section.value='voice';selectedPreset.value='';
 if(isTemplate.value)replaceObject(templateSettings,item?.settings||newTemplate());else replaceObject(draft,item?.settings||defaults[type.value]);
 selectedMusic.value=false;musicPreview.value=item?.previewUrl||'';error.value='';notice.value='';editing.value=true;baseline.value=serializedEditor();
}
function changeSection(id){if(locked.value||section.value===id)return;invalidateEditor();section.value=id;selectedPreset.value='';}
function fillFromPreset(id){
 if(locked.value||!isTemplate.value)return;const item=presetOptions.value.find(item=>item.id===id);if(!item)return;
 invalidateEditor();replaceObject(activeDraft.value,item.settings);selectedPreset.value=id;
 if(activeSection.value==='music'){selectedMusic.value=false;musicPreview.value=item.previewUrl||'';}
 notice.value='已复制'+types[activeSection.value]+'，原配置后续修改不会影响此模板。';
}
function normalizedSettings(){
 const settings=clone(isTemplate.value?templateSettings:draft),coverSettings=isTemplate.value?settings.cover:type.value==='cover'?settings:null,subtitleSettings=isTemplate.value?settings.subtitle:type.value==='subtitle'?settings:null,musicSettings=isTemplate.value?settings.music:type.value==='music'?settings:null;
 if(coverSettings){if(coverSettings.maskMode!=='custom')coverSettings.maskImageId=null;coverSettings.ipImageId||=null;if(coverSettings.titleFont!=='custom')coverSettings.customFontId=null;}
 if(subtitleSettings&&subtitleSettings.maskMode!=='image')subtitleSettings.maskImageId=null;
 if(musicSettings&&selectedMusic.value)musicSettings.sourcePath='selected';return settings;
}
async function save(asNew=false){
 if(locked.value||!editing.value)return;if(!name.value.trim()){error.value='请输入'+(isTemplate.value?'模板':'配置')+'名称。';return;}
 const version=editorVersion.value,bundle=isTemplate.value;saving.value=true;error.value='';let saveName=name.value.trim();
 try{
  if(asNew&&editId.value){const answer=await ElMessageBox.prompt('请输入新的名称。',bundle?'另存为成套模板':'另存为新配置',{inputValue:saveName+' 副本',confirmButtonText:'另存',cancelButtonText:'取消',inputValidator:value=>!!value?.trim()||'请输入名称'});if(!alive(version))return;saveName=answer.value.trim();}
  const payload={name:saveName,settings:normalizedSettings()};if(!asNew&&editId.value){payload.id=editId.value;if(bundle)payload.expectedRevision=editRevision.value;}if(!bundle)payload.type=type.value;
  const result=bundle?await window.studio.librarySaveTemplate(payload):await window.studio.librarySaveConfig(payload);if(!alive(version))return;if(result.error)throw new Error(result.error);const item=bundle?result.item:result;
  if(bundle)emit('changed');else emit('changed',item.id);await refresh();if(!alive(version))return;finishEdit();notice.value='“'+item.name+'”已保存。';
 }catch(e){if(alive(version)&&e!=='cancel'&&e!=='close')error.value=e.message||String(e);}
 finally{if(!disposed&&(version===editorVersion.value||!editing.value))saving.value=false;}
}
function templateUnavailable(item){return !!(item.missingAssets?.length||item.invalidAssets?.length||item.unavailableReason);}
function templateIssue(item){return [item.unavailableReason,...(item.missingAssets||[]).map(label=>'缺少：'+label),...(item.invalidAssets||[]).map(label=>'不可用：'+label)].filter(Boolean).join('；');}
function useTemplate(item){if(!locked.value&&!templateUnavailable(item))emit('use-template',{id:item.id,expectedRevision:item.revision});}
async function remove(item){
 if(locked.value)return;const bundle=isTemplate.value,version=editorVersion.value;mutating.value=true;error.value='';
 try{
  await ElMessageBox.confirm('删除“'+item.name+'”？'+(bundle&&data.value.defaultTemplateId===item.id?'同时取消默认模板。':'')+'当前草稿和历史任务不受影响。',bundle?'删除成套模板':'删除配置',{type:'warning',confirmButtonText:'删除',cancelButtonText:'取消'});if(disposed||version!==editorVersion.value)return;
  const result=bundle?await window.studio.libraryDeleteTemplate({id:item.id,expectedRevision:item.revision}):await window.studio.libraryDeleteConfig(item.id);if(disposed||version!==editorVersion.value)return;if(result.error)throw new Error(result.error);
  emit('changed');await refresh();if(disposed||version!==editorVersion.value)return;if(editing.value&&editId.value===item.id)finishEdit();notice.value=bundle?'成套模板已删除。':'配置已删除。';
 }catch(e){if(!disposed&&version===editorVersion.value&&e!=='cancel'&&e!=='close')error.value=e.message||String(e);}
 finally{if(!disposed)mutating.value=false;}
}
async function setDefault(item){
 if(locked.value)return;const id=data.value.defaultTemplateId===item.id?null:item.id;if(id&&templateUnavailable(item))return;mutating.value=true;error.value='';
 try{const result=await window.studio.librarySetDefaultTemplate({id});if(disposed)return;if(result.error)throw new Error(result.error);emit('changed');await refresh();if(!disposed)notice.value=id?'已设为默认，仅在新建空白任务时使用。':'已取消默认模板。';}
 catch(e){if(!disposed)error.value=e.message;}finally{if(!disposed)mutating.value=false;}
}
const editedTemplate=computed(()=>data.value.templates.find(item=>item.id===editId.value));
function cardSummary(item){
 if(item.missingAssets?.length)return '缺少：'+item.missingAssets.join('、');const settings=item.settings;
 if(item.type==='voice')return voiceName(settings)+' · '+settings.rate+' 倍';
 if(item.type==='subtitle')return(settings.enabled?'字幕开启':'字幕关闭')+' · '+settings.size+' 号 · '+(settings.color==='yellow'?'黄色':'白色');
 if(item.type==='music')return settings.enabled?(settings.sourcePath?.split(/[\\/]/).pop()||'音乐')+' · '+settings.speed+' 倍':'不使用背景音乐';
 return '标题'+({top:'上方',middle:'居中',bottom:'下方'})[settings.titlePosition]+' · '+(settings.maskMode==='custom'?'图片蒙版':'纯白蒙版');
}
function cardStyle(item){if(item.type==='subtitle')return{color:item.settings.color==='yellow'?'#f2d365':'#fff',fontFamily:item.settings.font};if(item.type==='cover')return{color:item.settings.titleColor,fontWeight:item.settings.titleWeight,background:'#d8d8cf'};return{};}
function bundleSummary(item){const settings=item.settings;return voiceName(settings.voice)+' · '+(settings.subtitle.enabled?'字幕开启':'字幕关闭')+' · '+(settings.music.enabled?'含背景音乐':'无背景音乐')+' · '+settings.videoAspect;}

async function importImage(category){
 if(locked.value)return;const version=editorVersion.value;assetBusy.value=true;error.value='';
 try{const result=await window.studio.libraryImportImage(category);if(disposed||version!==editorVersion.value)return;if(result.error)throw new Error(result.error);if(!result.cancelled){emit('changed');await refresh();if(disposed||version!==editorVersion.value)return;notice.value='图片已上传。';}return result;}
 catch(e){if(!disposed&&version===editorVersion.value)error.value=e.message;}finally{if(!disposed&&version===editorVersion.value)assetBusy.value=false;}
}
async function uploadFor(category){
 const version=editorVersion.value,target=activeSection.value,result=await importImage(category);if(!alive(version)||target!==activeSection.value||!result?.id)return;
 if(category==='ip')activeDraft.value.ipImageId=result.id;else{activeDraft.value.maskMode=target==='subtitle'?'image':'custom';activeDraft.value.maskImageId=result.id;}
}
async function renameImage(item){
 if(locked.value)return;mutating.value=true;error.value='';
 try{const answer=await ElMessageBox.prompt('输入新的图片名称。','重命名',{inputValue:item.name,confirmButtonText:'保存',cancelButtonText:'取消',inputValidator:value=>!!value?.trim()||'请输入名称'});if(disposed)return;const result=await window.studio.libraryRenameImage(item.id,answer.value);if(disposed)return;if(result.error)throw new Error(result.error);emit('changed');await refresh();}
 catch(e){if(!disposed&&e!=='cancel'&&e!=='close')error.value=e.message||String(e);}finally{if(!disposed)mutating.value=false;}
}
async function removeImage(item){
 if(locked.value)return;mutating.value=true;error.value='';
 try{await ElMessageBox.confirm('删除“'+item.name+'”？引用中的图片不能删除，原始上传文件不受影响。','删除图片',{type:'warning',confirmButtonText:'删除',cancelButtonText:'取消'});if(disposed)return;const result=await window.studio.libraryDeleteImage(item.id);if(disposed)return;if(result.error)throw new Error(result.error);emit('changed');await refresh();if(!disposed)notice.value='图片已删除。';}
 catch(e){if(!disposed&&e!=='cancel'&&e!=='close')error.value=e.message||String(e);}finally{if(!disposed)mutating.value=false;}
}
async function importFont(){
 if(locked.value)return;const version=editorVersion.value;assetBusy.value=true;error.value='';
 try{const result=await window.studio.libraryImportFont();if(!alive(version))return;if(result.error)throw new Error(result.error);if(!result.cancelled){emit('changed');await refresh();if(!alive(version))return;activeDraft.value.titleFont='custom';activeDraft.value.customFontId=result.id;}}
 catch(e){if(alive(version))error.value=e.message;}finally{if(!disposed&&version===editorVersion.value)assetBusy.value=false;}
}
async function pickMusic(track){
 if(locked.value)return;const version=editorVersion.value,request=++musicRequest;musicBusy.value=true;error.value='';
 try{const result=typeof track==='string'?await window.studio.librarySelectProjectMusic(track):await window.studio.librarySelectMusic();if(!alive(version)||request!==musicRequest)return;if(result.error)throw new Error(result.error);if(!result.cancelled){stopAudio();selectedMusic.value=true;music.value.enabled=true;music.value.sourcePath='selected';musicPreview.value=result.url;}}
 catch(e){if(alive(version)&&request===musicRequest)error.value=e.message;}finally{if(!disposed&&version===editorVersion.value&&request===musicRequest)musicBusy.value=false;}
}
async function previewVoice(){
 if(voiceUnavailable.value){previewWarning.value='第三方配音服务尚未接入，当前不能试听。';return;}
 if(locked.value||previewBusy.value)return;stopAudio();const version=editorVersion.value,request=++voiceRequest,settings={voice:voice.value.voice,rate:voice.value.rate};previewBusy.value=true;previewWarning.value='';voicePreview.value='';
 try{const result=await window.studio.previewVoice(settings.voice,settings.rate);if(!alive(version)||request!==voiceRequest)return;if(result.error)throw new Error(result.error);voicePreview.value=result.url;await nextTick();if(!alive(version)||request!==voiceRequest)return;await voiceAudio.value?.play();if(!alive(version)||request!==voiceRequest)return;}
 catch(e){if(alive(version)&&request===voiceRequest)previewWarning.value=e.message||'配音试听暂不可用。';}finally{if(!disposed&&version===editorVersion.value&&request===voiceRequest)previewBusy.value=false;}
}
async function syncMusic(){
 const version=editorVersion.value;await nextTick();if(!alive(version)||!musicAudio.value)return;
 musicAudio.value.volume=Math.max(0,Math.min(1,music.value.volume));musicAudio.value.playbackRate=music.value.speed;musicAudio.value.preservesPitch=true;
}
async function playMusic(){
 if(locked.value||!musicPreview.value)return;const version=editorVersion.value,request=++musicRequest;stopAudio();previewWarning.value='';
 try{await syncMusic();if(!alive(version)||request!==musicRequest)return;await musicAudio.value?.play();if(!alive(version)||request!==musicRequest)return;}
 catch(e){if(alive(version)&&request===musicRequest)previewWarning.value=e.message||'音乐试听暂不可用。';}
}
watch(()=>[voice.value?.voice,voice.value?.rate,voice.value?.provider,voice.value?.connectionId],()=>{voiceRequest++;previewBusy.value=false;voicePreview.value='';stopAudio();},{flush:'sync'});
watch(()=>[music.value.volume,music.value.speed,musicPreview.value,editing.value],syncMusic);
const sampleTitleStyle=computed(()=>{
 const settings=cover.value,color=/^#[0-9a-f]{6}$/i.test(settings.titleColor||'')?settings.titleColor:'#161616',rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)),light='#'+rgb.map(c=>Math.round(c*.45+255*.55).toString(16).padStart(2,'0')).join('');
 const shadow={plain:'none',shadow:'2px 2px 2px #0009',stereo:'3px 3px #1e2326',double:'-2px 0 #00b7ca, 2px 0 #ef4a6a',gradient:'none'};
 return{top:({top:'20%',middle:'50%',bottom:'70%'})[settings.titlePosition],textAlign:settings.titleAlign,color,fontFamily:settings.titleFont==='custom'?'LibraryPreviewFont-'+settings.customFontId:settings.titleFont,fontSize:(settings.titleSize/1080*100)+'cqw',fontWeight:settings.titleWeight,WebkitTextStroke:settings.titleOutline?'0.4px '+(rgb.reduce((a,b)=>a+b,0)<384?'#fff':'#000'):'0',textShadow:shadow[settings.titleEffect],backgroundImage:settings.titleEffect==='gradient'?'linear-gradient(90deg,'+color+','+light+')':'none',WebkitBackgroundClip:settings.titleEffect==='gradient'?'text':'border-box',WebkitTextFillColor:settings.titleEffect==='gradient'?'transparent':color};
});
const subtitleBottom=computed(()=>(({low:12,bottom:25,raised:45,higher:65})[subtitle.value.position]/384*100)+'%');
const subtitleBandStyle=computed(()=>({height:((subtitle.value.size*2.2+8)/384*100)+'%',bottom:subtitleBottom.value,opacity:subtitle.value.maskOpacity/100,backgroundColor:subtitle.value.maskMode==='color'?subtitle.value.maskColor:'transparent',backgroundImage:subtitle.value.maskMode==='image'&&subtitle.value.maskImageId?'url("'+(data.value.images.find(item=>item.id===subtitle.value.maskImageId)?.url||'')+'")':'none'}));
watch(()=>[cover.value.titleFont,cover.value.customFontId,editorVersion.value,editing.value],async([font,id])=>{
 const request=++fontRequest,version=editorVersion.value;if(!editing.value||font!=='custom'||!id)return;
 try{const result=await window.studio.libraryPreviewFont(id);if(!alive(version)||request!==fontRequest)return;if(result.error)throw new Error(result.error);const face=new FontFace('LibraryPreviewFont-'+id,new Uint8Array(result.bytes));await face.load();if(!alive(version)||request!==fontRequest)return;if(previewFace)document.fonts.delete(previewFace);document.fonts.add(face);previewFace=face;}
 catch(e){if(alive(version)&&request===fontRequest)previewWarning.value='字体预览不可用：'+e.message;}
});
function queueCoverPreview(){
 coverRevision++;renderedCover.value='';coverRenderError.value='';clearTimeout(coverTimer);if(!hasCoverPreview.value||!props.hasCoverVideo){coverRenderBusy.value=false;return;}coverRenderBusy.value=true;coverTimer=setTimeout(renderCoverPreview,400);
}
async function renderCoverPreview(){
 if(coverRunning||disposed||!hasCoverPreview.value||!props.hasCoverVideo)return;coverRunning=true;const revision=coverRevision,version=editorVersion.value,settings=clone(cover.value);
 if(settings.maskMode!=='custom')settings.maskImageId=null;settings.ipImageId||=null;if(settings.titleFont!=='custom')settings.customFontId=null;
 try{const result=await window.studio.libraryCoverPreview({settings,title:props.coverTitle,platform:coverPreviewPlatform.value});if(!alive(version)||revision!==coverRevision)return;if(result.error)coverRenderError.value=result.error;else renderedCover.value=result.url;}
 catch(e){if(alive(version)&&revision===coverRevision)coverRenderError.value='封面预览失败：'+e.message;}
 finally{coverRunning=false;if(disposed)return;if(revision!==coverRevision&&hasCoverPreview.value&&props.hasCoverVideo){clearTimeout(coverTimer);coverTimer=setTimeout(renderCoverPreview,50);}else coverRenderBusy.value=false;}
}
watch(()=>[editing.value,type.value,editorVersion.value,JSON.stringify(cover.value),props.coverTitle,props.hasCoverVideo,coverPreviewPlatform.value],queueCoverPreview);
onBeforeUnmount(()=>{disposed=true;invalidateEditor();listRequest++;connectionListRequest++;coverRevision++;clearTimeout(coverTimer);if(previewFace)document.fonts.delete(previewFace);emit('dirty',false);});
</script>

<template>
  <div class="library">
    <div class="library-heading">
      <div><p class="kicker">YOUR CREATIVE LIBRARY</p><h1>{{ editing ? '编辑' + types[type] : '把喜欢的，留在这里' }}</h1><p>{{ editing ? (isTemplate ? '完整保存五项制作配置；当前草稿和历史任务不受影响。' : '配置单独保存，可在创建视频时选择。') : '管理成套模板、配音、字幕、音乐、封面和图片素材。' }}</p></div>
      <el-button v-if="editing" :disabled="locked" @click="cancelEdit">返回素材库</el-button>
      <div v-else-if="type!=='images'" class="heading-actions"><el-button :disabled="locked || loading" @click="refresh">刷新</el-button><el-button class="new-action" :disabled="locked || loading" @click="edit()"><el-icon><Plus /></el-icon>新建{{ types[type] }}</el-button></div>
      <div v-else><el-button :disabled="locked" @click="importImage('background')">上传背景图</el-button><el-button class="new-action" :disabled="locked" @click="importImage('ip')">上传 IP 图片</el-button></div>
    </div>
    <el-alert v-if="error" :title="error" type="error" closable @close="error=''"/><el-alert v-if="props.externalError" :title="props.externalError" type="error" :closable="false"/>
    <el-button v-if="error && editing && isTemplate && editId" class="reload-template" :disabled="locked" @click="reloadTemplate">重新读取已保存模板</el-button>
    <el-alert v-if="notice" :title="notice" type="success" closable @close="notice=''"/><el-alert v-for="warning in data.warnings" :key="warning" :title="warning" type="warning" :closable="false"/>
    <el-alert v-if="connectionsWarning && (type==='voice' || (isTemplate && activeSection==='voice'))" :title="'服务连接暂不可用：'+connectionsWarning" type="warning" :closable="false"/>
    <template v-if="!editing">
      <nav class="library-tabs" aria-label="素材分类"><button v-for="tab in tabs" :key="tab.id" :disabled="locked" :class="{active:type===tab.id}" @click="switchType(tab.id)">{{ tab.label }}</button></nav>
      <div class="library-row"><div><h2>{{ tabs.find(item=>item.id===type)?.label }}</h2><p class="helper">{{ type==='images' ? '图片复制保存在本机；可按用途筛选。' : isTemplate ? '一次套用配音、字幕、背景音乐、封面样式和视频比例。默认仅用于新建空白任务。' : '每项配置独立保存，可随时修改或另存。' }}</p></div></div>
      <div v-if="type==='images'" class="image-filters"><button v-for="filter in [{id:'all',label:'全部'},{id:'background',label:'背景图'},{id:'ip',label:'IP 图片'}]" :key="filter.id" :disabled="locked" :class="{active:imageFilter===filter.id}" @click="imageFilter=filter.id">{{ filter.label }}</button></div>
      <div v-if="loading" class="empty-state">正在读取素材库…</div>
      <template v-else-if="isTemplate">
        <div v-if="!current.length" class="empty-state">还没有成套模板。新建后可完整保存五项制作配置。</div>
        <div v-else class="library-grid template-grid"><article v-for="item in current" :key="item.id" class="library-card template-card" :data-template-id="item.id">
          <div class="card-preview template-card-preview"><span class="aspect-mark">{{ item.settings.videoAspect }}</span><span>成套模板</span><span v-if="data.defaultTemplateId===item.id" class="default-mark">默认</span></div>
          <div class="card-body"><strong class="item-name" :title="item.name">{{ item.name }}</strong><p class="template-summary">{{ bundleSummary(item) }}</p><p class="helper">配音 · 字幕 · 音乐 · 封面 · 比例 · 修订 {{ item.revision }}</p><p v-if="templateUnavailable(item)" class="missing" role="status">{{ templateIssue(item) }}</p>
            <div class="card-actions"><el-button link type="primary" :disabled="locked || templateUnavailable(item)" @click="useTemplate(item)">选用</el-button><el-button link :disabled="locked" @click="edit(item)">编辑</el-button><el-button link type="danger" :disabled="locked" @click="remove(item)">删除</el-button></div>
            <el-button class="default-action" link :disabled="locked || (data.defaultTemplateId!==item.id && templateUnavailable(item))" @click="setDefault(item)">{{ data.defaultTemplateId===item.id ? '取消默认' : '设为默认' }}</el-button>
          </div>
        </article></div>
      </template>
      <template v-else-if="type!=='images'">
        <div v-if="!current.length" class="empty-state">还没有{{ types[type] }}。点击右上角新建。</div>
        <div v-else class="library-grid"><article v-for="item in current" :key="item.id" class="library-card">
          <div class="card-preview" :style="cardStyle(item)"><el-icon v-if="type==='voice'" aria-hidden="true"><Microphone /></el-icon><el-icon v-else-if="type==='music'" aria-hidden="true"><Headset /></el-icon><span>{{ type==='voice' ? '配音' : type==='subtitle' ? '这里是字幕预览' : type==='music' ? '背景音乐' : '封面标题' }}</span></div>
          <div class="card-body"><strong class="item-name" :title="item.name">{{ item.name }}</strong><p class="helper">{{ cardSummary(item) }}</p><p v-if="item.unavailableReason" class="missing">{{ item.unavailableReason }}</p><div class="card-actions"><el-button link type="primary" :disabled="locked || !!item.unavailableReason" @click="emit('use',item)">选用</el-button><el-button link :disabled="locked" @click="edit(item)">编辑</el-button><el-button link type="danger" :disabled="locked" @click="remove(item)">删除</el-button></div></div>
        </article></div>
      </template>
      <template v-else>
        <div v-if="!images.length" class="empty-state">暂无图片，上传背景图或个人 IP 图片后会显示在这里。</div>
        <div v-else class="library-grid image-grid"><article v-for="item in images" :key="item.id" class="library-card"><el-image v-if="!item.missing" class="image-thumb" :src="item.url" :preview-src-list="[item.url]" preview-teleported fit="cover"/><div v-else class="image-thumb missing">图片文件缺失</div><div class="card-body"><strong class="item-name" :title="item.name">{{ item.name }}</strong><p class="helper">{{ item.category==='ip' ? 'IP 图片' : '背景图' }}</p><div class="card-actions"><el-button link :disabled="locked" @click="renameImage(item)">重命名</el-button><el-button link type="danger" :disabled="locked" @click="removeImage(item)">删除</el-button></div></div></article></div>
      </template>
    </template>
    <section v-else class="editor has-preview" :class="{'template-editor':isTemplate}">
      <div class="editor-fields">
        <label :for="isTemplate ? 'template-name' : 'config-name'">{{ isTemplate ? '模板名称' : '配置名称' }}</label><el-input :id="isTemplate ? 'template-name' : 'config-name'" v-model="name" :disabled="locked" maxlength="60" show-word-limit placeholder="例如：日常讲解"/>
        <p v-if="isTemplate" class="helper template-version">{{ editId ? '修订 ' + editRevision + ' · 保存后生成新修订' : '新模板 · 保存完整五项配置' }}<span v-if="dirty"> · 尚未保存</span></p>
        <nav v-if="isTemplate" class="template-sections" aria-label="模板配置分组"><button v-for="entry in sections" :key="entry.id" :class="{active:section===entry.id}" :disabled="locked" @click="changeSection(entry.id)">{{ entry.label }}</button></nav>
        <div v-if="isTemplate && activeSection!=='aspect'" class="preset-copy"><label>从已有{{ types[activeSection] }}填入</label><el-select v-model="selectedPreset" :disabled="locked || !presetOptions.length" clearable placeholder="复制配置，不建立关联" @change="fillFromPreset"><el-option v-for="item in presetOptions" :key="item.id" :value="item.id" :label="item.name"/></el-select><p class="helper">填入后可单独调整，不会修改原配置。</p></div>
        <LibraryConfigFields v-if="activeSection!=='aspect'" :key="activeSection" :model="activeDraft" :type="activeSection" :voices="props.voices" :connections="connections" :fonts="props.fonts" :imported-fonts="data.fonts" :background-images="backgroundImages" :ip-images="ipImages" :project-music="props.projectMusic" :selected-music="selectedMusic" :disabled="locked" @manage-connections="openConnections" @import-font="importFont" @upload="uploadFor" @pick-music="pickMusic" @pick-project-music="pickMusic"/>
        <div v-else class="aspect-fields"><label>视频比例</label><el-select v-model="templateSettings.videoAspect" :disabled="locked"><el-option v-for="ratio in ['9:16','16:9','4:3','1:1','3:4']" :key="ratio" :value="ratio" :label="ratio"/></el-select><p class="helper">用于成片画幅；平台封面比例由所选平台决定。</p></div>
      </div>
      <div class="live-sample" :class="{'bundle-preview':isTemplate}">
        <el-alert v-if="previewWarning" :title="previewWarning" type="warning" :closable="false"/>
        <div v-if="(isTemplate && ['subtitle','aspect'].includes(activeSection)) || type==='subtitle'" class="preview-block">
          <div class="live-heading"><small>PREVIEW</small><strong>画幅与字幕 · {{ videoAspect }}</strong><p>{{ props.previewVideoUrl ? '使用当前原片预览字幕位置' : '未选择原视频，当前为样式示意' }}</p></div>
          <div class="live-phone frame-preview" :style="{aspectRatio:videoAspect.replace(':',' / ')}"><video v-if="props.previewVideoUrl" :src="props.previewVideoUrl" muted preload="metadata" @loadedmetadata="positionPreviewFrame"/><span v-else class="frame-placeholder">画幅示意</span><div v-if="subtitle.enabled && subtitle.maskEnabled" class="sample-band" :style="subtitleBandStyle"></div><span v-if="subtitle.enabled" class="sample-subtitle" :style="{color:subtitle.color==='yellow'?'#ffff00':'#fff',fontFamily:subtitle.font,fontSize:Math.max(10,subtitle.size*.8)+'px',bottom:subtitleBottom}">这里是字幕预览</span></div>
          <p class="helper">{{ subtitle.enabled ? '字幕位置示意，实际以视频合成为准。' : '字幕已关闭，成片不显示字幕。' }}</p>
        </div>
        <div v-if="(isTemplate && activeSection==='cover') || type==='cover'" class="preview-block">
          <div class="live-heading"><small>PREVIEW</small><strong>封面样式</strong><p>{{ props.hasCoverVideo ? '原视频首帧与实际封面渲染' : '未选择原视频，当前为样式示意' }}</p></div>
          <div class="preview-platform"><button v-for="option in [{id:'xiaohongshu',name:'小红书 3:4'},{id:'douyin',name:'抖音 9:16'},{id:'shipinhao',name:'视频号 9:16'}]" :key="option.id" :disabled="locked" :class="{active:coverPreviewPlatform===option.id}" @click="coverPreviewPlatform=option.id">{{ option.name }}</button></div>
          <div class="live-phone" :style="{aspectRatio:coverPreviewPlatform==='xiaohongshu'?'3 / 4':'9 / 16'}">
            <template v-if="props.hasCoverVideo"><img v-if="renderedCover" class="rendered-cover" :src="renderedCover" alt="按当前配置生成的封面预览"/><div v-else class="render-status" role="status">{{ coverRenderBusy ? '正在生成真实封面预览…' : coverRenderError || '预览不可用' }}</div></template>
            <template v-else><img v-if="cover.maskMode==='custom' && cover.maskImageId" class="sample-mask" :src="data.images.find(item=>item.id===cover.maskImageId)?.url" :style="{opacity:cover.maskOpacity/100}" alt=""/><div v-else class="sample-mask" :style="{background:'#fff',opacity:cover.maskOpacity/100}"></div><div class="sample-title" :style="sampleTitleStyle">{{ props.coverTitle || '封面标题预览' }}</div><img v-if="cover.ipImageId" class="sample-ip" :src="data.images.find(item=>item.id===cover.ipImageId)?.url" :style="{width:cover.logoSize+'%',left:cover.logoPosition==='left'?'5%':cover.logoPosition==='center'?'50%':'auto',right:cover.logoPosition==='right'?'5%':'auto',transform:cover.logoPosition==='center'?'translateX(-50%)':'none'}" alt=""/></template>
          </div><p class="helper">封面比例按平台显示；不生成整段视频。</p>
        </div>
        <div v-if="(isTemplate && activeSection==='voice') || type==='voice'" class="preview-block">
          <div class="live-heading"><small>VOICE</small><strong>试听配音</strong><p>{{ voiceName(voice) }} · {{ voice.rate }} 倍</p></div>
          <div class="sound-preview"><el-button round :disabled="locked || voiceUnavailable" :loading="previewBusy" @click="previewVoice"><el-icon><VideoPlay /></el-icon>试听音色</el-button><audio v-if="voicePreview" ref="voiceAudio" :src="voicePreview" controls/><span v-if="voiceUnavailable">该服务尚未接入，当前不能试听。</span><span v-else-if="!voicePreview">使用固定示例文字试听</span><span v-if="!voiceUnavailable && !props.voices.some(item=>item.id===voice.voice)">当前音色尚未在音色目录中确认</span></div>
        </div>
        <div v-if="(isTemplate && activeSection==='music') || type==='music'" class="preview-block">
          <div class="live-heading"><small>BGM</small><strong>试听背景音乐</strong><p>{{ music.enabled ? '音量 ' + Math.round(music.volume*100) + '% · ' + music.speed + ' 倍' : '背景音乐已关闭，不参与制作' }}</p></div>
          <div class="sound-preview"><el-button round :disabled="locked || !musicPreview" @click="playMusic"><el-icon><VideoPlay /></el-icon>试听音乐</el-button><audio v-if="musicPreview" ref="musicAudio" :src="musicPreview" controls @loadedmetadata="syncMusic"/><span v-else>未选择音乐，可在背景音乐分组选择</span></div>
        </div>
      </div>
      <div class="editor-actions">
        <div v-if="isTemplate && editedTemplate" class="template-edit-actions"><el-button :disabled="locked || dirty || (data.defaultTemplateId!==editId && templateUnavailable(editedTemplate))" @click="setDefault(editedTemplate)">{{ data.defaultTemplateId===editId ? '取消默认' : '设为默认' }}</el-button><el-button type="danger" plain :disabled="locked" @click="remove(editedTemplate)">删除模板</el-button><span v-if="dirty" class="helper">保存后可设为默认</span></div>
        <el-button :disabled="locked" @click="cancelEdit">取消</el-button><el-button v-if="editId" :disabled="locked" @click="save(true)">另存为{{ isTemplate ? '新模板' : '新配置' }}</el-button><el-button type="primary" :disabled="locked" :loading="saving" @click="save(false)">保存{{ isTemplate ? '模板' : '配置' }}</el-button>
      </div>
    </section>
    <TtsConnectionsDialog v-model="connectionsOpen" :disabled="props.disabled" @changed="connectionsChanged"/>
  </div>
</template>

<style scoped>
.heading-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.heading-actions .el-button+.el-button{margin-left:0}.reload-template{margin:8px 0 12px}

.new-action{background:#252625;color:#fff;border:0;border-radius:22px;padding:0 22px;min-height:36px}.new-action:hover{background:#3b3c38;color:#fff}.library-heading,.library-row{display:flex;justify-content:space-between;align-items:center;gap:12px}.library-heading{margin-bottom:14px}.library-heading h1{margin:3px 0;font-size:22px}.library-heading p{margin:0;color:#837c70;font-size:13px}.library-heading .kicker{font-size:10px;letter-spacing:.14em}.library-tabs,.image-filters,.template-sections{display:flex;gap:6px;flex-wrap:wrap;margin:7px 0 13px}.library-tabs button,.image-filters button,.template-sections button{border:0;background:transparent;border-radius:20px;padding:7px 14px;color:#625e56;cursor:pointer}.library-tabs .active,.image-filters .active,.template-sections .active{background:#242724;color:#fff}.library-row h2{font-size:17px;margin:0}.library-row .helper{margin:5px 0 10px}.library-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}.library-card{background:#faf9f5;border-radius:12px;padding:8px;min-width:0}.card-preview{height:72px;background:#292d2a;border-radius:8px;color:#f4ede0;display:flex;align-items:center;justify-content:center;gap:8px;font-size:14px}.card-preview .el-icon{font-size:20px}.card-body{padding:8px 3px 2px;overflow-wrap:anywhere}.card-body .helper{margin:4px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.card-actions{display:flex;flex-wrap:wrap;gap:12px}.card-actions .el-button+.el-button{margin-left:0}.image-thumb{width:100%;height:105px;border-radius:8px;background:#e6e3da;display:grid;place-items:center}.missing{font-size:12px;color:#8b5a4a}.item-name{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.empty-state{background:#efede6;border-radius:12px;padding:24px 18px;text-align:center;color:#817b70;font-size:13px}.helper{font-size:12px;color:#837c70;line-height:1.5}.editor{max-width:1140px;padding:0}.editor.has-preview{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(200px,1fr);gap:14px;align-items:start;background:transparent}.editor-fields{min-width:0;background:#faf9f5;border-radius:16px;padding:16px}.editor-fields>label{display:block;margin-bottom:5px}.has-preview>.live-sample{grid-column:2;grid-row:1}.has-preview>.editor-actions{grid-column:1 / -1;margin-top:0}.editor-actions{display:flex;justify-content:flex-end;align-items:center;flex-wrap:wrap;gap:8px;margin-top:32px}.editor-actions .el-button+.el-button{margin-left:0}.live-sample{min-width:0;display:flex;flex-direction:column;align-items:center;gap:16px;background:#242524;padding:16px;border-radius:16px;min-height:310px;justify-content:center}.live-sample .helper{color:#b7b6a9;margin:0;font-size:11px}.live-heading{align-self:stretch;color:#f3f1e9}.live-heading small,.live-heading strong{display:block}.live-heading small{color:#aaa99e;letter-spacing:.12em;font-size:10px}.live-heading strong{margin-top:4px;font-size:16px}.live-heading p{margin:4px 0;font-size:11px;color:#aaa99e}.sound-preview{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:#343835;border-radius:14px;width:100%;min-height:120px;padding:12px;color:#bcbdb3;font-size:12px;box-sizing:border-box}.sound-preview audio{width:100%;max-width:100%;height:36px}.rendered-cover{display:block;width:100%;height:100%;object-fit:contain}.render-status{height:100%;display:grid;place-items:center;padding:12px;text-align:center;color:#c7c7bd;font-size:12px;overflow-wrap:anywhere}.preview-platform{display:flex;justify-content:center;gap:4px;flex-wrap:wrap}.preview-platform button{border:0;border-radius:12px;padding:5px 8px;background:#3a3b37;color:#ccc;font-size:11px;cursor:pointer}.preview-platform button.active{background:#d18a68;color:white}.live-phone{container-type:inline-size;position:relative;overflow:hidden;width:min(100%,145px);aspect-ratio:9/16;border-radius:10px;background:#343936;align-self:center}.sample-mask{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.sample-title{position:absolute;left:8%;right:8%;transform:translateY(-50%);overflow-wrap:anywhere;line-height:1.3}.sample-ip{position:absolute;bottom:4%;height:35%;object-fit:contain}.sample-band{position:absolute;left:0;right:0;background-size:cover;background-position:center}.sample-subtitle{position:absolute;left:5%;right:5%;text-align:center;padding:3px;text-shadow:1px 1px #000}.el-button .el-icon{font-size:16px;margin-right:5px}
.template-grid{grid-template-columns:repeat(auto-fill,minmax(235px,1fr))}.template-card-preview{position:relative}.aspect-mark{padding:6px;border:1px solid #b7b6a9;border-radius:4px;font-size:11px}.default-mark{position:absolute;right:8px;top:8px;padding:3px 7px;border-radius:10px;background:#f3dfcc;color:#7e3e20;font-size:11px}.template-summary{font-size:12px;line-height:1.5;margin:8px 0;color:#625e56}.default-action{margin-top:8px}.template-sections{margin:16px 0 12px;padding:4px;background:#eeece5;border-radius:16px}.template-sections button{padding:7px 10px}.preset-copy{padding-bottom:12px;border-bottom:1px solid #e5ddd2}.preset-copy>label,.aspect-fields>label{display:block;font-size:12px;margin-bottom:5px}.preset-copy :deep(.el-select),.aspect-fields :deep(.el-select){width:100%}.preset-copy .helper{margin-bottom:0}.template-version{margin:8px 0}.aspect-fields{margin-top:16px}.preview-block{min-width:0;display:flex;flex-direction:column;gap:8px;width:100%}.bundle-preview{justify-content:flex-start}.bundle-preview .preview-block+.preview-block{border-top:1px solid #55534f;padding-top:14px}.bundle-preview .live-phone{width:min(100%,125px)}.frame-preview{width:min(100%,175px)}.frame-preview video{width:100%;height:100%;object-fit:contain;display:block}.frame-placeholder{position:absolute;inset:0;display:grid;place-items:center;color:#b7b6a9;font-size:12px}.template-edit-actions{margin-right:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.template-edit-actions .helper{margin:0}button:disabled{cursor:not-allowed;opacity:.55}
@media(max-height:850px){.editor-fields{padding:12px 16px}.live-sample{min-height:270px}.library-heading{margin-bottom:10px}}
@media(max-width:1000px){.editor.template-editor{grid-template-columns:1fr}.template-editor>.live-sample{grid-column:1;grid-row:auto}.template-editor>.editor-actions{grid-column:1}.bundle-preview{display:flex;align-items:center}.bundle-preview .preview-block+.preview-block{border-top:0;padding-top:0}.bundle-preview>.el-alert{grid-column:1 / -1}}
@media(max-width:760px){.editor.has-preview{grid-template-columns:1fr}.has-preview>.live-sample{grid-column:1;grid-row:auto}.has-preview>.editor-actions{grid-column:1}.library-heading,.library-row{align-items:flex-start;flex-direction:column;gap:8px}.library-grid{grid-template-columns:repeat(auto-fill,minmax(160px,1fr))}.template-grid{grid-template-columns:repeat(auto-fill,minmax(215px,1fr))}.editor-actions{justify-content:flex-start}.template-edit-actions{flex-basis:100%}}
</style>
