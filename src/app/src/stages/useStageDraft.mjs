import { computed, readonly, ref, shallowRef } from 'vue';
import { cloneProject, MAX_HISTORY, newProject, projectError } from './stage-model.mjs';

// Only the JSON editing project and selection enter history. Network state stays in App.
export function useStageDraft(initialProject = newProject()) {
  const initialError = projectError(initialProject);
  if (initialError) throw new Error(initialError);
  const project = shallowRef(cloneProject(initialProject));
  const selectedStageId = ref(project.value.stages[0].id);
  const past = shallowRef([]);
  const future = shallowRef([]);
  const clean = ref(JSON.stringify(project.value));
  const dirtyOverride = ref(false);
  const dirty = computed(() => dirtyOverride.value || JSON.stringify(project.value) !== clean.value);
  const snapshot = () => ({ project: cloneProject(project.value), selectedStageId: selectedStageId.value });
  function select(id) {
    selectedStageId.value = project.value.stages.some(stage => stage.id === id) ? id : project.value.stages[0].id;
  }
  function restore(state) {
    project.value = cloneProject(state.project);
    select(state.selectedStageId);
  }
  function commit(nextProject, nextSelectedStageId = selectedStageId.value) {
    const error = projectError(nextProject);
    if (error) throw new Error(error);
    const next = cloneProject(nextProject);
    if (JSON.stringify(next) === JSON.stringify(project.value)) { select(nextSelectedStageId); return false; }
    past.value = [...past.value.slice(-(MAX_HISTORY - 1)), snapshot()];
    future.value = [];
    project.value = next;
    select(nextSelectedStageId);
    return true;
  }
  function undo() {
    if (!past.value.length) return false;
    future.value = [...future.value, snapshot()];
    const state = past.value.at(-1);
    past.value = past.value.slice(0, -1);
    restore(state);
    return true;
  }
  function redo() {
    if (!future.value.length) return false;
    past.value = [...past.value.slice(-(MAX_HISTORY - 1)), snapshot()];
    const state = future.value.at(-1);
    future.value = future.value.slice(0, -1);
    restore(state);
    return true;
  }
  function reset(nextProject = newProject(), options = {}) {
    const error = projectError(nextProject);
    if (error) throw new Error(error);
    project.value = cloneProject(nextProject);
    select(options.selectedStageId);
    past.value = [];
    future.value = [];
    clean.value = JSON.stringify(project.value);
    dirtyOverride.value = !!options.dirty;
  }
  function markClean() { clean.value = JSON.stringify(project.value); dirtyOverride.value = false; }
  return { project: readonly(project), selectedStageId, canUndo: computed(() => past.value.length > 0), canRedo: computed(() => future.value.length > 0), dirty, commit, undo, redo, reset, markClean, setSelectedStage: select };
}
