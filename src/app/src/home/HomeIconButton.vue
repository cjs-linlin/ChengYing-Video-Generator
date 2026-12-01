<script setup>
import StudioIcon from '../StudioIcon.vue';
defineProps({ icon: String, label: String });
defineEmits(['click']);
</script>

<template>
  <button type="button" class="home-icon-button" :aria-label="label" :title="label" @click="$emit('click', $event)"><StudioIcon :name="icon" :size="18"/></button>
</template>

<style scoped>
.home-icon-button { display:inline-flex; align-items:center; justify-content:center; flex:none; width:32px; height:32px; padding:0; border:1px solid transparent; border-radius:var(--v12-radius-control); background:var(--v12-primary-soft); color:var(--v12-text-primary); cursor:pointer; }
.home-icon-button:hover:not(:disabled) { background:var(--v12-primary-light); }
.home-icon-button:focus-visible { outline:2px solid var(--v12-info); outline-offset:2px; }
.home-icon-button:disabled { color:var(--v12-text-muted); cursor:default; opacity:.65; }
</style>
