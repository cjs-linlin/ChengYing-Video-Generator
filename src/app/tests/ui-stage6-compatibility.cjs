'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {startElectronUiHarness,appRoot}=require('./helpers/electron-ui-harness.cjs');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hash=async file=>createHash('sha256').update(await fs.readFile(file)).digest('hex');
const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));
async function main(){
 const ui=await startElectronUiHarness({width:1536,height:900}),report={root:ui.root,checks:[],screenshots:[]};
 const shot=async name=>report.screenshots.push(await ui.screenshot(name));
 try{
  await ui.waitFor(()=>!!document.querySelector('.home-refresh:not(:disabled)'));
  const settings=await ui.evaluate(()=>window.studio.getWorkspaceSettings());
  const legacy=await json(path.join(appRoot,'tests/.cache/stage2/ui/99e11935-6016-4501-bb40-63a7c19b25a5/stage3-legacy-golden.json'));
  const stage5=await json(path.join(appRoot,'tests/.cache/stage2/ui/8b485b32-d6f5-41a4-bbf7-2118aaca9802/ui-stage5-independent-report.json'));
  const roots=[{kind:'legacy',folder:legacy.result.folder,id:legacy.result.id,file:'task.json'},{kind:'current',folder:stage5.generated.folder,id:stage5.generated.id,file:'meta.json'}];
  const stage6=await json(path.join(appRoot,'tests/.cache/stage2/ui/4cf0da3c-36a2-41c5-a434-9200ad726944/stage6-independent-report.json'));
  roots.push({kind:'current',folder:stage6.task.folder,id:stage6.task.id,file:'meta.json'});
  for(const row of roots){const copied=path.join(settings.archiveRoot,row.id);await fs.cp(row.folder,copied,{recursive:true,errorOnExist:true});row.originalHash=await hash(path.join(row.folder,row.file));row.copy=copied;row.before=await hash(path.join(copied,row.file));}
  const futureId='2026-12-02T23-59-59-999Z-'+randomUUID().slice(0,8),futureFolder=path.join(settings.archiveRoot,futureId);await fs.cp(roots[1].folder,futureFolder,{recursive:true,errorOnExist:true});const future=await json(path.join(futureFolder,'meta.json'));future.id=futureId;future.schemaVersion=999;future.name='独立未来版本';await fs.writeFile(path.join(futureFolder,'meta.json'),JSON.stringify(future));roots.push({kind:'future',copy:futureFolder,id:futureId,file:'meta.json',before:await hash(path.join(futureFolder,'meta.json'))});
  await ui.click('.home-refresh');await ui.waitFor(()=>document.querySelectorAll('[data-task-id]').length===4);const items=(await ui.evaluate(()=>window.studio.listTasks())).items;assert.equal(items.find(n=>n.id===roots[0].id).kind,'legacy');assert.equal(items.find(n=>n.id===roots[1].id).kind,'current');assert.equal(items.find(n=>n.id===roots[2].id).kind,'current');assert.equal(items.find(n=>n.id===futureId).kind,'future');
  for(const row of roots){
   const before=(await ui.audit()).backendCalls.length;
   await ui.waitFor(`!!document.querySelector('[data-task-id="${row.id}"] [aria-label^="打开任务"]:not(:disabled)')`);
   await ui.click(`[data-task-id="${row.id}"] [aria-label^="打开任务"]`);await ui.waitFor(()=>!!document.querySelector('.stage3-read-only video')?.src);await ui.waitFor(()=>document.querySelector('.stage3-read-only video')?.readyState>=1,{timeoutMs:15000});
   assert.equal((await ui.audit()).backendCalls.length,before,'eye opens only existing metadata/products');assert.equal(await hash(path.join(row.copy,row.file)),row.before);
   if(row.kind==='future'){assert.equal(await ui.evaluate(()=>[...document.querySelectorAll('.stage3-read-only button')].some(n=>/继续编辑|继续制作/.test(n.innerText))),false);await shot('stage6-independent-future-readonly.png');}
   else await shot('stage6-independent-'+row.kind+'-fastview.png');
   await ui.click('.stage3-read-only [aria-label="返回上一页"]');await ui.waitFor(()=>!!document.querySelector('.task-home'));
  }
  report.checks.push('legacy/schema2/future真实既有产物秒开，眼睛操作无后台调用、metadata不改写、future无编辑入口');
  for(const [index,count,fps,gain]of [[1,3,30,'100%'],[2,4,60,'50%']]){
   const row=roots[index];await ui.waitFor(`!!document.querySelector('[data-task-id="${row.id}"] [aria-label^="打开任务"]:not(:disabled)')`);await ui.click(`[data-task-id="${row.id}"] [aria-label^="打开任务"]`);
   await ui.waitFor(()=>[...document.querySelectorAll('.stage3-read-only button')].some(n=>n.getClientRects().length&&!n.disabled&&n.innerText.trim()==='继续编辑'));
   await ui.clickByText('继续编辑',{selector:'.stage3-read-only button'});await ui.waitFor(()=>!!document.querySelector('.stage3-result [aria-label="继续编辑"]:not(:disabled)'));await ui.click('[aria-label="继续编辑"]');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));await ui.waitFor(`document.querySelectorAll('.stage5-column').length===${count}`);assert.equal((await ui.audit()).backendCalls.filter(n=>n.kind==='narration').length,0);assert.match(await ui.evaluate(()=>document.querySelector('.stage6-gain').innerText),new RegExp(gain));
   if(index===2){await ui.click('.stage5-stage-select',1);assert.equal(await ui.evaluate(()=>document.querySelector('.stage6-transitions [aria-label="左右滑入"]').getAttribute('aria-pressed')),'true');await shot('stage6-independent-reopened-schema3.png');}
   await ui.click('.stage5-next');await ui.waitFor(()=>!!document.querySelector('#stage6-fps'));assert.match(await ui.evaluate(()=>document.querySelector('#stage6-fps').closest('.el-select').innerText),new RegExp(fps+' fps'));assert.equal(await hash(path.join(row.copy,'meta.json')),row.before);report.checks.push(`schema${index+1}显式恢复${count}段，归档音频0TTS、gain${gain}/${fps}fps、meta原样`);
   await ui.clickByText('首页',{selector:'.stage1-navigation button'});await ui.waitFor(()=>!!document.querySelector('.task-home'));
  }
  await ui.waitFor(`!!document.querySelector('[data-task-id="${roots[2].id}"] [aria-label^="打开任务"]:not(:disabled)')`);await ui.click(`[data-task-id="${roots[2].id}"] [aria-label^="打开任务"]`);await ui.waitFor(()=>[...document.querySelectorAll('.stage3-read-only button')].some(n=>!n.disabled&&n.innerText.trim()==='继续编辑'));await ui.clickByText('继续编辑',{selector:'.stage3-read-only button'});await ui.waitFor(()=>!!document.querySelector('.stage3-result [aria-label="继续编辑"]:not(:disabled)'));await ui.click('[aria-label="继续编辑"]');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
  report.playback=[];
  for(const label of ['试听当前配音','试听当前音乐','同步试听']){
   if(label==='同步试听')await ui.clickByText(label,{selector:'.stage5-panel-bottom button'});else await ui.click(`[aria-label="${label}"]`);
   await ui.waitFor(()=>!!document.querySelector('.stage6-audio-player audio')?.src,{timeoutMs:65000});await ui.waitFor(()=>document.querySelector('.stage6-audio-player audio')?.readyState>=2&&!document.querySelector('.stage6-audio-player audio')?.paused,{timeoutMs:15000});
   const before=await ui.evaluate(()=>document.querySelector('.stage6-audio-player audio').currentTime);await sleep(400);const after=await ui.evaluate(()=>document.querySelector('.stage6-audio-player audio').currentTime);assert.ok(after>before+.1,label+' actual clock advances');report.playback.push({label,before,after});
  }
  await ui.click('.stage5-stage-select',1);await ui.clickByText('预览转场',{selector:'.stage6-transitions button'});await ui.waitFor(()=>document.querySelector('.stage6-boundary-player')?.readyState>=2&&!document.querySelector('.stage6-boundary-player')?.paused,{timeoutMs:120000});const beforeVideo=await ui.evaluate(()=>document.querySelector('.stage6-boundary-player').currentTime);await sleep(350);const afterVideo=await ui.evaluate(()=>document.querySelector('.stage6-boundary-player').currentTime);assert.ok(afterVideo>beforeVideo+.1);report.playback.push({label:'真实边界视频',before:beforeVideo,after:afterVideo});assert.equal((await ui.audit()).backendCalls.filter(n=>n.kind==='narration').length,0);await shot('stage6-independent-reopened-boundary-playing.png');report.checks.push('归档重开后三种真实声音及边界视频currentTime持续前进，0新增TTS');
  for(const row of roots.filter(n=>n.folder))assert.equal(await hash(path.join(row.folder,row.file)),row.originalHash,'source test archive untouched');
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);report.passed=true;
 }catch(error){report.error=error.stack;try{report.body=await ui.evaluate(()=>document.body.innerText);report.audit=await ui.audit();await shot('stage6-independent-compat-failure.png');}catch{}throw error;}
 finally{report.exit=await ui.close();await fs.writeFile(path.join(ui.root,'stage6-compatibility-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:ui.root,passed:!!report.passed,error:report.error,exit:report.exit}));}
}
if(require.main===module)main().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
module.exports={main};
