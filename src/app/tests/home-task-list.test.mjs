import test from 'node:test';
import assert from 'node:assert/strict';
import { effectScope, nextTick, ref } from 'vue';
import { useTaskList } from '../src/home/useTaskList.mjs';
import { pageEntries, taskDate, taskStatus } from '../src/home/task-presentation.mjs';

const rows = count => Array.from({ length: count }, (_, index) => ({ id: String(index + 1), status: 'completed' }));
const tick = async () => { await nextTick(); await new Promise(resolve => setImmediate(resolve)); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function start(api, active) {
  const scope = effectScope();
  return { list: scope.run(() => useTaskList(api, active)), close: () => scope.stop() };
}

test('page size eight; no thumbnails for later pages until requested', async () => {
  const calls = [];
  const { list, close } = start({ listTasks: async () => rows(9), taskThumbnail: async id => { calls.push(id); return { url: id }; } });
  try {
    await list.refresh(); await tick();
    assert.equal(list.visibleTasks.value.length, 8); assert.equal(list.pageCount.value, 2);
    assert.deepEqual(calls, ['1','2','3','4','5','6','7','8']);
    list.setPage(2); await tick(); assert.equal(list.visibleTasks.value[0].id, '9'); assert.equal(calls.at(-1), '9');
    list.removeLocal('9'); assert.equal(list.currentPage.value, 1); assert.equal(list.pageCount.value, 1);
    list.setPage(99); assert.equal(list.currentPage.value, 1);
  } finally { close(); }
});

test('latest refresh wins even when old request finishes last', async () => {
  const a = deferred(), b = deferred(); let count = 0;
  const { list, close } = start({ listTasks: () => (++count === 1 ? a.promise : b.promise), taskThumbnail: async () => ({}) });
  try { const first = list.refresh(), second = list.refresh(); b.resolve(rows(1)); await second; a.resolve(rows(12)); await first; assert.equal(list.tasks.value.length, 1); assert.equal(list.loading.value, false); }
  finally { close(); }
});

test('page switch and return while thumbnail is pending does not leave loading stuck', async () => {
  const image = deferred(); let first = true;
  const { list, close } = start({ listTasks: async () => rows(9), taskThumbnail: id => { if (id === '1' && first) { first = false; return image.promise; } return Promise.resolve({ url: 'thumb-'+id }); } });
  try {
    await list.refresh(); await nextTick(); list.setPage(2); await nextTick(); list.setPage(1); await nextTick(); image.resolve({ url: 'thumb-1' }); await tick();
    assert.equal(list.tasks.value[0].thumbnail, 'thumb-1');
    assert.ok(list.visibleTasks.value.every(row => row.thumbnailState !== 'loading'));
  } finally { close(); }
});

test('inactive home stops starting thumbnail work; active home resumes', async () => {
  const active = ref(false), calls = [];
  const { list, close } = start({ listTasks: async () => rows(8), taskThumbnail: async id => { calls.push(id); return {}; } }, active);
  try { await list.refresh(); await tick(); assert.equal(calls.length, 0); active.value = true; await tick(); assert.equal(calls.length, 8); }
  finally { close(); }
});

test('read errors stay distinct from empty tasks; successful retry clears error', async () => {
  let fail = true;
  const { list, close } = start({ listTasks: async () => { if (fail) throw new Error('测试读取失败'); return []; }, taskThumbnail: async () => ({}) });
  try { await list.refresh(); assert.match(list.listError.value, /测试读取失败/); assert.equal(list.loading.value, false); fail = false; await list.refresh(); assert.equal(list.listError.value, ''); assert.deepEqual(list.tasks.value, []); }
  finally { close(); }
});

test('refresh of shrinking list clamps page; disposal rejects late updates', async () => {
  let data = rows(17); const wait = deferred();
  const { list, close } = start({ listTasks: async () => data, taskThumbnail: async () => ({}) });
  await list.refresh(); list.setPage(3); data = rows(1); await list.refresh(); assert.equal(list.currentPage.value, 1);
  data = wait.promise; const pending = list.refresh(); close(); wait.resolve(rows(8)); await pending; assert.equal(list.tasks.value.length, 1);
});

test('relative dates, normal status and real page numbers', () => {
  const now = new Date(2026,11,2,16,0);
  assert.equal(taskDate(new Date(2026,11,2,14,25).toISOString(), now), '今天 14:25');
  assert.equal(taskDate(new Date(2026,10,17,16,41).toISOString(), now), '11-17 16:41');
  assert.equal(taskDate('bad', now), '时间未知'); assert.equal(taskStatus('completed'), null);
  assert.equal(taskStatus('failed').text, '生成失败');
  assert.deepEqual(pageEntries(1,2), [1,2]); assert.deepEqual(pageEntries(1,10), [1,2,3,'gap-last']);
  const last = pageEntries(10,10).filter(v => typeof v === 'number'); assert.equal(last.at(-1),10); assert.equal(new Set(last).size,last.length);
});

test('failed refresh requeues in-flight thumbnail rows on retained list',async()=>{
  const pending=deferred();let listing=0,thumbnail=0;
  const {list,close}=start({listTasks:async()=>{if(++listing===2)throw new Error('刷新失败');return rows(2);},taskThumbnail:async id=>{if(++thumbnail===1)return pending.promise;return {url:'new-'+id};}});
  try {
    await list.refresh();await nextTick();assert.equal(list.tasks.value[0].thumbnailState,'loading');
    await list.refresh();await tick();pending.resolve({url:'stale'});await tick();
    assert.match(list.listError.value,/刷新失败/);assert.deepEqual(list.tasks.value.map(row=>row.thumbnail),['new-1','new-2']);
    assert.ok(list.tasks.value.every(row=>row.thumbnailState==='ready'));
  }finally{close();}
});
