<script setup>
defineProps({ label:String, target:String, help:String });
</script>

<template>
  <div class="config-row">
    <div class="config-label"><label :for="target">{{ label }}</label><el-tooltip v-if="help" :content="help" placement="top" popper-class="library-floating"><button class="config-help" type="button" :aria-label="`${label}帮助`">?</button></el-tooltip></div>
    <div class="config-control"><slot/></div>
  </div>
</template>

<style scoped>
.config-row{display:grid;grid-template-columns:132px minmax(0,1fr);gap:16px;align-items:center;min-height:44px;width:100%;font-size:14px;color:var(--v12-text-primary)}
.config-label{display:flex;align-items:center;gap:6px;min-width:0;line-height:1.4}.config-label label{margin:0;font-weight:500}
.config-help{display:inline-grid;place-items:center;width:16px;height:16px;flex:none;padding:0;border:1px solid var(--v12-text-muted);border-radius:50%;background:transparent;color:var(--v12-text-secondary);font-size:11px;cursor:help}
.config-control{display:flex;align-items:center;gap:8px;min-width:0;min-height:44px}.config-control :deep(.el-select),.config-control :deep(.el-input){flex:1;min-width:0;width:100%}.config-control :deep(.el-switch){margin-left:auto}.config-control :deep(.el-button){flex:none;margin:0}.config-control :deep(.el-slider){flex:1;min-width:0}.config-control :deep(.el-color-picker){margin:0}.config-control :deep(output){flex:none;min-width:48px;text-align:right;color:var(--v12-text-secondary);font-size:13px;font-variant-numeric:tabular-nums}
@media(max-width:1100px){.config-row{grid-template-columns:100px minmax(0,1fr);gap:12px}}
</style>
