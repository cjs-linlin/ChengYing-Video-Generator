<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import StudioIcon from '../StudioIcon.vue';
import StageLabelImage from './StageLabelImage.vue';
import { createFrontendPlayback } from './frontend-playback.mjs';
import { videoFramePlan } from './video-frame-plan.mjs';
import { indexedValue, formatClock } from './stage-model.mjs';
import { subtitlePreviewFrame, subtitlePresentationCues } from './subtitle-preview.mjs';
import { captionCharLimit } from './subtitle-presentation.mjs';
import { OUTPUT_SIZES } from './output-spec.mjs';
import { useStageLabelImage } from './useStageLabelImage.mjs';
import { subtitleBoxPreviewStyle, subtitleMaskPreviewStyle } from '../subtitle-mask.mjs';

const props=defineProps({preview:Object,project:Object,settings:Object,sources:Object,selectedId:String,subtitleMaskImageUrl:String,seek:Number,autoplay:Boolean,locked:Boolean,draftEpoch:{type:Number,default:0},liveLabel:{type:Object,default:null}});
const emit=defineEmits(['error','prepare','frame','state']);
const transport=shallowRef({status:'idle',sample:0,playing:false}),scene=shallowRef(null),canvas=ref(null);
const videos=new Map(); let generation=0,disposed=false,suppressFrames=false;
function receiveFrame(value){if(disposed||suppressFrames)return;scene.value=value;emit('frame',value);syncVideos();}
const controller=createFrontendPlayback({readPcm:request=>window.studio.readFrontendPcm(request),
  onState:value=>{if(disposed)return;if(value.status==='error'&&value.error&&value.error!==transport.value.error)emit('error',value.error);transport.value={...value};emit('state',transport.value);},
  onFrame:receiveFrame});
const settings=computed(()=>props.settings||{}),project=computed(()=>props.project||{stages:[]});
const aspect=computed(()=>{const [w,h]=(settings.value.videoAspect||'9:16').split(':').map(Number);return w>0&&h>0?w/h:9/16;});
const stageId=computed(()=>scene.value?.currentStage||props.selectedId||project.value.stages[0]?.id);
const stage=computed(()=>project.value.stages.find(item=>item.id===stageId.value)||project.value.stages[0]||{});
const narrated=computed(()=>props.preview?.stages?.find(item=>item.id===stageId.value));
const localNarration=computed(()=>narrated.value?.sampleCount?{...narrated.value,status:'ready',sampleRate:48000}:null);
const sourceFor=item=>item?.source?indexedValue(props.sources,item.source.token):null;
const fallback=computed(()=>{const row=props.preview?.stages?.find(item=>item.id===stageId.value),source=row?.source||sourceFor(stage.value);return source?.url?[{stageId:stage.value.id,sourceToken:source.token,source,seconds:stage.value.source?.inSeconds||0,frozen:true,opacity:1,zIndex:1}]:[];});
const layers=computed(()=>scene.value?.layers?.length?scene.value.layers:fallback.value);
const cues=computed(()=>subtitlePresentationCues({text:stage.value.text||'',narration:localNarration.value,fallbackSampleCount:0,limit:captionCharLimit(aspect.value,settings.value.subtitleSize||14)}));
const subtitle=computed(()=>subtitlePreviewFrame({text:stage.value.text||'',narration:localNarration.value,
  sample:scene.value?.localSample||0,started:!!props.preview?.timeline,presentationCues:cues.value,
  limit:captionCharLimit(aspect.value,settings.value.subtitleSize||14)}));
const subtitleStyle=computed(()=>subtitleBoxPreviewStyle({size:settings.value.subtitleSize,position:settings.value.subtitlePosition,font:settings.value.subtitleFont,color:settings.value.subtitleColor}));
const maskStyle=computed(()=>subtitleMaskPreviewStyle({...settings.value.subtitleMaskStyle,size:settings.value.subtitleSize,position:settings.value.subtitlePosition,
  imageUrl:props.subtitleMaskImageUrl,enabled:settings.value.subtitleMask,legacy:settings.value.subtitleMaskStyle===null}));
