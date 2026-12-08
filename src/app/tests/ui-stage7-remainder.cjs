'use strict';
// Resume only the unaffected tail after a regression-script selector/closure
// error. The original media run and its failure report remain unchanged.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {createHash}=require('node:crypto');
const {startElectronUiHarness}=require('./helpers/electron-ui-harness.cjs');
const sha=async f=>createHash('sha256').update(await fs.readFile(f)).digest('hex');
async function main(){
 const root=path.resolve(process.argv[2]),prior=JSON.parse(await fs.readFile(path.join(root,'ui-stage7-regression-report.json'),'utf8'));
 assert.equal(prior.checks.length,8);assert.equal(prior.products.length,3);assert.match(prior.error,/single is not defined/);
 let ui=await startElectronUiHarness({root,width:1536,height:900,trashMode:'relocate'});const report={root,priorReport:path.join(root,'ui-stage7-regression-report.json'),checks:[],screenshots:[],started:new Date().toISOString(),reason:'Independent retest of delete/restart tail after a test-only renderer closure error; no media regeneration.'};
 const waitClosed=()=>ui.waitFor(()=>[...document.querySelectorAll('.el-overlay-message-box')].every(n=>!n.getClientRects().length||getComputedStyle(n).visibility==='hidden'));
 const button=async text=>{await ui.waitFor(`Array.from(document.querySelectorAll('.el-message-box button')).some(n=>n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden'&&n.innerText.trim()===${JSON.stringify(text)})`);await ui.clickByText(text,{selector:'.el-message-box button'});await waitClosed();};
 try{
  await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));const settings=await ui.evaluate(()=>window.studio.getWorkspaceSettings()),single=prior.products.find(n=>n.count===1),multi=prior.products.find(n=>n.count===4&&n.fps===60),source=path.join(root,'fixtures','示例视频.mp4'),sourceBefore=await sha(source);
  assert.ok((await ui.evaluate(()=>window.studio.listTasks())).items.some(n=>n.id===single.id));await ui.click(`[data-task-id="${single.id}"] [aria-label^="删除任务"]`);await button('取消');assert.ok((await ui.evaluate(()=>window.studio.listTasks())).items.some(n=>n.id===single.id));assert.ok(await fs.stat(single.folder));report.checks.push('取消删除保持任务和归档');
  await ui.click(`[data-task-id="${single.id}"] [aria-label^="删除任务"]`);await button('移入回收站');await ui.waitFor(`window.studio.listTasks().then(value=>!value.items.some(n=>n.id===${JSON.stringify(single.id)}))`);await assert.rejects(fs.stat(single.folder),{code:'ENOENT'});assert.equal(await sha(source),sourceBefore);
  const exported=prior.checks.find(n=>n.name.startsWith('生成后编辑封面')).detail.exported;assert.equal(await sha(path.join(exported,'成片.mp4')),multi.finalSha256);assert.equal((await fs.readdir(settings.archiveRoot)).some(n=>n.startsWith('.studio-stage-')),false);report.checks.push('确认删除只回收受控归档，原片和外部导出哈希保持，取消无staging残留');report.screenshots.push(await ui.screenshot('stage7-delete-rechecked.png'));
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);report.firstExit=await ui.close();assert.equal(report.firstExit.code,0);assert.ok(!report.firstExit.forced);
  ui=await startElectronUiHarness({root,width:1536,height:900,trashMode:'relocate'});await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));const reloaded=await ui.evaluate(()=>window.studio.libraryList());assert.ok(reloaded.configs.some(n=>n.name==='阶段七回归配音'));assert.ok(reloaded.configs.some(n=>n.name==='阶段七独立副本'));assert.equal((await ui.evaluate(()=>window.studio.getWorkspaceSettings())).archiveRoot,settings.archiveRoot);assert.ok((await ui.evaluate(()=>window.studio.listTasks())).items.some(n=>n.id===multi.id));report.restartAudit=await ui.assertIsolation();assert.deepEqual(report.restartAudit.errors,[]);report.checks.push('关闭重开后两份素材配置、独立设置与剩余任务持久化');report.passed=true;
 }catch(error){report.error=error.stack;report.body=await ui.evaluate(()=>document.body.innerText).catch(()=>null);report.audit=await ui.audit().catch(()=>null);throw error;}
 finally{report.exit=await ui.close();report.finished=new Date().toISOString();await fs.writeFile(path.join(root,'ui-stage7-remainder-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root,passed:!!report.passed,error:report.error,exit:report.exit}));}
 assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
if(require.main===module)main().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={main};
