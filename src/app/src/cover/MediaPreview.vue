<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import StudioIcon from '../StudioIcon.vue';
const props = defineProps({ src:String, title:{type:String,default:'视频预览'}, tag:String, aspect:String, metrics:{type:Array,default:()=>[]}, seek:{type:Number,default:0}, missing:{type:String,default:'视频暂不可用'} });
const emit = defineEmits(['metadata','time','error']);
const player = ref(null), failed = ref(false);
const viewport = ref(null), bounds = ref({ width:0, height:0 });
let observer;
const effectSize = computed(() => {
  const [w,h] = (props.aspect || '9:16').split(':').map(Number), ratio = w > 0 && h > 0 ? w / h : 9 / 16;
  const width = Math.min(bounds.value.width, bounds.value.height * ratio);
  return { width: `${width}px`, height: `${width / ratio}px` };
});
onMounted(() => { observer = new ResizeObserver(([entry]) => { bounds.value = { width:entry.contentRect.width, height:entry.contentRect.height }; }); if(viewport.value)observer.observe(viewport.value); });
onBeforeUnmount(() => observer?.disconnect());
function seekTo(seconds) { const node=player.value; if(node?.readyState>=1&&Number.isFinite(node.duration)&&node.duration>0&&Number.isFinite(seconds)&&Math.abs(node.currentTime-seconds)>.03)node.currentTime=Math.max(0,Math.min(seconds,Math.max(0,node.duration-.05))); }
function ready(event) { failed.value=false;seekTo(props.seek);emit('metadata',event); }
watch(()=>props.src,()=>{failed.value=false;});
watch(()=>props.seek,seekTo);
defineExpose({ currentTime:()=>player.value?.currentTime||0, seekTo });
</script>

<template>
  <section class="stage3-panel stage3-preview" :aria-label="title">
    <div class="stage3-panel-heading"><h2><StudioIcon name="play" :size="18"/>{{ title }}</h2><span v-if="tag" class="stage3-pill">{{ tag }}</span></div>
    <div ref="viewport" class="stage3-media-body">
      <div v-if="src && aspect" class="stage3-effect-canvas" :style="effectSize">
        <video ref="player" :key="src" :src="src" controls playsinline preload="metadata" @loadedmetadata="ready" @timeupdate="emit('time',$event.target.currentTime)" @error="failed=true;emit('error')"></video>
        <slot name="overlay" />
      </div>
      <video v-else-if="src" ref="player" :key="src" :src="src" controls playsinline preload="metadata" @loadedmetadata="ready" @timeupdate="emit('time',$event.target.currentTime)" @error="failed=true;emit('error')"></video>
      <div v-if="!src || failed" class="stage3-media-empty" role="status"><slot name="empty"><StudioIcon name="video"/><span>{{ missing }}</span></slot></div>
    </div>
    <slot name="footer"><div v-if="metrics.length" class="stage3-metrics"><div v-for="item in metrics" :key="item.label"><StudioIcon :name="item.icon" :size="18"/><span>{{ item.label }}</span><strong>{{ item.value }}</strong></div></div></slot>
  </section>
</template>

<style scoped>
.stage3-effect-canvas{position:relative;container-type:size;flex:none;overflow:hidden;background:#000}
.stage3-effect-canvas video{display:block;width:100%;height:100%;object-fit:contain;background:#000}
</style>