const labelStageId=computed(()=>{
  const frame=scene.value?.frame,timeline=props.preview?.timeline;
  if(Number.isFinite(frame)&&timeline?.stages?.length){
    const row=timeline.stages.find(item=>frame>=item.startFrame&&frame<item.endFrame);
    if(row)return row.id;
  }
  return scene.value?.layers?.[0]?.stageId||stageId.value;
});
const labelStage=computed(()=>project.value.stages.find(item=>item.id===labelStageId.value)||stage.value||{});
const labelLive=computed(()=>props.liveLabel&&props.liveLabel.stageId===labelStage.value.id?props.liveLabel:null);
const labelText=computed(()=>labelLive.value?labelLive.value.text:(labelStage.value.label||''));
const labelOutputSize=computed(()=>{
  const size=OUTPUT_SIZES[settings.value.videoAspect||'9:16']?.[settings.value.outputResolution||'1080p'];
  return size?{width:size[0],height:size[1]}:null;
});
const labelSourceSize=computed(()=>{
  const layer=layers.value.find(row=>row.stageId===labelStage.value.id)||layers.value[0];
  const source=layer?.source||{},descriptor=sourceFor(labelStage.value)||{};
  const width=source.displayWidth||descriptor.displayWidth||source.width||descriptor.width;
  const height=source.displayHeight||descriptor.displayHeight||source.height||descriptor.height;
  return width&&height?{width,height}:{width:null,height:null};
});
const labelReady=computed(()=>Boolean(props.preview?.playbackToken)||['ready','waiting'].includes(props.preview?.status));
const {state:labelImageState}=useStageLabelImage({
  api:()=>window.studio,
  getDraftEpoch:()=>props.draftEpoch,
  getText:()=>labelText.value,
  getSize:()=>labelOutputSize.value,
  getSource:()=>labelSourceSize.value,
  getEnabled:()=>labelReady.value&&project.value.showTags&&!!labelText.value.trim(),
  isLive:()=>Boolean(labelLive.value),
});
const total=computed(()=>props.preview?.window?.endSample||props.preview?.timeline?.totalSamples||0);
const minimum=computed(()=>props.preview?.window?.startSample||0);
const waiting=computed(()=>!props.preview?.window||props.preview?.status==='waiting'||['waiting','buffering'].includes(transport.value.status));
const frameLayer=id=>layers.value.find(row=>row.stageId===id);
function videoRef(id,node){if(node)videos.set(id,node);else videos.delete(id);}
function metadata(id,event){syncVideos();}
function syncVideos(){
  if(disposed)return;
  for(const [id,node]of videos){
    const layer=frameLayer(id);if(!layer||node.readyState<1){node.pause();continue;}
    const seconds=Math.max(0,layer.seconds||0),fact=props.preview?.timeline?.stages?.find(item=>item.id===id),rate=fact?.speed||1;
    let nativeRate=true;
    if(node.dataset.rate!==String(rate))try{node.playbackRate=rate;node.dataset.rate=String(rate);node.dataset.seekOnly='';}catch{node.dataset.rate=String(rate);node.dataset.seekOnly='1';}
    nativeRate=node.dataset.seekOnly!=='1';
    const running=transport.value.playing&&!layer.frozen&&nativeRate;
    if(!running)node.pause();
    if(Math.abs(node.currentTime-seconds)>(running ? .12 : .025)&&!node.seeking)try{node.currentTime=seconds;}catch{}
    if(running&&node.paused){const turn=generation;node.play().then(()=>{if(disposed||turn!==generation||!transport.value.playing)node.pause();}).catch(()=>{});}
  }
}
async function play(){
  if(props.locked)return;
  if(!props.preview?.window||props.preview?.status==='waiting'||transport.value.status==='error'){emit('prepare');return;}
  try{await controller.play();}catch(error){if(!disposed)emit('error',error.message||'试听暂不可用，请重试。');}
}
function pause(){controller.pause();syncVideos();}
function toggle(){if(transport.value.playing)pause();else void play();}
function seekTo(seconds){if(Number.isFinite(seconds)&&props.preview?.window){controller.seek(Math.round(seconds*48000));syncVideos();}}
function stop(){generation++;suppressFrames=true;controller.stop();suppressFrames=false;for(const node of videos.values())node.pause();}
watch(()=>props.preview,async value=>{
  const turn=++generation;scene.value=null;suppressFrames=true;controller.stop();
  if(!value?.playbackToken){suppressFrames=false;return;}
  try{await controller.load(value);controller.updateMix(settings.value);if(value.startStageId){const row=value.timeline?.stages?.find(item=>item.id===value.startStageId);if(row)await controller.seek(row.startSample);}else if(Number.isFinite(props.seek))await controller.seek(Math.round(props.seek*48000));await nextTick();if(disposed||turn!==generation)return;suppressFrames=false;receiveFrame(videoFramePlan(value,controller.state.sample));syncVideos();if(props.autoplay&&value.status==='ready')await play();}
  catch(error){if(!disposed&&turn===generation)emit('error',error.message||'试听资源不可用。');}
  finally{if(turn===generation)suppressFrames=false;}
},{immediate:true});
watch(()=>props.seek,value=>{if(Number.isFinite(value))seekTo(value);});
watch(()=>[settings.value.voiceVolume,settings.value.volume,settings.value.musicFadeOut],()=>controller.updateMix(settings.value),{flush:'sync'});
watch(()=>props.locked,locked=>{if(locked)stop();});
watch(layers,()=>nextTick(syncVideos),{flush:'post'});
onMounted(()=>{syncVideos();});
onBeforeUnmount(()=>{disposed=true;generation++;for(const node of videos.values())node.pause();controller.dispose();});
defineExpose({play,pause,stop,seekTo,currentTime:()=>Number(controller.state?.sample||0)/48000,getOutputNode:()=>controller.getOutputNode(),getContext:()=>controller.getContext(),getState:()=>({...controller.state})});
</script>

