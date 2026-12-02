const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { trashTask } = require('../desktop/task-safety.cjs');
const base = '2026-11-02T12-00-00-000Z-';
async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'task-safe-test-'));
  const tasks=path.join(root,'任务'), bin=path.join(root,'recycle'), shared=path.join(root,'共享素材'), source=path.join(root,'original.mp4'), exported=path.join(root,'export.jpg');
  await Promise.all([fs.mkdir(tasks),fs.mkdir(bin),fs.mkdir(shared),fs.writeFile(source,'source'),fs.writeFile(exported,'export')]);
  t.after(async()=>{const relative=path.relative(os.tmpdir(),root);if(!relative||relative.startsWith('..')||path.isAbsolute(relative)||!path.basename(root).startsWith('task-safe-test-'))throw new Error('unsafe cleanup');await fs.rm(root,{recursive:true,force:true})});
  const make=async(id,status='completed')=>{const dir=path.join(tasks,id);await fs.mkdir(dir);await fs.writeFile(path.join(dir,'task.json'),JSON.stringify({id,status,inputVideo:source}));await fs.writeFile(path.join(dir,'口播稿.txt'),'copy');await fs.mkdir(path.join(dir,'成片'));await fs.writeFile(path.join(dir,'成片','final.mp4'),'result');return dir};
  return {root,tasks,bin,shared,source,exported,make,trash: target=>fs.rename(target,path.join(bin,path.basename(target)))};
}
test('确认后只回收指定任务，重复删除提示，其他文件保留并可恢复', async t=>{
 const f=await setup(t), id=base+'12345678', other=base+'87654321';await f.make(id);await f.make(other);
 assert.deepEqual(await trashTask(f.tasks,id,f.trash),{ok:true,id});
 assert.equal(await fs.readFile(f.source,'utf8'),'source');assert.equal(await fs.readFile(f.exported,'utf8'),'export');assert.ok(await fs.stat(path.join(f.tasks,other)));
 await assert.rejects(trashTask(f.tasks,id,f.trash),/不存在/);
 await fs.rename(path.join(f.bin,id),path.join(f.tasks,id));assert.equal(await fs.readFile(path.join(f.tasks,id,'成片','final.mp4'),'utf8'),'result');
});
test('拒绝越界、异常记录、运行中及回收站权限失败',async t=>{
 const f=await setup(t), running=base+'aaaaaaaa', normal=base+'bbbbbbbb', broken=base+'cccccccc';await f.make(running,'running');await f.make(normal);await f.make(broken);await fs.writeFile(path.join(f.tasks,broken,'task.json'),'{bad');
 for(const invalid of ['../original.mp4','', '.',base+'ZZZZZZZZ',path.join(f.tasks,normal)])await assert.rejects(trashTask(f.tasks,invalid,f.trash));
 await assert.rejects(trashTask(f.tasks,running,f.trash),/正在运行/);await assert.rejects(trashTask(f.tasks,broken,f.trash));
 await assert.rejects(trashTask(f.tasks,normal,async()=>{throw new Error('权限不足')}),/未删除/);assert.ok(await fs.stat(path.join(f.tasks,normal)));
});
test('拒绝任务目录和内部目录重解析点',async t=>{
 const f=await setup(t), linked=base+'dddddddd', inside=base+'eeeeeeee';await fs.symlink(f.shared,path.join(f.tasks,linked),'junction');
 await assert.rejects(trashTask(f.tasks,linked,f.trash),/安全|链接/);
 const dir=await f.make(inside);await fs.symlink(f.shared,path.join(dir,'junction'),'junction');await assert.rejects(trashTask(f.tasks,inside,f.trash),/链接|重解析/);assert.ok(await fs.stat(f.shared));
});
