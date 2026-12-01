<script setup>
defineProps({ title:String, summary:String, status:String, unavailable:Boolean });
</script>

<template>
  <article class="library-card" role="listitem" :class="{'asset-unavailable':unavailable}">
    <div class="card-preview"><slot name="preview"/></div>
    <div class="card-body"><strong class="item-name" :title="title"><slot name="title">{{ title }}</slot></strong><p class="card-summary" :title="summary">{{ summary }}</p><div class="card-footer"><span v-if="status" class="missing" role="status" :title="status">{{ status }}</span><div class="card-actions"><slot name="actions"/></div></div></div>
  </article>
</template>

<style scoped>
.library-card{display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0;padding:12px;border:1px solid var(--v12-border);border-radius:var(--v12-radius-card);background:var(--v12-glass-regular);backdrop-filter:blur(var(--v12-blur-glass));box-shadow:0 2px 8px var(--v12-shadow-small-color)}
.card-preview{position:relative;display:flex;flex:1;min-height:88px;overflow:hidden;border-radius:var(--v12-radius-control);background:var(--v12-surface-secondary)}
.card-body{flex:none;min-width:0}.item-name{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--v12-text-primary);font-size:16px;font-weight:600;line-height:22px}.card-summary{overflow:hidden;margin:6px 0 0;white-space:nowrap;text-overflow:ellipsis;color:var(--v12-text-secondary);font-size:12px;line-height:18px}.card-footer{display:flex;align-items:center;gap:6px;height:32px;margin-top:6px}.card-actions{display:flex;gap:8px;margin-left:auto}.missing{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--v12-error-text);font-size:12px}
</style>
