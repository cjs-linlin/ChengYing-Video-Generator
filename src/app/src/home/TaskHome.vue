<script setup>
import { computed } from 'vue';
import StudioIcon from '../StudioIcon.vue';
import HomeIconButton from './HomeIconButton.vue';
import HomePagination from './HomePagination.vue';
import { taskDate, taskStatus } from './task-presentation.mjs';
import { useToastFeedback } from '../feedback/useToastFeedback.mjs';
const props = defineProps({
  tasks: { type: Array, default: () => [] }, total: Number, currentPage: Number, pageCount: Number,
  loading: Boolean, disabled: Boolean, processing: Boolean, activeTaskId: String,
  error: String, warning: String, deletingId: String,
});
const emit = defineEmits(['refresh', 'create', 'open', 'delete', 'page', 'thumbnail-error', 'open-folder']);
useToastFeedback(() => props.warning, { type: 'warning' });
const cards = computed(() => props.tasks.map(task => ({ task, state: taskStatus(task.status, task.kind) })));
const createDisabled = computed(() => props.disabled || props.processing || !!props.deletingId);

function actionDisabled(task, capability) {
  if (props.disabled || props.loading || props.deletingId || task.capabilities?.[capability] === false) return true;
  if (props.processing && task.id === props.activeTaskId) return true;
  if (capability === 'delete') return props.processing || task.status === 'running';
  return !task.capabilities && task.status === 'running';
}
</script>

<template>
  <section class="task-home" aria-label="我的任务" :aria-busy="loading">
    <header class="task-home-header">
      <div class="task-home-title"><h1>我的任务</h1><span class="task-home-count" :aria-label="`共 ${total} 个任务`">{{ total }}</span></div>
      <div class="task-home-actions">
        <HomeIconButton icon="refresh" label="刷新任务" class="home-refresh" :disabled="loading || disabled" @click="$emit('refresh')"/>
        <button type="button" class="home-primary-button" :disabled="createDisabled" @click="$emit('create')"><StudioIcon name="plus" :size="18"/>新增视频</button>
      </div>
    </header>
    <slot name="feedback"/>
    <div v-if="loading && !total" class="task-home-empty" role="status"><span class="home-empty-icon"><StudioIcon name="refresh" :size="32"/></span><h2>正在读取任务…</h2></div>
    <div v-else-if="!total && !error" class="task-home-empty"><span class="home-empty-icon"><StudioIcon name="video" :size="32"/></span><h2>还没有任务</h2><button type="button" class="home-primary-button" :disabled="createDisabled" @click="$emit('create')"><StudioIcon name="plus" :size="18"/>新增视频</button></div>
    <div v-else-if="!total" class="task-home-empty"><span class="home-empty-icon"><StudioIcon name="tasks" :size="32"/></span><h2>任务暂时无法读取</h2></div>
    <template v-else>
      <div class="home-task-grid" role="list">
        <article v-for="{ task, state } in cards" :key="task.id" class="home-task-card" role="listitem" :data-task-id="task.id">
          <button type="button" class="home-task-cover" :aria-label="`打开任务封面：${task.name || '未命名任务'}`" :disabled="actionDisabled(task, 'view')" @click="$emit('open', task.id)"><img v-if="task.thumbnail" :src="task.thumbnail" :alt="`${task.name || '未命名任务'}的视频截图`" @error="$emit('thumbnail-error', task.id)"/><span v-else class="home-task-placeholder"><StudioIcon name="video" :size="32"/><span>{{ task.status !== 'running' && (task.thumbnailState === 'loading' || task.thumbnailState === 'idle') ? '正在读取预览' : '暂无预览' }}</span></span></button>
          <div class="home-task-info">
            <h2 :title="task.name || '未命名任务'"><button type="button" class="home-task-open" :disabled="actionDisabled(task, 'view')" @click="$emit('open', task.id)">{{ task.name || '未命名任务' }}</button></h2>
            <time :datetime="task.created">{{ taskDate(task.created) }}</time>
            <div class="home-task-footer">
              <span v-if="state" class="home-task-state" :class="state.tone" :title="task.warning || state.text"><i aria-hidden="true"></i><span>{{ state.text }}</span></span>
              <div class="home-task-buttons">
                <HomeIconButton icon="eye" :label="`打开任务：${task.name || '未命名任务'}`" :disabled="actionDisabled(task, 'view')" @click="$emit('open', task.id)"/>
                <HomeIconButton icon="trash" :label="`删除任务：${task.name || '未命名任务'}`" :disabled="actionDisabled(task, 'delete')" @click="$emit('delete', task)"/>
                <HomeIconButton icon="folder" :label="`打开归档目录：${task.name || '未命名任务'}`" :disabled="actionDisabled(task, 'openFolder')" @click="$emit('open-folder', task.id)"/>
              </div>
            </div>
          </div>
        </article>
      </div>
      <HomePagination :current="currentPage" :total="pageCount" :disabled="loading || disabled || !!deletingId" @change="$emit('page', $event)"/>
    </template>
  </section>
</template>

