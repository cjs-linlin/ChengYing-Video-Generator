<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import StudioIcon from '../StudioIcon.vue';
const props=defineProps({ preview:Object });
const emit=defineEmits(['stop']);
const player=ref(null),playing=ref(false),seconds=ref(0);
const duration=computed(()=>Number(props.preview?.sampleCount||0)/48000);
const clock=value=>`${Math.floor(value/60).toString().padStart(2,'0')}:${Math.floor(value%60).toString().padStart(2,'0')}`;
function pause(){player.value?.pause();playing.value=false;}
async function toggle(){if(playing.value)pause();else try{await player.value?.play();}catch{playing.value=false;}}
function seek(event){if(player.value)player.value.currentTime=Number(event.target.value);}
watch(()=>props.preview?.audioUrl,async()=>{pause();seconds.value=0;await nextTick();if(player.value)try{await player.value.play();}catch{ /* The visible play button also works when autoplay is disallowed. */ }});
onBeforeUnmount(pause);
</script>
<template>
  <div v-if="preview?.status==='preparing'" class="stage6-preview-preparing" role="status"><span>{{preview.message || '正在准备试听…'}}</span><button type="button" class="stage5-text-button" @click="emit('stop')">取消</button></div>
  <div v-else-if="preview?.status==='ready' && preview.audioUrl" class="stage6-audio-player" aria-label="制作声音试听">
    <audio ref="player" :src="preview.audioUrl" preload="metadata" @play="playing=true" @pause="playing=false" @ended="playing=false" @timeupdate="seconds=$event.target.currentTime"/>
    <div><button type="button" class="stage5-icon-button" :aria-label="playing?'暂停声音试听':'播放声音试听'" @click="toggle"><StudioIcon :name="playing?'pause':'play'" :size="16"/></button><span :title="preview.sampleText">{{preview.mode==='music'?'音乐':preview.basis==='sample'?(preview.mode==='voice'?'示例配音':'示例 + 音乐'):preview.mode==='voice'?'配音':'配音 + 音乐'}}</span><small>{{clock(seconds)}} / {{clock(duration)}}</small><button type="button" class="stage5-icon-button" aria-label="关闭声音试听" @click="emit('stop')">×</button></div>
    <input aria-label="制作声音播放位置" type="range" min="0" :max="duration" step=".01" :value="seconds" @input="seek"/>
  </div>
</template>
