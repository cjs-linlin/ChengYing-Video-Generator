<script setup>
import { computed } from 'vue';
import { Close, CopyDocument, Document, Film, FolderOpened, Picture } from '@element-plus/icons-vue';
import StudioIcon from '../StudioIcon.vue';

const props = defineProps({
  archiveRoot: String,
  exportDirectory: String,
  knownArchiveRoots: { type: Array, default: () => [] },
  rootStates: { type: Array, default: () => [] },
  busy: Boolean,
  error: String,
  fieldErrors: { type: Object, default: () => ({}) },
  readOnly: Boolean,
  notice: String,
});
defineEmits(['back', 'cancel', 'save', 'choose', 'clear-export']);

const fields = [
  { key: 'archiveRoot', label: '任务归档目录', help: '新目录仅用于新建任务，已有任务继续保存在原位置。', empty: '请选择目录' },
  { key: 'exportDirectory', label: '默认导出目录', help: '存放导出的交付副本。留空时，每次导出可另选目录。', empty: '每次导出时选择' },
];
const history = computed(() => {
  const prior = [...new Set(props.knownArchiveRoots)].filter(root => root && root !== props.archiveRoot);
  const errors = new Map(props.rootStates.map(state => [state.root, state.error || state.message]));
  return prior.map(root => ({ root, error: errors.get(root) }));
});
const fieldDisabled = computed(() => props.busy || props.readOnly);
const reportedError = computed(() => fields.some(field => props.fieldErrors[field.key] === props.error) ? '' : props.error);
</script>

<template>
  <section class="stage3-page storage-settings" aria-labelledby="storage-settings-title" :aria-busy="busy">
    <header class="stage3-toolbar storage-toolbar">
      <div class="stage3-toolbar-title">
        <button type="button" class="stage3-button back" :disabled="busy" @click="$emit('back')"><StudioIcon name="arrowleft" :size="16"/>返回</button>
        <h1 id="storage-settings-title">设置</h1>
      </div>
      <div class="stage3-actions">
        <button type="button" class="stage3-button" :disabled="busy" @click="$emit('cancel')">取消</button>
        <button type="button" class="stage3-button primary" :disabled="fieldDisabled" @click="$emit('save')">{{ busy ? '正在处理…' : '保存设置' }}</button>
      </div>
    </header>
    <slot name="feedback"/>

    <section class="storage-panel" aria-label="归档与导出设置">
      <div class="storage-scroll">
        <h2>存储位置</h2>
        <div class="storage-fields">
          <div v-for="field in fields" :key="field.key" class="storage-field">
            <div class="storage-label">
              <span :id="`storage-label-${field.key}`">{{ field.label }}</span>
              <span class="storage-help">
                <button type="button" class="storage-help-button" :aria-label="`了解${field.label}`" :aria-describedby="`storage-help-${field.key}`">?</button>
                <span :id="`storage-help-${field.key}`" class="storage-tooltip" role="tooltip">{{ field.help }}</span>
              </span>
            </div>
            <div class="storage-directory" :class="{ invalid: fieldErrors[field.key] }" role="group" :aria-labelledby="`storage-label-${field.key}`">
              <StudioIcon name="folder" :size="18"/>
              <span :class="{ empty: !$props[field.key] }" :title="$props[field.key] || undefined">{{ $props[field.key] || field.empty }}</span>
              <button type="button" :aria-label="`选择${field.label}`" :aria-describedby="fieldErrors[field.key] ? `storage-error-${field.key}` : undefined" :disabled="fieldDisabled" @click="$emit('choose', field.key)">选择</button>
              <button v-if="field.key === 'exportDirectory' && exportDirectory" type="button" class="storage-clear" aria-label="清除默认导出目录" title="清除默认导出目录" :disabled="fieldDisabled" @click="$emit('clear-export')"><Close aria-hidden="true"/></button>
            </div>
            <p v-if="fieldErrors[field.key]" :id="`storage-error-${field.key}`" class="storage-field-error" role="alert">{{ fieldErrors[field.key] }}</p>
          </div>
        </div>
        <p v-if="reportedError" class="stage3-feedback error storage-message" role="alert">{{ reportedError }}</p>
        <p v-if="notice" class="stage3-feedback storage-message" role="status">{{ notice }}</p>

        <div class="storage-rules">
          <span><CopyDocument aria-hidden="true"/>原片仅复制</span>
          <span><StudioIcon name="trash" :size="16"/>删除仅回收归档内副本，原位置素材不受影响</span>
        </div>

        <div class="storage-preview-heading"><h2>归档内容</h2><small>示例</small></div>
        <ul class="storage-tree" aria-label="归档目录示例">
          <li class="storage-tree-root"><FolderOpened aria-hidden="true"/><span>录屏工具使用指南 · 任务ID</span></li>
          <li class="storage-tree-source"><StudioIcon name="video" :size="18"/><span>原片 / 示例视频.mp4</span></li>
          <li><Film aria-hidden="true"/><span>成片 / final.mp4、配音、字幕、渲染报告</span></li>
          <li><Document aria-hidden="true"/><span>口播稿.txt</span></li>
          <li><Document aria-hidden="true"/><span>meta.json</span></li>
          <li><StudioIcon name="folder" :size="18"/><span>任务素材 / 图片、字体、音乐快照</span></li>
          <li><Picture aria-hidden="true"/><span>平台素材 / 各平台封面</span></li>
        </ul>

        <details v-if="history.length" class="storage-history">
          <summary>
            <span>历史任务位置</span><span class="storage-history-preview" :title="history[0].root">{{ history[0].root }}</span>
            <StudioIcon name="chevron" :size="16"/>
          </summary>
          <ul>
            <li v-for="entry in history" :key="entry.root">
              <span>{{ entry.root }}</span><span v-if="entry.error" class="storage-history-error">{{ entry.error }}</span>
            </li>
          </ul>
        </details>
        <p v-else class="storage-history storage-history-empty"><span>历史任务位置</span><span>暂无</span></p>
      </div>
    </section>
  </section>