<style scoped>
.task-home { display:flex; flex-direction:column; gap:16px; flex:1; width:100%; height:100%; min-height:0; margin:0; padding:24px; border:0; border-radius:0; background:transparent; color:var(--v12-text-primary); font-size:14px; }
.task-home-header { display:flex; flex:none; align-items:center; justify-content:space-between; gap:16px; height:64px; min-height:64px; margin:0; padding:0; border:0; background:transparent; }
.task-home-title,.task-home-actions { display:flex; align-items:center; gap:12px; min-width:0; }
.task-home-title h1 { margin:0; color:var(--v12-text-primary); font-size:26px; line-height:1.3; font-weight:700; letter-spacing:-.02em; }
.task-home-count { display:inline-flex; align-items:center; justify-content:center; min-width:27px; height:24px; padding:0 8px; border-radius:var(--v12-radius-button); color:var(--v12-text-primary); background:var(--v12-primary-soft); font-size:12px; }
.task-home-actions .home-refresh { width:40px; height:40px; border-color:var(--v12-border); border-radius:var(--v12-radius-button); background:var(--v12-surface-secondary); color:var(--v12-text-secondary); }
.home-primary-button { display:inline-flex; flex:none; align-items:center; justify-content:center; gap:8px; min-height:40px; padding:0 16px; border:1px solid var(--v12-primary); border-radius:var(--v12-radius-button); background:var(--v12-primary); color:var(--v12-text-primary); font:inherit; font-size:14px; font-weight:600; cursor:pointer; }
.home-primary-button:hover:not(:disabled) { background:var(--v12-primary-hover); border-color:var(--v12-primary-hover); }
.home-primary-button:disabled { cursor:default; opacity:.65; }
.home-primary-button:focus-visible { outline:2px solid var(--v12-info); outline-offset:2px; }
.home-task-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); grid-template-rows:repeat(2,minmax(210px,1fr)); align-items:stretch; gap:16px; flex:1; min-height:0; overflow:auto; scrollbar-width:thin; scrollbar-color:var(--v12-neutral-track) transparent; }
.home-task-card { display:flex; flex-direction:column; gap:12px; min-width:0; min-height:0; padding:12px; border:1px solid var(--v12-border); border-radius:var(--v12-radius-card); background:var(--v12-glass-regular); backdrop-filter:blur(var(--v12-blur-glass)); box-shadow:0 2px 8px var(--v12-shadow-small-color); }
.home-task-cover { display:flex; flex:1; min-height:88px; overflow:hidden; padding:0; border:0; border-radius:var(--v12-radius-control); background:var(--v12-surface-secondary); cursor:pointer; }
.home-task-open { display:block; width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; border:0; padding:0; background:transparent; color:inherit; font:inherit; text-align:left; cursor:pointer; }
.home-task-open:focus-visible,.home-task-cover:focus-visible { outline:2px solid var(--v12-primary-hover); outline-offset:2px; }
.home-task-open:disabled,.home-task-cover:disabled { cursor:default; opacity:.65; }
.home-task-cover img { width:100%; height:100%; min-height:0; object-fit:cover; }
.home-task-placeholder { display:flex; flex:1; align-items:center; justify-content:center; flex-direction:column; gap:10px; padding:12px; color:var(--v12-text-secondary); font-size:12px; text-align:center; }
.home-task-info { flex:none; min-width:0; }
.home-task-info h2 { overflow:hidden; margin:0; text-overflow:ellipsis; white-space:nowrap; color:var(--v12-text-primary); font-size:16px; font-weight:600; line-height:22px; }
.home-task-info time { display:block; overflow:hidden; margin-top:6px; color:var(--v12-text-secondary); font-size:12px; line-height:18px; white-space:nowrap; text-overflow:ellipsis; }
.home-task-footer { display:flex; align-items:center; justify-content:space-between; gap:6px; height:32px; margin-top:6px; }
.home-task-buttons { display:flex; gap:6px; margin-left:auto; }
.home-task-buttons > :not(:first-child) { background:var(--v12-surface-secondary); color:var(--v12-text-secondary); }
.home-task-buttons > :not(:first-child):hover:not(:disabled) { background:var(--v12-primary-soft); }
.home-task-state { display:flex; align-items:center; gap:5px; min-width:0; white-space:nowrap; font-size:12px; color:var(--v12-warning-text); }
.home-task-state > span { overflow:hidden; text-overflow:ellipsis; }
.home-task-state i { width:6px; height:6px; flex:none; border-radius:50%; background:var(--v12-warning); }
.home-task-state.error { color:var(--v12-error-text); }.home-task-state.error i { background:var(--v12-error); }
.home-task-state.info { color:var(--v12-info-text); }.home-task-state.info i { background:var(--v12-info); }
.task-home-empty { display:flex; flex:1; flex-direction:column; align-items:center; justify-content:center; gap:20px; min-height:180px; padding:24px; border:1px solid var(--v12-border); border-radius:var(--v12-radius-card); background:var(--v12-glass-regular); backdrop-filter:blur(var(--v12-blur-glass)); box-shadow:0 2px 8px var(--v12-shadow-small-color); }
.home-empty-icon { display:grid; place-items:center; width:72px; height:72px; border-radius:24px; color:var(--v12-text-primary); background:var(--v12-primary-soft); }
.task-home-empty h2 { margin:0; color:var(--v12-text-primary); font-size:20px; font-weight:600; }
.task-home-error,.task-home-warning { display:flex; flex:none; align-items:center; gap:8px; padding:12px 16px; border-radius:var(--v12-radius-button); color:var(--v12-error-text); background:var(--v12-error-bg); font-size:13px; }
.task-home-warning { color:var(--v12-warning-text); background:var(--v12-warning-bg); }
.task-home-error span,.task-home-warning span { flex:1; min-width:0; max-height:4.5em; overflow:auto; overflow-wrap:anywhere; white-space:pre-line; }
.task-home-error svg,.task-home-warning svg { flex:none; }
.task-home-error button { flex:none; border:0; padding:4px; color:inherit; background:transparent; font:inherit; cursor:pointer; text-decoration:underline; }
@media(max-width:1100px) { .task-home { padding:16px; gap:12px; } .task-home-header { min-height:48px; height:48px; } .task-home-title h1 { font-size:23px; } .home-task-grid { grid-template-columns:repeat(2,minmax(0,1fr)); grid-template-rows:repeat(2,minmax(224px,1fr)); grid-auto-rows:minmax(224px,1fr); } }
</style>
