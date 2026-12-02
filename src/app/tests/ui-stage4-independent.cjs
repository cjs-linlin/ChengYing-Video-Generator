'use strict';
// Independent acceptance: production Vue/main/IPC in an owned hidden Electron.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { startElectronUiHarness } = require('./helpers/electron-ui-harness.cjs');
const { clickButton } = require('./ui-templates.cjs');
const json = async file => JSON.parse(await fs.readFile(file, 'utf8'));
async function sha(file) {
  const hash = crypto.createHash('sha256'), handle = await fs.open(file, 'r'), block = Buffer.alloc(524288);
  try { for (;;) { const { bytesRead } = await handle.read(block, 0, block.length, null); if (!bytesRead) break; hash.update(block.subarray(0, bytesRead)); } }
  finally { await handle.close(); }
  return hash.digest('hex');
}
async function tree(root, base = root) {
  const result = [];
  for (const ent of await fs.readdir(root, { withFileTypes: true })) {
    const file = path.join(root, ent.name);
    if (ent.isDirectory()) result.push(...await tree(file, base));
    else result.push({ relative: path.relative(base, file).replaceAll('\\', '/'), bytes: (await fs.stat(file)).size, sha256: await sha(file) });
  }
  return result.sort((a,b) => a.relative.localeCompare(b.relative));
}
async function main() {
  const goldenFile = process.env.STUDIO_STAGE3_GOLDEN || path.resolve(__dirname, '.cache/stage2/ui/99e11935-6016-4501-bb40-63a7c19b25a5/stage3-legacy-golden.json');
  const golden = await json(goldenFile), originalBefore = await tree(golden.result.folder);
  assert.equal(originalBefore.length, 12);
  for (const file of golden.files) assert.equal(await sha(path.join(golden.result.folder, file.relative)), file.sha256);
  let ui = await startElectronUiHarness({ width:1536, height:900, trashMode:'relocate' });
  const productionFiles = ['desktop/main.cjs','desktop/preload.cjs','desktop/core/archive-service.cjs','desktop/core/task-repository.cjs','desktop/core/workspace-settings.cjs','desktop/core/task-service.cjs','desktop/core/export-service.cjs','src/App.vue','src/settings/TaskReadOnlyView.vue','src/settings/StorageSettings.vue','tests/helpers/electron-ui-harness.cjs','tests/ui-stage4-independent.cjs','dist/index.html',...(await fs.readdir(path.resolve(__dirname,'../dist/assets'))).filter(n=>/\.(js|css)$/.test(n)).map(n=>'dist/assets/'+n)];
  const fingerprint = async () => Promise.all(productionFiles.map(async relative => ({relative,sha256:await sha(path.resolve(__dirname,'..',relative))})));
  const report = { role:'independent desktop tester; no production edits', started:new Date().toISOString(), root:ui.root, goldenFile, originalBefore, testedInputs:await fingerprint(), checks:[], screenshots:[], layouts:[], exits:[] };
  const pass = (name, detail) => { report.checks.push({name,detail}); console.log('PASS '+name); };
  const click = (text, selector='button') => clickButton(ui,text,{selector});
  const home = async () => { await click('首页','aside button'); await ui.waitFor(() => !!document.querySelector('.task-home')); };
  const settings = async () => { await click('设置','aside button'); await ui.waitFor(() => document.querySelector('.storage-settings')?.getAttribute('aria-busy') === 'false'); };
  const choose = async (field, directory) => { await ui.queueOpenDialog(directory); await click('选择'+(field==='archiveRoot'?'任务归档目录':'默认导出目录')); await ui.waitFor(() => document.querySelector('.storage-settings')?.getAttribute('aria-busy') === 'false'); };
  const save = async () => { await click('保存设置','.storage-toolbar button'); await ui.waitFor(() => document.querySelector('.storage-settings .storage-message[role=status]')?.textContent.includes('已保存')); };
  const list = async () => (await ui.evaluate(() => window.studio.listTasks())).items;
  const open = async id => {
    await click('刷新任务');
    await ui.waitFor('Array.from(document.querySelectorAll(".home-task-card")).some(n=>n.dataset.taskId==='+JSON.stringify(id)+'&&!n.querySelector("button").disabled)');
    await ui.evaluate(id => [...document.querySelectorAll('.home-task-card')].find(n=>n.dataset.taskId===id).querySelector('button').click(), id);
  };
  const shot = async name => { const s=await ui.screenshot(name); report.screenshots.push({...s,sha256:await sha(s.file)}); };
  const ready = () => ui.waitFor(() => !!document.querySelector('.stage3-result') && !document.querySelector('.stage3-toolbar button:disabled'), {timeoutMs:180000,message:'可操作成品页'});
  const settle = () => ui.waitFor(() => !document.querySelector('.archive-feedback [role=progressbar]') && !document.querySelector('.archive-feedback .archive-feedback-row strong'), {timeoutMs:180000,message:'归档、制作与清理终态'});
  const make = async (source,title) => {
    await home(); await click('新增视频','.task-home-actions button');
    await ui.waitFor(() => !!document.querySelector('.source-upload:not(:disabled)') || !!document.querySelector('.el-message-box')?.getClientRects().length, {message:'新建确认或创建页完成渲染'});
    if(await ui.evaluate(() => !!document.querySelector('.el-message-box')?.getClientRects().length)) await click('新建','.el-message-box button');
    await ui.waitFor(() => !!document.querySelector('.source-upload:not(:disabled)'));
    await ui.setInput('#creation-script',title+'。独立测试验证归档与后台会话。');
    await ui.queueOpenDialog(source); await ui.click('.source-upload'); await ui.waitFor(() => !!document.querySelector('.source-file'));
    await ui.setInput('#creation-cover',title); await ui.click('.generate-button'); await ui.waitFor(() => !!document.querySelector('.stage3-publish'));
    await click('开始生成','.stage3-footer button');
  };
  const layout = async label => {
    const geometry = await ui.evaluate(() => {
      const r=n=>n.getBoundingClientRect().toJSON();
      return {width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,panel:document.querySelector('.storage-panel')?r(document.querySelector('.storage-panel')):null,
        panels:[...document.querySelectorAll('.stage3-workspace>.stage3-panel')].map(r),
        directories:[...document.querySelectorAll('.storage-directory')].map(r),
        actions:[...document.querySelectorAll('.stage3-toolbar button')].filter(n=>n.getClientRects().length).map(n=>({name:n.innerText||n.getAttribute('aria-label'),...r(n)}))};
    });
    assert.ok(geometry.scroll<=geometry.width+1,label+': overflow');
    for(const a of geometry.actions) assert.ok(a.x>=-1&&a.right<=geometry.width+1&&a.top>=-1&&a.bottom<=geometry.height+1,label+': '+a.name);
    if(geometry.panel) assert.ok(geometry.panel.bottom<=geometry.height+1&&geometry.height-geometry.panel.bottom<=25,label+': panel bottom');
    if(geometry.directories.length===2) { assert.ok(Math.abs(geometry.directories[0].right-geometry.directories[1].right)<1); assert.ok(geometry.directories.every(r=>Math.abs(r.height-44)<1)); }
    if(geometry.panels.length===2) assert.ok(Math.abs(geometry.panels[0].bottom-geometry.panels[1].bottom)<1&&Math.abs(geometry.panels[0].top-geometry.panels[1].top)<1);
    report.layouts.push({label,...geometry});
  };
  const viewport = async (width,height,zoom) => { await ui.zoom(zoom); await ui.resize(width,height); await ui.waitFor(`Math.abs(innerWidth-${width/zoom})<2&&Math.abs(innerHeight-${height/zoom})<2`); };
  try {
    await ui.waitFor(() => !!document.querySelector('.home-primary-button:not(:disabled)'));
    const audit=await ui.audit(), legacyRoot=path.join(audit.paths.documents,'短视频工作台','任务'), archiveA=path.join(ui.root,'archive-A'), archiveB=path.join(ui.root,'archive-B'), exports=path.join(ui.root,'exports');
    for(const dir of [legacyRoot,archiveA,archiveB,exports]) await fs.mkdir(dir,{recursive:true});
    report.paths={legacyRoot,archiveA,archiveB,exports};
    const legacyId=golden.result.id, legacyFolder=path.join(legacyRoot,legacyId);
    await fs.cp(golden.result.folder,legacyFolder,{recursive:true});
    const legacyBefore=await tree(legacyFolder); assert.deepEqual(legacyBefore,originalBefore);
    const clone = async (id,name) => { const folder=path.join(legacyRoot,id); await fs.cp(golden.result.folder,folder,{recursive:true}); const rec=await json(path.join(folder,'task.json')); Object.assign(rec,{id,name}); await fs.writeFile(path.join(folder,'task.json'),JSON.stringify(rec,null,2)); return folder; };
    const noReportId='2026-12-01T01-01-01-001Z-11111111', noReportFolder=await clone(noReportId,'无报告旧任务B');
    const noReport=await json(path.join(noReportFolder,'task.json')); delete noReport.report; await fs.writeFile(path.join(noReportFolder,'task.json'),JSON.stringify(noReport,null,2)); await fs.unlink(path.join(noReportFolder,'成片','report.json')); const noReportBefore=await tree(noReportFolder);
    const futureId='2026-12-01T01-01-01-002Z-22222222', futureFolder=await clone(futureId,'未来meta只读样本');
    await fs.unlink(path.join(futureFolder,'task.json')); await fs.writeFile(path.join(futureFolder,'meta.json'),JSON.stringify({format:'studio-task',schemaVersion:999,id:futureId,name:'未来meta只读样本',status:'completed'})); const futureBefore=await tree(futureFolder);
    const badId='2026-12-01T01-01-01-003Z-33333333', badFolder=await clone(badId,'损坏meta不可写样本'); await fs.writeFile(path.join(badFolder,'meta.json'),'{broken'); const badBefore=await tree(badFolder);
    const duplicateId='2026-12-01T01-01-01-004Z-44444444', duplicateFolder=await clone(duplicateId,'跨根重复ID样本'); await fs.cp(duplicateFolder,path.join(archiveB,duplicateId),{recursive:true}); const duplicateBefore=await tree(duplicateFolder);
    await settings(); await choose('archiveRoot',archiveA); await choose('exportDirectory',exports); await save();
    await choose('archiveRoot',archiveB); await save(); await choose('archiveRoot',archiveA); await save();
    const settingsFile=path.join(audit.paths.userData,'studio-settings.json'), settingsBefore=await sha(settingsFile);
    const vanishing=path.join(ui.root,'vanishing-directory'); await fs.mkdir(vanishing); await choose('archiveRoot',vanishing); await fs.rmdir(vanishing); await click('保存设置','.storage-toolbar button');
    await ui.waitFor(() => !!document.querySelector('#storage-error-archiveRoot'));
    assert.equal(await sha(settingsFile),settingsBefore); assert.equal((await ui.evaluate(() => window.studio.getWorkspaceSettings())).archiveRoot,archiveA);
    await shot('independent-settings-invalid.png'); await click('取消','.storage-toolbar button');
    await ui.waitFor('document.querySelector(".storage-settings").textContent.includes('+JSON.stringify(archiveA)+')&&!document.querySelector("#storage-error-archiveRoot")');
    for(const [label,w,h,z] of [['standard',1536,900,1],['125',1536,900,1.25],['150',1536,900,1.5],['minimum',840,650,1]]) { await viewport(w,h,z); await layout('settings-'+label); await shot('independent-settings-'+label+'.png'); }
    await viewport(1536,900,1); pass('设置真实保存；保存前目录消失时字段报错且原配置字节不变；四种布局', {settingsBefore,layouts:report.layouts});
    await home(); await open(noReportId); await ui.waitFor(() => !!document.querySelector('.stage3-result')||!!document.querySelector('.stage3-read-only'));
    assert.ok(await ui.evaluate(() => document.querySelector('.stage3-preview video')?.src));
    const legacyExport=await ui.evaluate(id=>window.studio.exportDeliverables({taskId:id}),noReportId); assert.ok(legacyExport.ok,legacyExport.error); assert.equal(await sha(path.join(legacyExport.folder,'成片.mp4')),await sha(path.join(noReportFolder,'成片','final.mp4')));
    assert.deepEqual(await tree(noReportFolder),noReportBefore);
    pass('真实阶段3副本缺少记录report及report.json，仍显示已有final并导出，查看不重写', {legacyExport,files:noReportBefore});
    await home(); await open(futureId); await ui.waitFor(() => document.querySelector('.stage3-read-only')?.innerText.includes('当前只读'));
    assert.ok(!await ui.evaluate(() => [...document.querySelectorAll('.stage3-read-only button')].some(n=>/继续编辑|继续制作/.test(n.innerText))));
    for(const [label,w,h,z] of [['standard',1536,900,1],['125',1536,900,1.25],['150',1536,900,1.5],['minimum',840,650,1]]) { await viewport(w,h,z); await layout('readonly-'+label); await shot('independent-readonly-'+label+'.png'); }
    await viewport(1536,900,1);
    assert.ok((await ui.evaluate(id=>window.studio.exportDeliverables({taskId:id}),futureId)).ok);
    for(const [id,kind] of [[futureId,'future'],[badId,'corrupt'],[duplicateId,'conflict']]) {
      const entry=(await list()).find(t=>t.id===id); assert.equal(entry.kind,kind); assert.equal(entry.capabilities.edit,false); assert.equal(entry.capabilities.delete,false);
      for(const action of ['deleteTask','loadTask']) assert.ok((await ui.evaluate((action,id)=>window.studio[action](id),action,id)).error,action+' must reject '+kind);
      assert.ok((await ui.evaluate(id=>window.studio.savePlatform('xiaohongshu',{cover_text:'MUST_NOT_WRITE'},{taskId:id}),id)).error);
    }
    assert.deepEqual(await tree(futureFolder),futureBefore); assert.deepEqual(await tree(badFolder),badBefore); assert.deepEqual(await tree(duplicateFolder),duplicateBefore); assert.deepEqual(await tree(path.join(archiveB,duplicateId)),duplicateBefore);
    pass('future meta安全只读导出；损坏meta与有效task并存不回退；跨根重复ID拒绝载入/写入/删除且树哈希不变');
    const source=path.join(ui.root,'fixtures','independent-owned-source.mp4'); await fs.copyFile(ui.fixtures.source,source); const sourceHash=await sha(source);
    await make(source,'独立原片删除后编辑'); await ready();
    const created=(await list()).find(t=>t.kind==='current'), folder=path.join(archiveA,created.id), record=await json(path.join(folder,'meta.json')), ownedSource=path.join(folder,record.source.relative), final=path.join(folder,'成片','final.mp4');
    assert.equal(record.schemaVersion,1); assert.equal(record.status,'completed'); assert.equal(await sha(ownedSource),sourceHash); assert.equal(record.source.sha256,sourceHash); assert.ok(!JSON.stringify(record).includes(source));
    const finalHash=await sha(final); report.archive={folder,record,files:await tree(folder)};
    await fs.unlink(source); await home(); await open(created.id); await ready();
    await click('编辑封面'); await ui.waitFor(() => !!document.querySelector('.stage3-cover-edit') && document.querySelector('.stage3-preview video')?.readyState>=1); await ui.setInput('#stage3-edit-title','外部原片已移除后保存'); await shot('independent-source-removed-editor.png');
    await click('保存封面','.stage3-toolbar button'); await ready();
    assert.equal((await json(path.join(folder,'平台素材','小红书','编辑数据.json'))).cover_text,'外部原片已移除后保存'); assert.equal(await sha(final),finalHash); assert.equal(await sha(ownedSource),sourceHash);
    const exported=await ui.evaluate(id=>window.studio.exportDeliverables({taskId:id}),created.id); assert.ok(exported.ok,exported.error); assert.equal(await sha(path.join(exported.folder,'成片.mp4')),finalHash);
    pass('新meta/归档源一致；删除隔离外部源后重开、编辑封面并导出，仅使用归档副本',{created:created.id,sourceHash,finalHash,exported});
    const large=path.join(ui.root,'fixtures','independent-large.mp4'); await fs.copyFile(ui.fixtures.source,large); const handle=await fs.open(large,'a'),header=Buffer.alloc(8),block=Buffer.alloc(524288,37); header.writeUInt32BE(64*1024*1024+8);header.write('free',4);try{await handle.write(header);for(let i=0;i<128;i++)await handle.write(block);}finally{await handle.close();}const largeHash=await sha(large);
    await ui.evaluate(() => {window.__independentProgress=[];window.studio.onArchiveProgress(e=>window.__independentProgress.push(e));});
    await ui.archiveControl({delayMs:50}); const beforeIds=new Set((await list()).map(t=>t.id)); await make(large,'后台A不得覆盖旧B');
    await ui.waitFor(() => !!document.querySelector('.archive-feedback [role=progressbar]')); await home(); await open(noReportId); await ui.waitFor(() => document.querySelector('.stage3-read-only h1')?.innerText==='无报告旧任务B'); await shot('independent-copy-view-B.png');
    await settle(); assert.equal(await ui.evaluate(() => document.querySelector('.stage3-read-only h1')?.innerText),'无报告旧任务B');
    const added=(await list()).find(t=>!beforeIds.has(t.id)); assert.ok(added); const exportsBefore=await fs.readdir(exports); await click('导出视频与封面','.stage3-read-only .stage3-toolbar button');
    await ui.waitFor(() => document.querySelector('.stage3-read-only')?.innerText.includes('已导出'));
    const newExport=(await fs.readdir(exports)).filter(n=>!exportsBefore.includes(n)); assert.equal(newExport.length,1); const bExport=path.join(exports,newExport[0]); assert.equal(await sha(path.join(bExport,'成片.mp4')),await sha(path.join(noReportFolder,'成片','final.mp4')));
    assert.notEqual(await sha(path.join(bExport,'成片.mp4')),await sha(path.join(archiveA,added.id,'成片','final.mp4')));
    const progress=await ui.evaluate(()=>window.__independentProgress), copied=progress.filter(p=>p.taskId===added.id&&p.phase==='copying').map(p=>p.copiedBytes); assert.ok(new Set(copied).size>=3); assert.ok(copied.every((n,i)=>!i||n>=copied[i-1]));
    pass('真实64MiB复制中查看B，A完成仍显示B；通过可见按钮导出B，字节不同于A',{added:added.id,bExport,progress});
    const countBefore=(await list()).length, callsBefore=(await ui.audit()).backendCalls.filter(c=>c.kind==='media').length;
    await ui.archiveControl({delayMs:50}); await make(large,'独立取消无坏卡'); await ui.waitFor(() => !!document.querySelector('.archive-feedback [role=progressbar]')); await click('取消归档','.archive-feedback button'); await settle();
    assert.equal((await list()).length,countBefore); assert.equal((await fs.readdir(archiveA)).filter(n=>n.startsWith('.studio-stage-')).length,0); assert.equal((await ui.audit()).backendCalls.filter(c=>c.kind==='media').length,callsBefore); assert.equal(await sha(large),largeHash);
    pass('复制中真实取消后正式任务数不变、无暂存、未启动媒体，源摘要不变');
    await ui.archiveControl({failAfterBytes:524288,failCleanupOnce:true});
    // Retry the cancelled draft through its real publish button. This also
    // verifies draft/source authorization remains available after cancellation.
    await click('开始生成','.stage3-footer button'); await ui.waitFor(() => [...document.querySelectorAll('.archive-feedback button')].some(n=>n.innerText==='重试清理'));
    assert.equal((await list()).length,countBefore); assert.equal((await fs.readdir(archiveA)).filter(n=>n.startsWith('.studio-stage-')).length,1); await shot('independent-cleanup-failure.png'); await click('重试清理','.archive-feedback button');
    await settle();
    await ui.waitFor(() => ![...document.querySelectorAll('.archive-feedback button')].some(n=>n.innerText==='重试清理') && document.querySelector('.archive-feedback')?.innerText.includes('未完成的归档已清理'));
    assert.equal((await fs.readdir(archiveA)).filter(n=>n.startsWith('.studio-stage-')).length,0); assert.equal(await sha(large),largeHash); assert.equal((await list()).length,countBefore); await ui.archiveControl({});
    pass('受控真实写入ENOSPC及清理EBUSY，残留可见且安全重试清净，无坏卡与源改写');
    assert.deepEqual(await tree(legacyFolder),legacyBefore); assert.deepEqual(await tree(noReportFolder),noReportBefore);
    await home(); await open(legacyId); await ready();
    const exactGoldenExport=await ui.evaluate(id=>window.studio.exportDeliverables({taskId:id}),legacyId); assert.ok(exactGoldenExport.ok,exactGoldenExport.error); assert.equal(await sha(path.join(exactGoldenExport.folder,'成片.mp4')),golden.files.find(f=>f.relative==='成片\\final.mp4').sha256); assert.deepEqual(await tree(legacyFolder),legacyBefore);
    await home(); await click('刷新任务');
    const legacyDisplayName=(await list()).find(t=>t.id===legacyId).name;
    await click('删除任务：'+legacyDisplayName,'.home-task-card button'); await ui.waitFor(() => !!document.querySelector('.el-message-box')?.getClientRects().length);
    assert.ok(await ui.evaluate(()=>document.querySelector('.el-message-box').innerText.includes('仅清理任务归档目录内的副本，不影响原位置原始素材'))); await shot('independent-legacy-delete.png'); await click('移入回收站','.el-message-box button'); await ui.waitFor(async()=>!(await window.studio.listTasks()).items.some(t=>t.id==='2026-12-02T03-00-56-066Z-faba07ec')); await assert.rejects(fs.stat(legacyFolder),{code:'ENOENT'});
    assert.deepEqual(await tree(golden.result.folder),originalBefore); assert.ok(await fs.stat(ui.fixtures.source)); assert.ok(await fs.stat(bExport)); report.originalAfter=await tree(golden.result.folder);
    pass('真实golden副本查看保持12文件字节、删除仅rename受控副本；原golden/源/导出保留');
    report.audit=await ui.assertIsolation(); assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0); report.exits.push(await ui.close()); assert.equal(report.exits.at(-1).code,0); assert.ok(!report.exits.at(-1).forced);
    ui=await startElectronUiHarness({root:report.root,width:1536,height:900,trashMode:'relocate'});await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));
    const reloaded=await ui.evaluate(()=>window.studio.getWorkspaceSettings());assert.equal(reloaded.archiveRoot,archiveA);assert.equal(reloaded.exportDirectory,exports);await open(created.id);await ready(); assert.ok(await ui.evaluate(()=>document.querySelector('.stage3-preview video')?.src));assert.equal(await sha(ownedSource),sourceHash);
    pass('关闭重启正常、设置与跨根列表持久化；外部源缺失任务仍可重开',reloaded); report.restartAudit=await ui.assertIsolation();assert.deepEqual(report.restartAudit.errors,[]);
  } catch(error) { report.error=error.stack;report.failureBody=await ui.evaluate(()=>document.body.innerText).catch(()=>null);report.failureAudit=await ui.audit().catch(()=>null);await shot('independent-failure.png').catch(()=>{});throw error; }
  finally {
    report.exits.push(await ui.close());report.logs=ui.logs();report.finished=new Date().toISOString();report.testedInputsAfter=await fingerprint();
    const output=path.join(report.root,'ui-stage4-independent-report.json');await fs.writeFile(output,JSON.stringify(report,null,2));console.log(JSON.stringify({report:output,checks:report.checks.length,error:report.error,exits:report.exits}));
  }
  assert.ok(report.exits.every(e=>e.code===0&&!e.forced));
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={main,tree,sha};
