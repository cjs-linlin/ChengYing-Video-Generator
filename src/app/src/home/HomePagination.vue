<script setup>
import { computed } from 'vue';
import StudioIcon from '../StudioIcon.vue';
import { pageEntries } from './task-presentation.mjs';
const props = defineProps({ current: Number, total: Number, disabled: Boolean, label:{type:String,default:'任务分页'} });
defineEmits(['change']);
const entries = computed(() => pageEntries(props.current, props.total));
</script>

<template>
  <nav class="home-pagination" :aria-label="label">
    <button type="button" aria-label="上一页" :disabled="disabled || current <= 1" @click="$emit('change', current - 1)"><StudioIcon name="arrowleft" :size="16"/></button>
    <template v-for="entry in entries" :key="entry">
      <span v-if="typeof entry === 'string'" class="home-page-gap" aria-hidden="true">…</span>
      <button v-else type="button" :class="{ selected: current === entry }" :aria-label="`第 ${entry} 页`" :aria-current="current === entry ? 'page' : undefined" :disabled="disabled" @click="$emit('change', entry)">{{ entry }}</button>
    </template>
    <button type="button" class="home-last-page" aria-label="末页" :disabled="disabled || current === total" @click="$emit('change', total)">末页</button>
    <button type="button" aria-label="下一页" :disabled="disabled || current >= total" @click="$emit('change', current + 1)"><StudioIcon name="arrowleft" :size="16" class="home-next-arrow"/></button>
  </nav>
</template>

<style scoped>
.home-pagination { display:flex; justify-content:flex-end; align-items:center; gap:8px; flex:none; min-height:40px; margin-top:auto; }
.home-pagination button { display:inline-flex; justify-content:center; align-items:center; min-width:34px; height:34px; padding:0 8px; border:1px solid var(--v12-border); border-radius:50%; background:var(--v12-surface-white); color:var(--v12-text-primary); font:inherit; font-size:12px; cursor:pointer; }
.home-pagination button:hover:not(:disabled),.home-pagination button.selected { background:var(--v12-primary); border-color:var(--v12-primary); color:var(--v12-text-primary); }
.home-pagination button.selected { font-weight:600; }
.home-pagination button:disabled { background:var(--v12-surface-secondary); color:var(--v12-text-muted); cursor:default; }
.home-pagination button:focus-visible { outline:2px solid var(--v12-info); outline-offset:2px; }
.home-pagination .home-last-page { border-radius:18px; padding-inline:12px; }
.home-page-gap { color:var(--v12-text-secondary); font-size:12px; }
.home-next-arrow { transform:rotate(180deg); }
</style>
