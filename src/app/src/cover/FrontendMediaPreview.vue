<script setup>
import { ref,watch } from 'vue';
import StudioIcon from '../StudioIcon.vue';
import FrontendPlaybackView from '../stages/FrontendPlaybackView.vue';
const props=defineProps({preview:Object,project:Object,settings:Object,sources:Object,selectedId:String,subtitleMaskImageUrl:String,seek:Number,metrics:Array,autoplay:Boolean,locked:Boolean,draftEpoch:{type:Number,default:0}});
const emit=defineEmits(['error','prepare','frame','state']);
const player=ref(null);
watch(()=>props.seek,value=>{if(Number.isFinite(value))player.value?.seekTo(value);});
defineExpose({currentTime:()=>player.value?.currentTime()||0,seekTo:value=>player.value?.seekTo(value),play:()=>player.value?.play(),pause:()=>player.value?.pause(),stop:()=>player.value?.stop(),getOutputNode:()=>player.value?.getOutputNode(),getContext:()=>player.value?.getContext()});
</script>
<template>
  <section class="stage3-panel stage3-preview" aria-label="画面预览">
    <div class="stage3-panel-heading"><h2><StudioIcon name="play" :size="18"/>画面预览</h2><span class="stage3-pill">音画预览</span></div>
    <div class="stage3-media-body frontend-media-body">
      <FrontendPlaybackView ref="player" v-bind="props" @error="emit('error',$event)" @prepare="emit('prepare')" @frame="emit('frame',$event)" @state="emit('state',$event)"/>
    </div>
    <div v-if="metrics?.length" class="stage3-metrics"><div v-for="item in metrics" :key="item.label"><StudioIcon :name="item.icon" :size="18"/><span>{{item.label}}</span><strong>{{item.value}}</strong></div></div>
  </section>
</template>
<style scoped>
.frontend-media-body{display:flex;min-height:0;overflow:hidden}
</style>
