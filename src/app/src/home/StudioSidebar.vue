<script setup>
import StudioIcon from '../StudioIcon.vue';
defineProps({ page: String, disabled: Boolean, processing: Boolean });
defineEmits(['navigate']);
</script>

<template>
  <aside class="stage1-sidebar" aria-label="主导航">
    <div class="stage1-brand"><span class="stage1-brand-mark"><StudioIcon name="logo" :size="26"/></span><div><strong>视频生产</strong><small>VIDEO STUDIO</small></div></div>
    <nav class="stage1-navigation">
      <button type="button" :class="{ active: !['library', 'settings'].includes(page) }" :aria-current="!['library', 'settings'].includes(page) ? 'page' : undefined" :disabled="disabled" @click="$emit('navigate', 'tasks')"><StudioIcon name="home" :size="21"/><span>首页</span></button>
      <button type="button" :class="{ active: page === 'library' }" :aria-current="page === 'library' ? 'page' : undefined" :disabled="disabled || processing" @click="$emit('navigate', 'library')"><StudioIcon name="library" :size="21"/><span>素材库</span></button>
      <button type="button" :class="{ active: page === 'settings' }" :aria-current="page === 'settings' ? 'page' : undefined" :disabled="disabled" @click="$emit('navigate', 'settings')"><StudioIcon name="settings" :size="21"/><span>设置</span></button>
    </nav>
    <p class="stage1-side-note">本地制作，安心创作</p>
  </aside>
</template>

<style scoped>
.app > .stage1-sidebar { position:sticky; top:0; align-self:flex-start; width:192px; height:100dvh; flex:none; display:flex; flex-direction:column; padding:24px 14px; background:var(--v12-glass-regular); backdrop-filter:blur(var(--v12-blur-glass)); border-right:1px solid var(--v12-border); color:var(--v12-text-primary); }
.stage1-brand { display:flex; align-items:center; gap:10px; min-height:48px; padding-inline:5px; }
.stage1-brand-mark { display:grid; place-items:center; flex:none; width:40px; height:40px; border-radius:50%; background:var(--v12-primary); color:var(--v12-text-primary); }
.stage1-brand strong { display:block; white-space:nowrap; color:var(--v12-text-primary); font-size:20px; font-weight:700; line-height:1.3; }
.stage1-brand small { display:block; margin-top:3px; color:var(--v12-text-secondary); font-size:8px; letter-spacing:.05em; }
.stage1-navigation { display:flex; flex-direction:column; gap:8px; margin-top:36px; }
.stage1-navigation button { display:flex; align-items:center; gap:12px; width:100%; min-height:48px; padding:0 16px; border:0; border-radius:var(--v12-radius-button); background:transparent; font:inherit; font-size:16px; color:var(--v12-text-primary); text-align:left; cursor:pointer; }
.stage1-navigation button svg { flex:none; color:var(--v12-text-secondary); }
.stage1-navigation button.active { background:var(--v12-primary-light); color:var(--v12-text-primary); font-weight:600; }
.stage1-navigation button.active svg { color:var(--v12-text-primary); }
.stage1-navigation button:hover:not(:disabled) { background:var(--v12-primary-soft); }
.stage1-navigation button:focus-visible { outline:2px solid var(--v12-info); outline-offset:2px; }
.stage1-navigation button:disabled { cursor:default; opacity:.65; }
.stage1-side-note { margin:auto 0 0; padding:16px 10px 0; border-top:1px solid var(--v12-divider); font-size:11px; line-height:1.6; color:var(--v12-text-secondary); }
@media(max-width:1100px) { .app > .stage1-sidebar { width:160px; padding-inline:12px; } .stage1-brand { gap:8px; padding:0; } .stage1-brand strong { font-size:18px; } .stage1-brand-mark { width:36px; height:36px; } .stage1-navigation button { padding-inline:12px; } }
</style>
