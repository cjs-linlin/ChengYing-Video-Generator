<script setup>
defineProps({ src: { type: String, default: '' } });
</script>

<template>
  <img v-if="src" class="stage5-label-image" :src="src" alt="" draggable="false" />
</template>

<style scoped>
.stage5-label-image{position:absolute;inset:0;width:100%;height:100%;object-fit:fill;pointer-events:none;user-select:none;z-index:5}
</style>
