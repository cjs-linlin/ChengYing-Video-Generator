<script setup>
import { DEFAULT_COVER_FONT, ensureBuiltinCoverFont } from './cover-fonts.mjs';
import { subtitleBoxPreviewStyle, subtitleMaskPreviewStyle } from './subtitle-mask.mjs';
import { coverMaskStyle, isImageCoverMask } from './cover-mask.mjs';
import { ttsProfileFromVoice } from './tts-profile.mjs';
import { ref, reactive, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { voiceLabel } from './voice-label.js';
import { ElMessageBox } from 'element-plus';
import { Plus, VideoPlay, Microphone, Headset } from '@element-plus/icons-vue';
import LibraryConfigFields from './LibraryConfigFields.vue';
import ConfigRow from './library/ConfigRow.vue';
import LibraryCard from './library/LibraryCard.vue';
import HomeIconButton from './home/HomeIconButton.vue';
import HomePagination from './home/HomePagination.vue';
import StudioIcon from './StudioIcon.vue';
import './library/library-theme.css';
import TtsConnectionsDialog from './TtsConnectionsDialog.vue';
import { feedbackRef, useToastFeedback } from './feedback/useToastFeedback.mjs';
const props=defineProps({initialTab:{type:String,default:'template'},voices:{type:Array,default:()=>[]},fonts:{type:Array,default:()=>[]},projectMusic:{type:Array,default:()=>[]},externalError:{type:String,default:''},coverTitle:{type:String,default:''},hasCoverVideo:Boolean,previewVideoUrl:{type:String,default:''},disabled:Boolean});
const emit=defineEmits(['changed','use','use-template','dirty']);
const libraryMessages={confirm:(text,title,options)=>ElMessageBox.confirm(text,title,{...options,customClass:'library-floating'}),prompt:(text,title,options)=>ElMessageBox.prompt(text,title,{...options,customClass:'library-floating'})};
const clone=value=>JSON.parse(JSON.stringify(value));
const defaults={
 voice:{voice:'zh-CN-XiaoxiaoNeural',rate:1},
 subtitle:{enabled:true,font:'Microsoft YaHei',size:14,color:'white',position:'bottom',maskEnabled:true,maskMode:'color',maskColor:'#000000',maskOpacity:50,maskImageId:null},
 music:{enabled:false,sourcePath:null,volume:.15,speed:1,fadeOut:1.5,category:'通用'},
 cover:{maskMode:'bottom-gradient',maskColor:'#000000',maskOpacity:50,maskImageId:null,ipImageId:null,logoPosition:'right',logoSize:22,titlePosition:'middle',titleAlign:'center',titleColor:'#FFFFFF',titleFont:DEFAULT_COVER_FONT,customFontId:null,titleSize:84,titleWeight:'bold',titleOutline:true,titleEffect:'plain'}
};
const newTemplate=()=>({...clone(defaults),videoAspect:'9:16'});
const tabs=[{id:'template',label:'成套模板'},{id:'voice',label:'配音'},{id:'subtitle',label:'字幕'},{id:'music',label:'背景音乐'},{id:'cover',label:'封面'},{id:'images',label:'图片素材'}];
const sections=[{id:'voice',label:'配音'},{id:'subtitle',label:'字幕'},{id:'music',label:'背景音乐'},{id:'cover',label:'封面样式'},{id:'aspect',label:'视频比例'}];
const types={template:'成套模板',voice:'配音配置',subtitle:'字幕样式',music:'背景音乐',cover:'封面样式'};
const type=ref(tabs.some(tab=>tab.id===props.initialTab)?props.initialTab:'template'),section=ref('voice'),data=ref({configs:[],images:[],fonts:[],templates:[],defaultTemplateId:null,warnings:[]});
const loading=ref(false),saving=ref(false),mutating=ref(false),assetBusy=ref(false),musicBusy=ref(false),editing=ref(false),editId=ref(null),editRevision=ref(null),name=ref('');
const draft=reactive({}),templateSettings=reactive(newTemplate()),selectedPreset=ref(''),imageFilter=ref('all'),notice = feedbackRef(''),error = feedbackRef(''),previewWarning = feedbackRef(''),baseline=ref('');
const selectedMusic=ref(false),musicPreview=ref(''),voicePreview=ref(''),previewBusy=ref(false),voiceAudio=ref(null),musicAudio=ref(null),editorVersion=ref(0);
const musicRenderedPreview=ref('');
const connections=ref([]),connectionsOpen=ref(false),connectionsWarning=ref('');let connectionListRequest=0;
const coverPreviewPlatform=ref('xiaohongshu'),renderedCover=ref(''),coverRenderBusy=ref(false),coverRenderError=ref('');
let disposed=false,voiceRequest=0,musicRequest=0,fontRequest=0,listRequest=0,coverRevision=0,coverTimer=null,coverRunning=false,previewFace=null;
const isTemplate=computed(()=>type.value==='template');
const musicFilter=ref('all');
const activeSection=computed(()=>isTemplate.value?section.value:type.value);
const activeDraft=computed(()=>isTemplate.value?templateSettings[section.value]||{}:draft);
const locked=computed(()=>props.disabled||saving.value||mutating.value||assetBusy.value||musicBusy.value||connectionsOpen.value);
const current=computed(()=>isTemplate.value?data.value.templates:data.value.configs.filter(item=>item.type===type.value&&(type.value!=='music'||musicFilter.value==='all'||item.settings.category===musicFilter.value)));
const presetOptions=computed(()=>data.value.configs.filter(item=>item.type===activeSection.value));
const images=computed(()=>data.value.images.filter(item=>imageFilter.value==='all'||item.category===imageFilter.value));
const currentPage=ref(1),listAudio=ref(null),listAudioUrl=ref(''),listAuditionBusy=ref(false),auditioningId=ref(''),imagePreview=ref(null);
let listAuditionRequest=0,listMusicRequestId=null,editorMusicRequestId=null;
function releaseMusicPreview(which){const id=which==='list'?listMusicRequestId:editorMusicRequestId;if(which==='list')listMusicRequestId=null;else editorMusicRequestId=null;if(id)window.studio.releaseLibraryMusic(id).catch(()=>{});}
const listItems=computed(()=>type.value==='images'?images.value:current.value);
const pageCount=computed(()=>Math.max(1,Math.ceil(listItems.value.length/8)));
const visibleItems=computed(()=>listItems.value.slice((currentPage.value-1)*8,currentPage.value*8));
watch(pageCount,count=>{currentPage.value=Math.min(currentPage.value,count);},{flush:'sync'});
watch([type,imageFilter],()=>{currentPage.value=1;});
watch(musicFilter,()=>{currentPage.value=1;});
watch([type,currentPage,imageFilter],invalidateListAudio);
function invalidateListAudio(){releaseMusicPreview('list');listAuditionRequest++;listAuditionBusy.value=false;auditioningId.value='';listAudioUrl.value='';listAudio.value?.pause();}
function selectItem(item){if(locked.value)return;if(type.value==='images'){if(!item.missing)imagePreview.value=item;}else if(isTemplate.value)edit(item);else if(!item.unavailableReason&&!item.missingAssets?.length)emit('use',item);}
function listUnavailable(item){return type.value==='images'?item.missing:isTemplate.value?templateUnavailable(item):!!(item.unavailableReason||item.missingAssets?.length);}
function listStatus(item){return type.value==='images'?(item.missing?'文件缺失':''):isTemplate.value?(templateUnavailable(item)?templateIssue(item):''):item.unavailableReason|| (item.missingAssets?.length?'素材缺失':'');}
function listSummary(item){return type.value==='images'?(item.category==='ip'?'IP 图片':'背景图'):isTemplate.value?bundleSummary(item):cardSummary(item);}
function listAuditionDisabled(item,kind){const settings=isTemplate.value?item.settings?.[kind]:item.settings;return locked.value||listUnavailable(item)||(kind==='voice'?settings?.provider==='connection'&&!connections.value.some(connection=>connection.id===settings.connectionId&&connection.implemented&&connection.hasKey):!settings?.enabled||!item.previewUrl);}
async function auditionListItem(item,kind){
 if(listAuditionDisabled(item,kind))return;invalidateListAudio();stopAudio();const request=++listAuditionRequest;listAuditionBusy.value=true;auditioningId.value=item.id;error.value='';
 const settings=isTemplate.value?item.settings[kind]:item.settings;
 const musicId=kind==='music'?crypto.randomUUID():null;if(musicId)listMusicRequestId=musicId;
 const valid=()=>!disposed&&!editing.value&&request===listAuditionRequest;
 try{const result=kind==='voice'?await window.studio.previewVoice(settings.voice,settings.rate,ttsProfileFromVoice(settings)):await window.studio.previewLibraryMusic({id:musicId,url:item.previewUrl,volume:settings.volume,speed:settings.speed,fadeOut:settings.fadeOut ?? 1.5});if(!valid())return;if(result.error)throw new Error(result.error);if(!result.url)throw new Error('试听文件不可用');listAudioUrl.value=result.url;await nextTick();if(!valid())return;listAudio.value.volume=1;listAudio.value.playbackRate=1;await listAudio.value.play();}
 catch(e){if(valid()){error.value='试听失败：'+e.message;auditioningId.value='';}}
 finally{if(valid())listAuditionBusy.value=false;}
}
const backgroundImages=computed(()=>data.value.images.filter(item=>item.category==='background'));
const ipImages=computed(()=>data.value.images.filter(item=>item.category==='ip'));
const cover=computed(()=>isTemplate.value?templateSettings.cover:type.value==='cover'?draft:defaults.cover);
const subtitle=computed(()=>isTemplate.value?templateSettings.subtitle:type.value==='subtitle'?draft:defaults.subtitle);
const voice=computed(()=>isTemplate.value?templateSettings.voice:draft);
const voiceUnavailable=computed(()=>voice.value?.provider==='connection'&&!connections.value.some(item=>item.id===voice.value.connectionId&&item.implemented&&item.hasKey));
function voiceName(settings){return settings?.provider==='connection' ? (connections.value.find(item=>item.id===settings.connectionId)?.name||'第三方连接')+' · 硅基流动' : voiceLabel(props.voices.find(item=>item.id===settings?.voice)||settings?.voice);}
const music=computed(()=>isTemplate.value?templateSettings.music:draft);
const videoAspect=computed(()=>isTemplate.value?templateSettings.videoAspect:'9:16');
const hasCoverPreview=computed(()=>editing.value&&(type.value==='cover'||(isTemplate.value&&activeSection.value==='cover')));
const serializedEditor=()=>JSON.stringify({name:name.value,settings:isTemplate.value?templateSettings:draft});
const dirty=computed(()=>editing.value&&serializedEditor()!==baseline.value);
watch(dirty,value=>emit('dirty',value));
function alive(version){return !disposed&&editing.value&&version===editorVersion.value;}
function stopAudio(){for(const player of [voiceAudio.value,musicAudio.value,listAudio.value])if(player){player.pause();try{player.currentTime=0;}catch{}}}
function positionPreviewFrame(event){const player=event.target;try{if(Number.isFinite(player.duration)&&player.duration>0)player.currentTime=Math.min(.05,player.duration/2);}catch{}}
function invalidateEditor(){releaseMusicPreview('editor');musicRenderedPreview.value='';invalidateListAudio();editorVersion.value++;voiceRequest++;musicRequest++;fontRequest++;previewBusy.value=false;assetBusy.value=false;musicBusy.value=false;voicePreview.value='';previewWarning.value='';stopAudio();}
function finishEdit(){editing.value=false;invalidateEditor();baseline.value='';emit('dirty',false);}
async function confirmLeave(){
 if(locked.value)return false;if(!dirty.value)return true;const version=editorVersion.value;
 try{await libraryMessages.confirm('当前编辑有未保存的修改，离开后将放弃。','未保存的修改',{type:'warning',confirmButtonText:'放弃修改',cancelButtonText:'继续编辑'});return !disposed&&version===editorVersion.value&&!locked.value;}catch{return false;}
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
 invalidateListAudio();const request=++listRequest,previousError=error.value;loading.value=true;
 try{const result=await window.studio.libraryList();if(disposed||request!==listRequest)return false;if(result.error)throw new Error(result.error);data.value={...result,configs:result.configs||[],images:result.images||[],fonts:result.fonts||[],templates:result.templates||[],defaultTemplateId:result.defaultTemplateId||null,warnings:result.warnings||[]};if(error.value===previousError)error.value='';return true;}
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
 if(coverSettings){if(!isImageCoverMask(coverSettings.maskMode))coverSettings.maskImageId=null;coverSettings.ipImageId||=null;if(coverSettings.titleFont!=='custom')coverSettings.customFontId=null;}
 if(subtitleSettings&&subtitleSettings.maskMode!=='image')subtitleSettings.maskImageId=null;
 if(musicSettings&&selectedMusic.value)musicSettings.sourcePath='selected';return settings;
}
async function save(asNew=false){
 if(locked.value||!editing.value)return;if(!name.value.trim()){error.value='请输入'+(isTemplate.value?'模板':'配置')+'名称。';return;}
 const version=editorVersion.value,bundle=isTemplate.value;saving.value=true;error.value='';let saveName=name.value.trim();
 try{
  if(asNew&&editId.value){const answer=await libraryMessages.prompt('请输入新的名称。',bundle?'另存为成套模板':'另存为新配置',{inputValue:saveName+' 副本',confirmButtonText:'另存',cancelButtonText:'取消',inputValidator:value=>!!value?.trim()||'请输入名称'});if(!alive(version))return;saveName=answer.value.trim();}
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
  await libraryMessages.confirm('删除“'+item.name+'”？'+(bundle&&data.value.defaultTemplateId===item.id?'同时取消默认模板。':'')+'当前草稿和历史任务不受影响。',bundle?'删除成套模板':'删除配置',{type:'warning',confirmButtonText:'删除',cancelButtonText:'取消'});if(disposed||version!==editorVersion.value)return;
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
 return '标题'+({top:'上方',middle:'居中',bottom:'下方'})[settings.titlePosition]+' · '+({none:'无蒙版','bottom-gradient':'底部渐变',vignette:'四周暗角',color:'纯色',image:'图片蒙版',custom:'图片蒙版',white:'纯白蒙版'}[settings.maskMode]||'底部渐变');
}
function cardStyle(item){if(item.type==='subtitle')return{color:item.settings.color==='yellow'?'#f2d365':'#fff',fontFamily:item.settings.font};if(item.type==='cover')return{color:item.settings.titleColor,fontWeight:item.settings.titleWeight,background:'var(--v12-surface-secondary)'};return{};}
function bundleSummary(item){const settings=item.settings||{};return voiceName(settings.voice)+' · '+(settings.music?.enabled?'含背景音乐':'无背景音乐')+' · '+(settings.videoAspect||'9:16');}

async function importImage(category){
 if(locked.value)return;const version=editorVersion.value;assetBusy.value=true;error.value='';
 try{const result=await window.studio.libraryImportImage(category);if(disposed||version!==editorVersion.value)return;if(result.error)throw new Error(result.error);if(!result.cancelled){emit('changed');await refresh();if(disposed||version!==editorVersion.value)return;notice.value='图片已上传。';}return result;}
 catch(e){if(!disposed&&version===editorVersion.value)error.value=e.message;}finally{if(!disposed&&version===editorVersion.value)assetBusy.value=false;}
}
async function uploadFor(category){
 const version=editorVersion.value,target=activeSection.value,result=await importImage(category);if(!alive(version)||target!==activeSection.value||!result?.id)return;
 if(category==='ip')activeDraft.value.ipImageId=result.id;else{activeDraft.value.maskMode='image';activeDraft.value.maskImageId=result.id;}
}
async function renameImage(item){
 if(locked.value)return;mutating.value=true;error.value='';
 try{const answer=await libraryMessages.prompt('输入新的图片名称。','重命名',{inputValue:item.name,confirmButtonText:'保存',cancelButtonText:'取消',inputValidator:value=>!!value?.trim()||'请输入名称'});if(disposed)return;const result=await window.studio.libraryRenameImage(item.id,answer.value);if(disposed)return;if(result.error)throw new Error(result.error);emit('changed');await refresh();}
 catch(e){if(!disposed&&e!=='cancel'&&e!=='close')error.value=e.message||String(e);}finally{if(!disposed)mutating.value=false;}
}
async function removeImage(item){
 if(locked.value)return;mutating.value=true;error.value='';
 try{await libraryMessages.confirm('删除“'+item.name+'”？引用中的图片不能删除，原始上传文件不受影响。','删除图片',{type:'warning',confirmButtonText:'删除',cancelButtonText:'取消'});if(disposed)return;const result=await window.studio.libraryDeleteImage(item.id);if(disposed)return;if(result.error)throw new Error(result.error);emit('changed');await refresh();if(!disposed)notice.value='图片已删除。';}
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
 if(voiceUnavailable.value){previewWarning.value='请先在服务连接中配置硅基流动 API Key。';return;}
 if(locked.value||previewBusy.value)return;stopAudio();const version=editorVersion.value,request=++voiceRequest,settings={voice:voice.value.voice,rate:voice.value.rate};previewBusy.value=true;previewWarning.value='';voicePreview.value='';
 try{const result=await window.studio.previewVoice(settings.voice,settings.rate,ttsProfileFromVoice(settings));if(!alive(version)||request!==voiceRequest)return;if(result.error)throw new Error(result.error);voicePreview.value=result.url;await nextTick();if(!alive(version)||request!==voiceRequest)return;await voiceAudio.value?.play();if(!alive(version)||request!==voiceRequest)return;}
 catch(e){if(alive(version)&&request===voiceRequest)previewWarning.value=e.message||'配音试听暂不可用。';}finally{if(!disposed&&version===editorVersion.value&&request===voiceRequest)previewBusy.value=false;}
}
function syncMusic(){releaseMusicPreview('editor');musicAudio.value?.pause();musicRenderedPreview.value='';}
async function playMusic(){
 if(locked.value||previewBusy.value||!musicPreview.value)return;const version=editorVersion.value,request=++musicRequest;stopAudio();previewWarning.value='';previewBusy.value=true;
 releaseMusicPreview('editor');const id=crypto.randomUUID();editorMusicRequestId=id;
 const settings={url:musicPreview.value,volume:music.value.volume,speed:music.value.speed,fadeOut:music.value.fadeOut ?? 1.5},signature=JSON.stringify(settings);
 const valid=()=>alive(version)&&request===musicRequest&&signature===JSON.stringify({url:musicPreview.value,volume:music.value.volume,speed:music.value.speed,fadeOut:music.value.fadeOut ?? 1.5});
 try{const result=await window.studio.previewLibraryMusic({id,...settings});if(!valid())return;if(result.error)throw new Error(result.error);musicRenderedPreview.value=result.url;await nextTick();if(!valid())return;await musicAudio.value?.play();}
 catch(e){if(valid())previewWarning.value=e.message||'音乐试听暂不可用。';}
 finally{if(alive(version)&&request===musicRequest)previewBusy.value=false;}
}
watch(()=>[voice.value?.voice,voice.value?.rate,voice.value?.provider,voice.value?.connectionId],()=>{voiceRequest++;previewBusy.value=false;voicePreview.value='';stopAudio();},{flush:'sync'});
watch(()=>[music.value.volume,music.value.speed,music.value.fadeOut,musicPreview.value,editing.value],syncMusic);
const sampleTitleStyle=computed(()=>{
 const settings=cover.value,color=/^#[0-9a-f]{6}$/i.test(settings.titleColor||'')?settings.titleColor:'#161616',rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)),light='#'+rgb.map(c=>Math.round(c*.45+255*.55).toString(16).padStart(2,'0')).join('');
 const shadow={plain:'none',shadow:'2px 2px 2px #0009',stereo:'3px 3px #1e2326',double:'-2px 0 #00b7ca, 2px 0 #ef4a6a',gradient:'none'};
 return{top:({top:'20%',middle:'50%',bottom:'70%'})[settings.titlePosition],textAlign:settings.titleAlign,color,fontFamily:settings.titleFont==='custom'?'LibraryPreviewFont-'+settings.customFontId:settings.titleFont,fontSize:(settings.titleSize/1080*100)+'cqw',fontWeight:settings.titleWeight,WebkitTextStroke:settings.titleOutline?'0.4px '+(rgb.reduce((a,b)=>a+b,0)<384?'#fff':'#000'):'0',textShadow:shadow[settings.titleEffect],backgroundImage:settings.titleEffect==='gradient'?'linear-gradient(90deg,'+color+','+light+')':'none',WebkitBackgroundClip:settings.titleEffect==='gradient'?'text':'border-box',WebkitTextFillColor:settings.titleEffect==='gradient'?'transparent':color};
});
const subtitleTextStyle=computed(()=>subtitleBoxPreviewStyle({size:subtitle.value.size,position:subtitle.value.position,font:subtitle.value.font,color:subtitle.value.color}));
const subtitleBandStyle=computed(()=>subtitleMaskPreviewStyle({size:subtitle.value.size,position:subtitle.value.position,mode:subtitle.value.maskMode,color:subtitle.value.maskColor,opacity:subtitle.value.maskOpacity,imageUrl:data.value.images.find(item=>item.id===subtitle.value.maskImageId)?.url,enabled:subtitle.value.maskEnabled}));
watch(()=>[cover.value.titleFont,cover.value.customFontId,editorVersion.value,editing.value],async([font,id])=>{
 const request=++fontRequest,version=editorVersion.value;if(!editing.value)return;if(font!=='custom'){try{await ensureBuiltinCoverFont(font);}catch(e){if(alive(version))previewWarning.value=e.message;}return;}if(!id)return;
 try{const result=await window.studio.libraryPreviewFont(id);if(!alive(version)||request!==fontRequest)return;if(result.error)throw new Error(result.error);const face=new FontFace('LibraryPreviewFont-'+id,new Uint8Array(result.bytes));await face.load();if(!alive(version)||request!==fontRequest)return;if(previewFace)document.fonts.delete(previewFace);document.fonts.add(face);previewFace=face;}
 catch(e){if(alive(version)&&request===fontRequest)previewWarning.value='字体预览不可用：'+e.message;}
});
function queueCoverPreview(){
 coverRevision++;renderedCover.value='';coverRenderError.value='';clearTimeout(coverTimer);if(!hasCoverPreview.value||!props.hasCoverVideo){coverRenderBusy.value=false;return;}coverRenderBusy.value=true;coverTimer=setTimeout(renderCoverPreview,400);
}
async function renderCoverPreview(){
 if(coverRunning||disposed||!hasCoverPreview.value||!props.hasCoverVideo)return;coverRunning=true;const revision=coverRevision,version=editorVersion.value,settings=clone(cover.value);
 if(!isImageCoverMask(settings.maskMode))settings.maskImageId=null;settings.ipImageId||=null;if(settings.titleFont!=='custom')settings.customFontId=null;
 try{const result=await window.studio.libraryCoverPreview({settings,title:props.coverTitle,platform:coverPreviewPlatform.value});if(!alive(version)||revision!==coverRevision)return;if(result.error)coverRenderError.value=result.error;else renderedCover.value=result.url;}
 catch(e){if(alive(version)&&revision===coverRevision)coverRenderError.value='封面预览失败：'+e.message;}
 finally{coverRunning=false;if(disposed)return;if(revision!==coverRevision&&hasCoverPreview.value&&props.hasCoverVideo){clearTimeout(coverTimer);coverTimer=setTimeout(renderCoverPreview,50);}else coverRenderBusy.value=false;}
}
watch(()=>[editing.value,type.value,editorVersion.value,JSON.stringify(cover.value),props.coverTitle,props.hasCoverVideo,coverPreviewPlatform.value],queueCoverPreview);
onBeforeUnmount(()=>{disposed=true;invalidateEditor();listRequest++;connectionListRequest++;coverRevision++;clearTimeout(coverTimer);if(previewFace)document.fonts.delete(previewFace);emit('dirty',false);});
useToastFeedback(error, { type: 'error' });
useToastFeedback(notice, { type: 'success' });
useToastFeedback(() => data.value.warnings.join('；'), { events: [data], type: 'warning' });
useToastFeedback(() => connectionsWarning.value ? '服务连接暂不可用：'+connectionsWarning.value : '', { type: 'warning', enabled: () => type.value==='voice' || isTemplate.value && activeSection.value==='voice' });
useToastFeedback(previewWarning, { type: 'warning', enabled: editing });
</script>

<template>
  <div class="library" :class="{'library-editing':editing}" :aria-busy="loading">
    <header class="library-heading">
      <div class="library-title"><button v-if="editing" type="button" class="library-back" aria-label="返回素材库" :disabled="locked" @click="cancelEdit"><StudioIcon name="arrowleft" :size="18"/></button><h1>{{ editing ? '编辑'+types[type] : '素材库' }}</h1><span v-if="!editing" class="library-count">{{ listItems.length }}</span></div>
      <div v-if="editing" class="heading-actions"><el-button v-if="error && isTemplate && editId" class="reload-template" :disabled="locked" @click="reloadTemplate">重新读取已保存模板</el-button><el-button :disabled="locked" @click="cancelEdit">取消</el-button><el-button v-if="isTemplate && editedTemplate" :disabled="locked || dirty || (data.defaultTemplateId!==editId && templateUnavailable(editedTemplate))" @click="setDefault(editedTemplate)">{{ data.defaultTemplateId===editId ? '取消默认' : '设为默认' }}</el-button><el-button :disabled="locked || !editId" @click="save(true)">另存为{{ isTemplate ? '新模板' : '新配置' }}</el-button><el-button type="primary" :disabled="locked" :loading="saving" @click="save(false)">保存{{ isTemplate ? '模板' : '配置' }}</el-button></div>
      <div v-else class="heading-actions"><HomeIconButton icon="refresh" label="刷新素材库" :disabled="locked || loading" @click="refresh"/><template v-if="type==='images'"><el-button :disabled="locked" @click="importImage('background')">上传背景图</el-button><el-button type="primary" :disabled="locked" @click="importImage('ip')"><StudioIcon name="plus" :size="18"/>上传 IP 图片</el-button></template><el-button v-else type="primary" :disabled="locked || loading" @click="edit()"><StudioIcon name="plus" :size="18"/>新建{{ types[type] }}</el-button></div>
    </header>
    <template v-if="!editing">
      <nav class="library-tabs" aria-label="素材分类"><button v-for="tab in tabs" :key="tab.id" type="button" :disabled="locked" :class="{active:type===tab.id}" :aria-pressed="type===tab.id" @click="switchType(tab.id)">{{ tab.label }}</button></nav>
      <nav v-if="type==='music'" class="image-filters" aria-label="音乐分类"><button v-for="filter in ['all','科技感','口播讲解','动感节奏']" :key="filter" type="button" :class="{active:musicFilter===filter}" :aria-pressed="musicFilter===filter" @click="musicFilter=filter">{{ filter==='all'?'全部':filter }}</button></nav>
      <nav v-if="type==='images'" class="image-filters" aria-label="图片分类"><button v-for="filter in [{id:'all',label:'全部'},{id:'background',label:'背景图'},{id:'ip',label:'IP 图片'}]" :key="filter.id" type="button" :disabled="locked" :class="{active:imageFilter===filter.id}" :aria-pressed="imageFilter===filter.id" @click="imageFilter=filter.id">{{ filter.label }}</button></nav>
      <div v-if="loading" class="library-empty" role="status"><StudioIcon name="refresh" :size="32"/><strong>正在读取素材库…</strong></div>
      <div v-else-if="!listItems.length" class="library-empty"><StudioIcon :name="type==='images'?'image':'library'" :size="36"/><strong>{{ error ? '素材库暂不可用' : '还没有'+(type==='images'?'图片素材':types[type]) }}</strong></div>
      <div v-else class="library-grid" role="list">
        <LibraryCard :class="{'template-card':isTemplate}" v-for="item in visibleItems" :key="item.id" :data-item-id="item.id" :data-template-id="isTemplate?item.id:undefined" :title="item.name" :summary="listSummary(item)" :status="listStatus(item)" :unavailable="listUnavailable(item)">
          <template #title><button type="button" class="card-select-title" :disabled="locked || (!isTemplate && listUnavailable(item))" :aria-label="(type==='images'?'预览图片：':isTemplate?'编辑模板：':'选用：')+item.name" @click="selectItem(item)">{{ item.name }}</button></template>
          <template #preview>
            <button type="button" class="card-select-preview" :class="['preview-'+type]" :style="cardStyle(item)" :disabled="locked || (!isTemplate && listUnavailable(item))" :aria-label="(type==='images'?'查看图片：':isTemplate?'编辑模板：':'套用配置：')+item.name" @click="selectItem(item)">
              <template v-if="type==='images'"><img v-if="!item.missing" :src="item.url" :alt="item.name"/><StudioIcon v-else name="image" :size="32"/></template>
              <template v-else-if="type==='subtitle'"><span class="card-subtitle" :style="{background:item.settings.maskEnabled?'#202124aa':'transparent'}">这里是字幕预览</span></template>
              <template v-else-if="type==='cover'"><span class="card-cover-title" :style="{color:item.settings.titleColor,fontWeight:item.settings.titleWeight}">封面标题</span></template>
              <template v-else><StudioIcon :name="type==='music'?'music':type==='voice'?'mic':'library'" :size="32"/><div class="sample-wave" aria-hidden="true"><i v-for="(height,index) in [20,40,28,52,34,60,42,24,48,64,34,52,28,44,60,36,20,40,56,32,48,26]" :key="index" :style="{height:height+'%'}"></i></div></template>
            </button>
            <span v-if="isTemplate" class="aspect-mark">{{ item.settings.videoAspect }}</span>
            <HomeIconButton v-if="isTemplate" icon="star" :class="{'default-mark':data.defaultTemplateId===item.id}" class="default-toggle" :label="(data.defaultTemplateId===item.id?'取消默认模板：':'设为默认模板：')+item.name" :aria-pressed="data.defaultTemplateId===item.id" :disabled="locked || (data.defaultTemplateId!==item.id && templateUnavailable(item))" @click="setDefault(item)"/>
          </template>
          <template #actions>
            <el-popover v-if="isTemplate" placement="top" trigger="click" :width="180" popper-class="library-floating">
              <template #reference><HomeIconButton icon="volume" :label="'试听模板：'+item.name" :disabled="locked || listUnavailable(item)"/></template>
              <div class="template-auditions"><button type="button" :disabled="listAuditionDisabled(item,'voice')" @click="auditionListItem(item,'voice')">配音试听</button><button type="button" :disabled="listAuditionDisabled(item,'music')" @click="auditionListItem(item,'music')">音乐试听</button></div>
            </el-popover>
            <HomeIconButton v-else-if="type==='voice' || type==='music'" icon="volume" :label="'试听：'+item.name" :disabled="listAuditionDisabled(item,type) || listAuditionBusy" @click="auditionListItem(item,type)"/>
            <HomeIconButton v-else-if="type==='images'" icon="eye" :label="'预览：'+item.name" :disabled="locked || item.missing" @click="imagePreview=item"/>
            <HomeIconButton icon="edit" :label="(type==='images'?'重命名：':'编辑：')+item.name" :disabled="locked" @click="type==='images'?renameImage(item):edit(item)"/>
            <HomeIconButton icon="trash" :label="'删除：'+item.name" :disabled="locked" @click="type==='images'?removeImage(item):remove(item)"/>
          </template>
        </LibraryCard>
      </div>
      <div v-if="listAudioUrl" class="list-audio" role="status"><StudioIcon name="volume" :size="18"/><span>{{ listItems.find(item=>item.id===auditioningId)?.name }}</span><audio ref="listAudio" :src="listAudioUrl" controls @ended="auditioningId=''" @error="error='试听音频不可用'"/></div>
      <HomePagination v-if="listItems.length" label="素材分页" :current="currentPage" :total="pageCount" :disabled="locked || loading" @change="currentPage=$event"/>
    </template>
    <section v-else class="editor has-preview" :class="{'template-editor':isTemplate}">
      <div class="editor-fields">
        <div class="editor-form-scroll">
          <ConfigRow :label="isTemplate?'模板名称':'配置名称'" :target="isTemplate?'template-name':'config-name'"><el-input :id="isTemplate?'template-name':'config-name'" v-model="name" :disabled="locked" maxlength="60" show-word-limit placeholder="配置名称"/></ConfigRow>
          <nav v-if="isTemplate" class="template-sections" aria-label="模板配置分组"><button v-for="entry in sections" :key="entry.id" type="button" :class="{active:section===entry.id}" :aria-pressed="section===entry.id" :disabled="locked" @click="changeSection(entry.id)">{{ entry.label }}</button></nav>
          <ConfigRow v-if="isTemplate && activeSection!=='aspect'" class="preset-copy" label="填入已有配置" help="复制完整配置后独立保存，不影响来源配置。"><el-select popper-class="library-floating" v-model="selectedPreset" :disabled="locked || !presetOptions.length" clearable placeholder="选择配置" @change="fillFromPreset"><el-option v-for="item in presetOptions" :key="item.id" :value="item.id" :label="item.name"/></el-select></ConfigRow>
          <LibraryConfigFields v-if="activeSection!=='aspect'" :key="activeSection" :model="activeDraft" :type="activeSection" :voices="props.voices" :connections="connections" :fonts="props.fonts" :imported-fonts="data.fonts" :background-images="backgroundImages" :ip-images="ipImages" :project-music="props.projectMusic" :selected-music="selectedMusic" :disabled="locked" @manage-connections="openConnections" @import-font="importFont" @upload="uploadFor" @pick-music="pickMusic" @pick-project-music="pickMusic"/>
          <ConfigRow v-else class="aspect-fields" label="视频比例"><el-select popper-class="library-floating" v-model="templateSettings.videoAspect" :disabled="locked"><el-option v-for="ratio in ['9:16','16:9','4:3','1:1','3:4']" :key="ratio" :value="ratio" :label="ratio"/></el-select></ConfigRow>
        </div>
      </div>
      <div class="live-sample" :class="{'bundle-preview':isTemplate}">
        <div class="live-heading"><strong>{{ activeSection==='voice'?'配音试听':activeSection==='music'?'音乐试听':'实时预览' }}</strong><span v-if="!['voice','music'].includes(activeSection)" class="preview-aspect">{{ activeSection==='cover' && coverPreviewPlatform==='xiaohongshu'?'3:4':videoAspect }}</span></div>
        <div v-if="(isTemplate && ['subtitle','aspect'].includes(activeSection)) || type==='subtitle'" class="preview-block visual-preview">
          <div class="preview-canvas-area" :style="{'--preview-ratio':videoAspect.split(':').map(Number).reduce((width,height)=>width/height)}">
          <div class="live-phone frame-preview" :style="{aspectRatio:videoAspect.replace(':',' / '),containerType:'size'}"><video v-if="props.previewVideoUrl" :src="props.previewVideoUrl" muted preload="metadata" @loadedmetadata="positionPreviewFrame"/><div v-else class="frame-placeholder"><StudioIcon name="video" :size="48"/><span>样式示意</span></div><span v-if="subtitle.enabled" class="sample-subtitle" :style="subtitleTextStyle"><span v-if="subtitle.maskEnabled" class="sample-band" :style="subtitleBandStyle" aria-hidden="true"></span>这里是字幕预览</span></div>
          </div>
        </div>
        <div v-if="(isTemplate && activeSection==='cover') || type==='cover'" class="preview-block visual-preview">
          <div class="preview-platform"><button v-for="option in [{id:'xiaohongshu',name:'小红书 3:4'},{id:'douyin',name:'抖音 9:16'},{id:'shipinhao',name:'视频号 9:16'}]" :key="option.id" type="button" :disabled="locked" :class="{active:coverPreviewPlatform===option.id}" :aria-pressed="coverPreviewPlatform===option.id" @click="coverPreviewPlatform=option.id">{{ option.name }}</button></div>
          <div class="preview-canvas-area" :style="{'--preview-ratio':coverPreviewPlatform==='xiaohongshu'?3/4:9/16}">
          <div class="live-phone" :style="{aspectRatio:coverPreviewPlatform==='xiaohongshu'?'3 / 4':'9 / 16'}">
            <template v-if="props.hasCoverVideo"><img v-if="renderedCover" class="rendered-cover" :src="renderedCover" alt="按当前配置生成的封面预览"/><div v-else class="render-status" role="status">{{ coverRenderBusy ? '正在生成封面预览…' : coverRenderError || '预览不可用' }}</div></template>
            <template v-else><img v-if="isImageCoverMask(cover.maskMode) && cover.maskImageId" class="sample-mask" :src="data.images.find(item=>item.id===cover.maskImageId)?.url" :style="{opacity:cover.maskOpacity/100}" alt=""/><div v-else class="sample-mask" :style="coverMaskStyle(cover)"></div><div class="sample-title" :style="sampleTitleStyle">{{ props.coverTitle || '封面标题预览' }}</div><img v-if="cover.ipImageId" class="sample-ip" :src="data.images.find(item=>item.id===cover.ipImageId)?.url" :style="{width:cover.logoSize+'%',left:cover.logoPosition==='left'?'5%':cover.logoPosition==='center'?'50%':'auto',right:cover.logoPosition==='right'?'5%':'auto',transform:cover.logoPosition==='center'?'translateX(-50%)':'none'}" alt=""/></template>
          </div>
          </div>
        </div>
        <div v-if="(isTemplate && activeSection==='voice') || type==='voice'" class="preview-block sound-block">
          <div class="sound-illustration" aria-hidden="true"><StudioIcon name="mic" :size="52"/><div class="sample-wave"><i v-for="(height,index) in [26,40,32,50,36,64,44,28,50,60,38,56,26,42,66,32,24,38,56,30]" :key="index" :style="{height:height+'%'}"></i></div></div><strong class="sound-title">{{ voiceName(voice) }}</strong><p class="sample-script">你好，这是配音试听。选择喜欢的声音，让你的短视频更有表现力。</p>
          <div class="sound-preview"><el-button type="primary" :disabled="locked || voiceUnavailable" :loading="previewBusy" @click="previewVoice"><StudioIcon name="play" :size="16"/>试听音色</el-button><audio v-if="voicePreview" ref="voiceAudio" :src="voicePreview" controls/><span v-if="voiceUnavailable" class="preview-unavailable">第三方服务未接入</span></div>
        </div>
        <div v-if="(isTemplate && activeSection==='music') || type==='music'" class="preview-block sound-block">
          <div class="sound-illustration" aria-hidden="true"><StudioIcon name="music" :size="52"/><div class="sample-wave"><i v-for="(height,index) in [26,40,32,50,36,64,44,28,50,60,38,56,26,42,66,32,24,38,56,30]" :key="index" :style="{height:height+'%'}"></i></div></div><strong class="sound-title">{{ music.enabled?'背景音乐':'不使用背景音乐' }}</strong><p class="sample-script">{{ music.enabled?'音量 '+Math.round(music.volume*100)+'%':'' }}</p>
          <div class="sound-preview"><el-button type="primary" :disabled="locked || !musicPreview" :loading="previewBusy" @click="playMusic"><StudioIcon name="play" :size="16"/>试听音乐</el-button><audio v-if="musicRenderedPreview" ref="musicAudio" :src="musicRenderedPreview" controls/></div>
        </div>
      </div>
    </section>
    <el-dialog :model-value="!!imagePreview" @update:model-value="imagePreview=$event?imagePreview:null" :title="imagePreview?.name" width="min(720px,90vw)" append-to-body class="library-floating image-preview-dialog"><img v-if="imagePreview" :src="imagePreview.url" :alt="imagePreview.name"/></el-dialog>
    <TtsConnectionsDialog v-model="connectionsOpen" :disabled="props.disabled" @changed="connectionsChanged"/>
  </div>
</template>

<style scoped>
.library{display:flex;flex-direction:column;gap:16px;flex:1;width:100%;height:100%;min-height:0;padding:24px;color:var(--v12-text-primary);font-size:14px}
.library-heading{display:flex;flex:none;align-items:center;justify-content:space-between;gap:16px;min-height:64px;margin:0;padding:0;border:0;background:transparent}.library-title,.heading-actions{display:flex;align-items:center;gap:12px;min-width:0}.library-title h1{margin:0;font-size:26px;line-height:1.3;font-weight:700;letter-spacing:-.02em}.library-count{display:grid;place-items:center;min-width:27px;height:24px;padding:0 8px;border-radius:12px;background:var(--v12-primary-soft);font-size:12px}.library-back{display:flex;align-items:center;gap:6px;flex:none;padding:6px 0;border:0;background:transparent;color:var(--v12-text-secondary);font:inherit;cursor:pointer}.heading-actions{flex:none;gap:10px}.heading-actions .el-button+.el-button{margin:0}.library-feedback{flex:none;max-height:100px;overflow:auto}.library-feedback:empty{display:none}
.library-tabs,.image-filters,.template-sections,.preview-platform{display:flex;flex:none;gap:4px;padding:4px;border:1px solid var(--v12-border);border-radius:var(--v12-radius-button);background:var(--v12-surface-secondary)}.library-tabs button,.image-filters button,.template-sections button,.preview-platform button{flex:1;min-width:0;min-height:40px;padding:8px 12px;border:0;border-radius:var(--v12-radius-button);background:transparent;color:var(--v12-text-secondary);font:inherit;white-space:nowrap;cursor:pointer}.library-tabs .active,.image-filters .active,.template-sections .active,.preview-platform .active{background:var(--v12-primary-light);color:var(--v12-text-primary);font-weight:600}.image-filters{align-self:flex-start}.image-filters button{min-height:28px;padding:4px 14px}
.library-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-template-rows:repeat(2,minmax(210px,1fr));align-content:start;gap:16px;flex:1;min-height:0;overflow:auto;scrollbar-width:thin}.library-empty{display:flex;flex:1;align-items:center;justify-content:center;flex-direction:column;gap:20px;min-height:180px;border:1px solid var(--v12-border);border-radius:var(--v12-radius-card);background:var(--v12-glass-regular);backdrop-filter:blur(24px)}.library-empty svg{color:var(--v12-text-secondary)}
.card-select-preview{display:flex;align-items:center;justify-content:center;gap:20px;width:100%;height:100%;min-height:0;padding:16px;border:0;background:var(--v12-surface-secondary);color:var(--v12-text-primary);cursor:pointer}.card-select-preview:disabled{cursor:default}.card-select-preview img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.card-select-title{overflow:hidden;display:block;max-width:100%;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;white-space:nowrap;text-overflow:ellipsis;cursor:pointer}.card-select-title:disabled{color:var(--v12-text-secondary);cursor:default}.sample-wave{display:flex;align-items:center;justify-content:center;gap:3px;width:55%;height:64px;color:var(--v12-neutral-track)}.sample-wave i{flex:1;max-width:4px;min-width:2px;border-radius:3px;background:currentColor}.card-subtitle{padding:8px;color:inherit;font-size:18px}.preview-subtitle{background:linear-gradient(155deg,#a9bac4,#647781)}.preview-cover{background:linear-gradient(150deg,#e5eaf0,#c1c9d2)}.card-cover-title{font-size:26px}.aspect-mark{position:absolute;left:10px;top:10px;padding:3px 8px;border-radius:8px;background:var(--v12-glass-enhanced);color:var(--v12-text-secondary);font-size:11px}.default-toggle{position:absolute;right:8px;top:8px;background:var(--v12-glass-enhanced)}.default-mark{background:var(--v12-primary);color:var(--v12-text-primary)}.list-audio{display:flex;align-items:center;gap:12px;flex:none;min-height:40px}.list-audio>span{overflow:hidden;max-width:30%;text-overflow:ellipsis;white-space:nowrap}.list-audio audio{height:32px;max-width:60%}
.editor.has-preview{display:flex;align-items:stretch;gap:24px;flex:1;min-height:0;padding:0;margin:0;border:0;border-radius:0;background:transparent}.editor-fields,.live-sample{display:flex;flex:1;flex-direction:column;min-width:0;min-height:0;margin:0;padding:24px;border:1px solid var(--v12-border);border-radius:var(--v12-radius-card);background:var(--v12-glass-regular);backdrop-filter:blur(24px);box-shadow:0 8px 24px var(--v12-shadow-medium-color)}.editor-fields{flex:1.08;overflow:hidden}.editor-form-scroll{display:flex;flex-direction:column;gap:16px;min-height:0;overflow:auto;scrollbar-width:thin;padding:0 2px}.live-sample{gap:20px;overflow:hidden}.live-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;flex:none}.live-heading strong{font-size:20px}.preview-aspect{padding:4px 10px;border-radius:8px;background:var(--v12-primary-soft);font-size:12px}.template-sections{width:100%;padding:3px}.template-sections button{font-size:12px;padding:8px 4px;min-height:34px}.preview-block{display:flex;flex:1;flex-direction:column;align-items:center;min-width:0;min-height:0}.visual-preview{justify-content:center;gap:16px}.live-phone{position:relative;isolation:isolate;container-type:inline-size;flex:none;max-width:100%;width:auto;height:100%;max-height:640px;overflow:hidden;border-radius:var(--v12-radius-card);background:linear-gradient(160deg,#879fae,#526b7d 55%,#2b434c);box-shadow:0 8px 24px var(--v12-shadow-medium-color)}.live-phone video,.rendered-cover{width:100%;height:100%;object-fit:cover}.frame-placeholder{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:16px;color:#ffffffa6}.frame-placeholder span{font-size:14px}.sample-band{position:absolute;left:0;right:0;background-size:cover;background-position:center}.sample-subtitle{position:absolute;left:4%;right:4%;text-align:center;white-space:nowrap}.sample-mask{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.sample-title{position:absolute;left:4%;right:4%;transform:translateY(-50%);overflow-wrap:anywhere;line-height:1.2;white-space:pre-wrap}.sample-ip{position:absolute;bottom:3%;height:auto;max-height:26%;object-fit:contain}.preview-platform{width:100%}.preview-platform button{font-size:12px;padding:6px 4px;min-height:30px}.render-status{position:absolute;inset:0;display:grid;place-items:center;padding:20px;color:var(--v12-text-primary);font-size:13px;text-align:center}
.sound-block{justify-content:center;gap:24px}.sound-illustration{display:flex;align-items:center;justify-content:center;gap:24px;flex:1;width:100%;min-height:100px;max-height:340px;background:var(--v12-surface-secondary);border-radius:var(--v12-radius-card)}.sound-illustration .sample-wave{height:100px}.sound-title{font-size:18px;text-align:center}.sample-script{max-width:360px;margin:0;text-align:center;color:var(--v12-text-secondary);line-height:1.8}.sound-preview{display:flex;align-items:center;flex-direction:column;gap:14px;width:100%;margin-top:auto}.sound-preview .el-button{min-width:160px}.sound-preview audio{width:100%;height:44px}.preview-unavailable{color:var(--v12-warning-text);font-size:13px}
button:focus-visible{outline:2px solid var(--v12-info);outline-offset:2px}button:disabled{cursor:default}.image-preview-dialog img{display:block;max-width:100%;max-height:70dvh;margin:auto;object-fit:contain}
@media(max-width:1100px){.library{padding:16px;gap:12px}.library-heading{min-height:48px}.library-title h1{font-size:22px}.heading-actions{gap:6px}.heading-actions .el-button{padding-inline:10px}.library-grid{grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(2,minmax(224px,1fr));grid-auto-rows:minmax(224px,1fr);align-content:start}.editor.has-preview{gap:12px}.editor-fields,.live-sample{padding:16px}.library-tabs button{padding-inline:4px;font-size:12px}.sample-wave{gap:2px}.live-heading strong{font-size:17px}}
/* Reserve heading and tabs before sizing the canvas. A 100%-high child would
   otherwise overflow its flex parent and push the centered tabs into the title. */
.visual-preview{justify-content:flex-start}
.live-heading{min-height:28px;line-height:1.4}
.preview-canvas-area{display:grid;place-items:center;flex:1;min-width:0;min-height:0;width:100%;container-type:size;overflow:hidden}
.preview-canvas-area>.live-phone{width:min(100cqw,calc(min(100cqh,640px) * var(--preview-ratio)));height:min(100cqh,640px,calc(100cqw / var(--preview-ratio)));max-width:100%;max-height:100%;min-height:0}
.sample-ip{aspect-ratio:1;height:auto;max-height:none;object-fit:cover;border:.75cqw solid #fff;border-radius:50%}
@media(max-width:940px){.library-editing .library-heading{flex-wrap:wrap}.library-editing .heading-actions{margin-left:auto}.editor-fields{flex:1.35}.live-sample{flex:.8}.template-sections{flex-wrap:wrap}.template-sections button{flex:1 0 28%}.sound-illustration .sample-wave{display:none}.sample-script{font-size:12px}.preview-platform{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}.preview-platform button{white-space:normal;font-size:11px;padding:6px 2px;line-height:1.35}}
</style>