<template>
  <div class="frontend-playback-view" data-testid="frontend-playback" :data-status="transport.status" :data-sample="transport.sample">
    <div class="stage5-phone-media-viewport">
      <div ref="canvas" class="stage5-media-canvas frontend-preview-canvas" :style="{'--stage5-aspect':aspect}">
        <video v-for="layer in layers" :key="layer.stageId" :ref="node=>videoRef(layer.stageId,node)" :src="layer.source?.url" muted playsinline preload="auto"
          :data-stage-id="layer.stageId" :style="{opacity:layer.opacity??1,transform:layer.transform||'',clipPath:layer.clipPath||'',zIndex:layer.zIndex||1}"
          @loadedmetadata="metadata(layer.stageId,$event)" @error="emit('error','原片暂不可用，请检查该阶段视频。')" />
        <div v-if="project.showTags&&labelText.trim()" class="stage5-label-layer"><StageLabelImage :src="labelImageState.url" /></div>
        <div v-if="settings.subtitle&&subtitle.text" class="stage5-phone-subtitle" :style="subtitleStyle">
          <span v-if="settings.subtitleMask" class="stage5-subtitle-band" :style="maskStyle" aria-hidden="true"/>
          <span class="stage5-subtitle-words" :style="{opacity:subtitle.opacity}">{{subtitle.text}}</span>
        </div>
        <span v-if="waiting" class="frontend-waiting" role="status">{{transport.status==='buffering'?'正在缓冲声音…':'配音准备中'}}</span>
      </div>
    </div>
    <div class="stage5-phone-controls frontend-controls">
      <input aria-label="工程播放位置" type="range" :min="minimum" :max="Math.max(total,minimum+1)" :value="transport.sample||minimum" step="480" :disabled="locked||!preview?.window" @input="seekTo(Number($event.target.value)/48000)"/>
      <div><button type="button" :aria-label="transport.playing?'暂停工程试听':'播放工程试听'" :disabled="locked" @click="toggle"><StudioIcon :name="transport.playing?'pause':'play'" :size="14"/></button>
        <span>{{formatClock((transport.sample||0)/48000)}} / {{total?formatClock(total/48000):'--:--'}}</span><span>{{stageId?project.stages.findIndex(item=>item.id===stageId)+1:1}}/{{project.stages.length}}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.frontend-playback-view{display:flex;flex-direction:column;width:100%;height:100%;min-height:0;min-width:0}
.frontend-preview-canvas>video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;transform-origin:center}
.frontend-preview-canvas>.stage5-label-layer{position:absolute;inset:0;pointer-events:none;z-index:5}
.frontend-preview-canvas>.stage5-label-layer>.stage5-label-image{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}
.frontend-preview-canvas>.stage5-phone-subtitle{z-index:5}
.frontend-waiting{position:absolute;z-index:6;left:50%;bottom:5%;transform:translateX(-50%);font-size:11px;padding:5px 9px;border-radius:8px;color:#fff;background:rgba(24,28,30,.72);white-space:nowrap}
.frontend-controls{flex:none;background:#111719}
</style>
