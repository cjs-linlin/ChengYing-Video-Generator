import { ref, computed, watch, onScopeDispose } from 'vue';
import { TASK_PAGE_SIZE } from './task-presentation.mjs';

export function useTaskList(api, active = ref(true)) {
  const tasks = ref([]), loading = ref(false), listError = ref(''), currentPage = ref(1);
  const pageCount = computed(() => Math.max(1, Math.ceil(tasks.value.length / TASK_PAGE_SIZE)));
  const visibleTasks = computed(() => tasks.value.slice((currentPage.value - 1) * TASK_PAGE_SIZE, currentPage.value * TASK_PAGE_SIZE));
  let listVersion = 0, thumbnailVersion = 0, disposed = false;

  watch(pageCount, count => { currentPage.value = Math.min(currentPage.value, count); }, { flush: 'sync' });
  watch([visibleTasks, active], async ([rows, isActive]) => {
    const version = ++thumbnailVersion, list = listVersion;
    if (!isActive) return;
    // Sequential requests let page changes discard work that has not started.
    for (const row of rows) {
      if (disposed || version !== thumbnailVersion || list !== listVersion) return;
      if (row.thumbnailState !== 'idle' || row.status === 'running') continue;
      row.thumbnailState = 'loading';
      try {
        const result = await api.taskThumbnail(row.id);
        if (disposed || list !== listVersion) return;
        row.thumbnail = result.url || '';
        row.thumbnailSource = result.source || '';
        row.thumbnailState = row.thumbnail ? 'ready' : 'unavailable';
      } catch {
        if (!disposed && list === listVersion) row.thumbnailState = 'unavailable';
      }
    }
  }, { flush: 'post' });

  async function refresh() {
    const version = ++listVersion;
    thumbnailVersion++;
    loading.value = true; listError.value = '';
    try {
      const rows = await api.listTasks();
      if (disposed || version !== listVersion) return;
      if (!Array.isArray(rows)) throw new Error('任务列表格式无效');
      tasks.value = rows.map(row => ({ ...row, thumbnail: '', thumbnailSource: '', thumbnailState: 'idle' }));
    } catch (error) {
      if (!disposed && version === listVersion) {
        listError.value = `任务列表读取失败：${error.message || '请稍后重试'}`;
        // Refresh invalidates in-flight thumbnails even when listing fails.
        // Requeue those rows so the retained list cannot stay loading forever.
        tasks.value = tasks.value.map(row => ({ ...row, thumbnailState:row.thumbnailState === 'loading' ? 'idle' : row.thumbnailState }));
      }
    } finally { if (!disposed && version === listVersion) loading.value = false; }
  }

  function setPage(page) {
    currentPage.value = Math.max(1, Math.min(pageCount.value, page));
  }
  function removeLocal(id) { tasks.value = tasks.value.filter(row => row.id !== id); }
  function markThumbnailUnavailable(id) {
    const row = tasks.value.find(task => task.id === id);
    if (row) { row.thumbnail = ''; row.thumbnailState = 'unavailable'; }
  }
  onScopeDispose(() => { disposed = true; listVersion++; thumbnailVersion++; });
  return { tasks, loading, listError, currentPage, pageCount, visibleTasks, refresh, setPage, removeLocal, markThumbnailUnavailable };
}