</template>

<style scoped>
.storage-settings { margin:0; padding:16px 0 0; border:0; background:transparent; font-size:14px; }
.storage-toolbar { height:48px; min-height:48px; padding:0; border:0; background:transparent; }
.storage-toolbar .stage3-toolbar-title,.storage-toolbar .stage3-actions { gap:12px; }
.storage-toolbar .back { gap:6px; padding-inline:8px; }
.storage-toolbar h1 { font-size:24px; font-weight:700; }
.storage-toolbar .stage3-actions > button { padding-inline:22px; }
.storage-panel {
  display:flex; flex:1; min-width:0; min-height:0; margin:0; padding:24px;
  border:1px solid var(--v12-border); border-radius:var(--v12-radius-card);
  background:var(--v12-glass-enhanced); backdrop-filter:blur(var(--v12-blur-glass));
  box-shadow:0 2px 8px var(--v12-shadow-small-color);
}
.storage-scroll {
  display:flex; flex:1; flex-direction:column; gap:20px; min-width:0; min-height:0;
  overflow:auto; scrollbar-width:thin; scrollbar-color:var(--v12-neutral-track) transparent;
}
.storage-scroll h2 { flex:none; margin:0; color:var(--v12-text-primary); font-size:18px; line-height:1.4; }
.storage-fields { display:flex; flex:none; flex-direction:column; gap:16px; }
.storage-field { display:grid; grid-template-columns:132px minmax(0,1fr); gap:6px 16px; align-items:center; }
.storage-label { display:flex; align-items:center; gap:8px; min-width:0; white-space:nowrap; }
.storage-help { position:relative; display:inline-flex; flex:none; }
.storage-help-button {
  display:grid; place-items:center; width:14px; height:14px; padding:0;
  border:1px solid var(--v12-text-muted); border-radius:50%; background:transparent;
  color:var(--v12-text-secondary); font:inherit; font-size:10px; font-weight:600; line-height:1; cursor:help;
}
.storage-tooltip {
  position:absolute; z-index:2; top:calc(100% + 8px); left:0; display:none; width:224px; padding:8px 12px;
  border:1px solid var(--v12-border); border-radius:var(--v12-radius-control); background:var(--v12-glass-floating);
  color:var(--v12-text-primary); box-shadow:0 8px 24px var(--v12-shadow-medium-color);
  font-size:12px; line-height:1.5; white-space:normal; pointer-events:none;
}
.storage-help:hover .storage-tooltip,.storage-help:focus-within .storage-tooltip { display:block; }
.storage-directory {
  display:flex; align-items:center; gap:10px; min-width:0; height:44px; padding-inline:12px;
  border:1px solid var(--v12-border); border-radius:var(--v12-radius-control);
  background:var(--v12-surface-secondary); color:var(--v12-text-primary);
}
.storage-directory.invalid { border-color:var(--v12-error); }
.storage-directory > span { flex:1; min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.storage-directory > span.empty,.storage-directory svg { color:var(--v12-text-secondary); }
.storage-directory button {
  display:grid; place-items:center; flex:none; min-height:32px; padding:0 4px; border:0; border-radius:var(--v12-radius-control);
  background:transparent; color:inherit; font:inherit; font-size:13px; cursor:pointer;
}
.storage-directory button:hover:not(:disabled) { background:var(--v12-primary-soft); }
.storage-directory button:disabled { color:var(--v12-text-muted); cursor:default; }
.storage-directory button svg { width:16px; height:16px; }
.storage-clear { width:24px; margin-left:-4px; }
.storage-help-button:focus-visible,.storage-directory button:focus-visible,.storage-history summary:focus-visible { outline:2px solid var(--v12-info); outline-offset:2px; }
.storage-field-error { grid-column:2; margin:0; color:var(--v12-error-text); font-size:13px; overflow-wrap:anywhere; }
.storage-message { margin:0; overflow-wrap:anywhere; }
.storage-rules { display:flex; flex:none; align-items:center; flex-wrap:wrap; gap:8px 24px; min-height:40px; color:var(--v12-text-secondary); font-size:13px; }
.storage-rules span { display:flex; align-items:center; gap:8px; }
.storage-rules svg { flex:none; width:16px; height:16px; }
.storage-preview-heading { display:flex; flex:none; align-items:center; gap:10px; padding-top:20px; border-top:1px solid var(--v12-divider); }
.storage-preview-heading small { color:var(--v12-text-muted); font-size:12px; }
.storage-tree {
  display:flex; flex:1 0 328px; flex-direction:column; gap:12px; min-width:0; min-height:328px;
  margin:0; padding:20px; border-radius:var(--v12-radius-button); background:var(--v12-surface-secondary); list-style:none;
}
.storage-tree li { display:flex; align-items:center; flex:none; gap:10px; min-height:32px; padding-left:24px; color:var(--v12-text-secondary); line-height:1.5; }
.storage-tree .storage-tree-root { padding-left:0; color:var(--v12-text-primary); font-weight:600; }
.storage-tree .storage-tree-source { color:var(--v12-text-primary); }
.storage-tree svg { flex:none; width:18px; height:18px; }
.storage-tree span { overflow-wrap:anywhere; }
.storage-history { flex:none; min-width:0; margin:0; color:var(--v12-text-secondary); font-size:13px; }
.storage-history summary,.storage-history-empty { display:flex; align-items:center; gap:12px; min-height:32px; }
.storage-history summary { list-style:none; cursor:pointer; }
.storage-history summary::-webkit-details-marker { display:none; }
.storage-history summary > span:first-child { flex:none; }
.storage-history-preview { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.storage-history summary svg { margin-left:auto; }
.storage-history[open] summary svg { transform:rotate(180deg); }
.storage-history ul { display:grid; gap:8px; margin:0; padding:8px 0 0 16px; list-style:none; }
.storage-history li { display:flex; flex-wrap:wrap; gap:4px 12px; overflow-wrap:anywhere; }
.storage-history-error { color:var(--v12-warning-text); }
@media (max-width:1100px) {
  .storage-settings { gap:12px; padding-top:24px; }
  .storage-toolbar h1 { font-size:20px; }
  .storage-panel { padding:20px; }
  .storage-scroll { gap:16px; }
  .storage-field { grid-template-columns:120px minmax(0,1fr); column-gap:12px; }
  .storage-rules { gap:8px 12px; font-size:12px; }
  .storage-tree { font-size:13px; }
}
</style>
