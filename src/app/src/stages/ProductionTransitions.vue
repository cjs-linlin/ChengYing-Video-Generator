<script setup>
import { computed } from 'vue';
import StudioIcon from '../StudioIcon.vue';
import { cloneProject, TRANSITIONS } from './stage-model.mjs';
const props=defineProps({project:Object,selectedId:String,timeline:Object,preview:Object,locked:Boolean});
const emit=defineEmits(['change','select','preview','stop']);
const index=computed(()=>props.project.stages.findIndex(s=>s.id===props.selectedId));
const stage=computed(()=>props.project.stages[index.value]||props.project.stages[0]);
const last=computed(()=>index.value>=props.project.stages.length-1);
const transition=computed(()=>stage.value.transition||{mode:'none',durationSeconds:.5});
const effective=computed(()=>props.timeline?.transitions?.find(t=>t.leftStageId===stage.value.id));
function change(patch,all=false){const next=cloneProject(props.project),value={...transition.value,...patch};next.stages.forEach((s,i)=>{if(i===next.stages.length-1)s.transition={mode:'none',durationSeconds:.5};else if(all||s.id===stage.value.id)s.transition={...value};});emit('change',next);}
</script>
<template>
  <section class="stage5-panel stage6-transitions" aria-label="阶段转场">
    <div class="stage5-panel-title"><h2>阶段转场</h2><el-select aria-label="转场边界" popper-class="stage5-floating library-floating" :model-value="last?'':selectedId" :disabled="locked || project.stages.length<2" placeholder="选择边界" @change="emit('select',$event)"><el-option v-for="(s,i) in project.stages.slice(0,-1)" :key="s.id" :value="s.id" :label="`阶段 ${i+1} → ${i+2}`"/></el-select></div>
    <div class="stage6-transition-grid"><button v-for="item in TRANSITIONS" :key="item.mode" type="button" :aria-label="item.label" :aria-pressed="!last&&transition.mode===item.mode" :class="{active:!last&&transition.mode===item.mode}" :disabled="locked||last" @click="change({mode:item.mode})">{{item.label}}</button></div>
    <div class="stage6-transition-duration"><span>{{last?'末段无出场转场':'时长'}}</span><el-select aria-label="转场时长" popper-class="stage5-floating library-floating" :model-value="transition.durationSeconds" :disabled="locked||last||transition.mode==='none'" @change="change({durationSeconds:$event})"><el-option v-for="n in [.1,.2,.3,.5,.75,1,1.5,2]" :key="n" :value="n" :label="n+' 秒'"/></el-select><small v-if="effective&&effective.reason" class="stage6-effective">实际 {{effective.effectiveFrames ? (effective.effectiveFrames/timeline.fps).toFixed(2)+'s' : '无转场'}}</small></div>
    <div class="stage5-voice-actions"><button type="button" class="stage5-text-button" :disabled="locked||last" @click="emit('preview',{leftStageId:stage.id})"><StudioIcon name="play" :size="13"/>预览转场</button><button v-if="preview?.kind==='boundary'&&preview.status==='preparing'" type="button" class="stage5-text-button" @click="emit('stop')">取消</button><button type="button" class="stage5-text-button" :disabled="locked||last" @click="change({},true)">应用全部</button></div>
  </section>
</template>
