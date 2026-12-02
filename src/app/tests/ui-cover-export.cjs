'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {startElectronUiHarness}=require('./helpers/electron-ui-harness.cjs');
const {clickButton}=require('./ui-templates.cjs');
const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
async function main(){
 const ui=await startElectronUiHarness({width:1552,height:939});
 const report={root:ui.root,checks:[],screenshots:[]};
 const pass=message=>{report.checks.push(message);console.log('PASS '+message);};
 const click=(text,selector)=>clickButton(ui,text,{selector:selector||'button'});
 const shot=async name=>report.screenshots.push(await ui.screenshot(name));
 const saveCover=async()=>{await click('保存封面','.stage3-toolbar button');await ui.waitFor(()=>!document.querySelector('.stage3-toolbar button:disabled'),{timeoutMs:60000,message:'封面保存响应'});assert.ok(await ui.evaluate(()=>!!document.querySelector('.stage3-result')),await ui.evaluate(()=>document.body.innerText.slice(0,2500)));};
 const resultReady=()=>ui.waitFor(()=>!!document.querySelector('.stage3-result')&&!document.querySelector('.stage3-toolbar button:disabled'),{timeoutMs:180000,message:'真实成片与三平台完成'});
 const dialogsClosed=()=>ui.waitFor(()=>[...document.querySelectorAll('.el-overlay')].every(n=>!n.getClientRects().length));
 const settings=async()=>{await click('设置','aside button');await ui.waitFor(()=>!!document.querySelector('.storage-settings')?.getClientRects().length&&document.querySelector('.storage-settings').getAttribute('aria-busy')==='false');};
 const selectExport=()=>ui.click('[aria-label="选择默认导出目录"]');
 const saveSettings=async()=>{await click('保存设置','.storage-toolbar button');await ui.waitFor(()=>document.querySelector('.storage-settings .storage-message[role=status]')?.textContent.includes('设置已保存。'));};
 const returnToResult=async()=>{await click('返回','.storage-toolbar .back');await ui.waitFor(()=>!!document.querySelector('.home-task-card button:not(:disabled)'));await ui.click('.home-task-card button');await resultReady();};
 const measure=()=>ui.evaluate(()=>({width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth,workspace:document.querySelector('.stage3-workspace')?.getBoundingClientRect().toJSON(),panels:[...document.querySelectorAll('.stage3-workspace>.stage3-panel')].map(n=>n.getBoundingClientRect().toJSON()),toolbar:document.querySelector('.stage3-toolbar')?.getBoundingClientRect().toJSON(),footer:document.querySelector('.stage3-footer')?.getBoundingClientRect().toJSON()}));
 try{
  await ui.waitFor(()=>!!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));await ui.resize(1536,900);
  await ui.click('.task-home-actions .home-primary-button');await ui.waitFor(()=>!!document.querySelector('.source-upload:not(:disabled)'));
  await ui.setInput('#creation-script','阶段三真实桌面验证，原片与成片独立选帧，保存平台封面。');
  await ui.queueOpenDialog(ui.fixtures.source);await ui.click('.source-upload');await ui.waitFor(()=>!!document.querySelector('.source-file'));
  await ui.setInput('#creation-cover','阶段三封面验证');await ui.click('.generate-button');await ui.waitFor(()=>!!document.querySelector('.stage3-publish'));
  assert.equal(await ui.evaluate(()=>document.querySelector('[aria-label="发布设置"]').innerText.includes('成片选帧')),false);
  await ui.waitFor(()=>document.querySelector('.stage3-preview video')?.readyState>=1&&!document.querySelector('#stage3-original-time').disabled);await ui.setInput('#stage3-original-time','0.7');await shot('stage3-live-publish.png');
  const picture=path.join(ui.root,'fixtures','封面底图.png');await fs.copyFile(path.resolve(__dirname,'../../../design/assets/editor-reference-v2.png'),picture);
  await ui.queueOpenDialog();await click('上传自定义图');assert.ok(await ui.evaluate(()=>document.querySelector('.stage3-segments button.selected')?.innerText.includes('原片')));
  await ui.queueOpenDialog(picture);await click('上传自定义图');await ui.waitFor(()=>document.querySelector('.stage3-upload-peek img')?.naturalWidth>0);await shot('stage3-live-publish-image.png');
  await click('原片截帧');await click('开始生成','.stage3-footer button');await resultReady();
  const {items:tasks}=await ui.evaluate(()=>window.studio.listTasks());assert.equal(tasks.length,1);const id=tasks[0].id;
  const audit=await ui.audit();const folder=path.join(audit.paths.documents,'短视频工作台','任务',id);
  const coverFile=platform=>path.join(folder,'平台素材',platform,'封面.jpg');const metaFile=platform=>path.join(folder,'平台素材',platform,'编辑数据.json');
  const readMeta=async platform=>JSON.parse(await fs.readFile(metaFile(platform),'utf8'));
  assert.equal((await readMeta('小红书')).cover_source.kind,'original');assert.equal((await readMeta('小红书')).cover_source.original_seconds,.7);
  for(const platform of ['小红书','抖音','视频号'])assert.ok((await fs.stat(coverFile(platform))).size>1000);
  await shot('stage3-live-result.png');assert.equal(await ui.evaluate(()=>!!document.querySelector('.result-export-panel')),false);
  pass('从真实首页新建→发布设置→真实MP4与三平台封面；原片0.7秒来源落盘；取消上传保持原选择；选图实际加载；成品无目录条');

  const temporary=path.join(ui.root,'temporary-export'),defaultDir=path.join(ui.root,'default-export');await fs.mkdir(temporary);await fs.mkdir(defaultDir);
  await ui.queueOpenDialog();await click('导出视频与全部封面');await ui.waitFor(()=>!document.querySelector('.stage3-toolbar button:disabled'));assert.equal((await ui.evaluate(()=>window.studio.getExportDirectory())).directory,'');assert.deepEqual(await fs.readdir(temporary),[]);
  await ui.queueOpenDialog(temporary);await click('导出视频与全部封面');await ui.waitFor(()=>document.querySelector('.stage3-feedback')?.textContent.includes('已导出：'));
  assert.equal((await ui.evaluate(()=>window.studio.getExportDirectory())).directory,'');const exported=path.join(temporary,(await fs.readdir(temporary))[0]);
  assert.equal(await hash(path.join(exported,'成片.mp4')),await hash(path.join(folder,'成片','final.mp4')));
  for(const platform of ['小红书','抖音','视频号'])assert.equal(await hash(path.join(exported,platform+'-封面.jpg')),await hash(coverFile(platform)));
  assert.equal(await fs.readFile(path.join(exported,'口播稿.txt'),'utf8'),await fs.readFile(path.join(folder,'口播稿.txt'),'utf8'));
  await settings();await shot('stage3-live-settings.png');await ui.queueOpenDialog(defaultDir);await selectExport();assert.equal((await ui.evaluate(()=>window.studio.getExportDirectory())).directory,'');await click('取消','.storage-toolbar button');assert.equal((await ui.evaluate(()=>window.studio.getExportDirectory())).directory,'');assert.ok(await ui.evaluate(()=>document.querySelector('.storage-settings').innerText.includes('每次导出时选择')));await returnToResult();
  await settings();await ui.queueOpenDialog(defaultDir);await selectExport();await saveSettings();assert.equal((await ui.evaluate(()=>window.studio.getExportDirectory())).directory,defaultDir);await returnToResult();
  pass('真实导出视频/3 JPG/口播稿与源字节相同；取消无写入；临时目录不改默认；设置选择后取消不保存，保存才生效');
  await fs.rmdir(defaultDir);await settings();await ui.waitFor(()=>document.querySelector('.storage-settings [role=alert]')?.textContent.includes('目录'));await shot('stage3-live-settings-invalid.png');await ui.click('[aria-label="清除默认导出目录"]');await saveSettings();assert.equal((await ui.evaluate(()=>window.studio.getExportDirectory())).directory,'');await fs.mkdir(defaultDir);await returnToResult();
  pass('真实默认目录失效时仍可打开设置，清除并保存完成恢复');

  const otherBefore=await Promise.all(['抖音','视频号'].flatMap(p=>[hash(coverFile(p)),hash(metaFile(p))]));
  await click('编辑封面');await ui.waitFor(()=>!!document.querySelector('.stage3-cover-edit'));assert.ok(await ui.evaluate(()=>document.querySelector('.stage3-cover-editor').innerText.includes('原片截帧')));
  await ui.setInput('#stage3-edit-title','单平台未保存调整');await click('取消','.stage3-toolbar button');await click('继续编辑','.el-message-box button');await dialogsClosed();assert.equal(await ui.evaluate(()=>document.querySelector('#stage3-edit-title').value),'单平台未保存调整');
  await click('取消','.stage3-toolbar button');await click('放弃修改','.el-message-box button');await dialogsClosed();await resultReady();assert.equal((await readMeta('小红书')).cover_text,'阶段三封面验证');
  const record=JSON.parse(await fs.readFile(path.join(folder,'meta.json'),'utf8'));await fs.unlink(ui.fixtures.source);await fs.unlink(path.join(folder,record.source.relative));await click('返回任务');await ui.waitFor(()=>!!document.querySelector('.home-task-card button:not(:disabled)'));await ui.click('.home-task-card button');await resultReady();
  await click('编辑封面');await ui.waitFor(()=>!!document.querySelector('.stage3-cover-edit'));assert.ok(await ui.evaluate(()=>document.querySelector('.stage3-cover-editor').innerText.includes('原片不可用')));
  await ui.waitFor(()=>document.querySelector('.stage3-preview video')?.readyState>=1);await ui.evaluate(()=>{document.querySelector('.stage3-preview video').currentTime=.35;return true;});await ui.waitFor(()=>document.querySelector('.stage3-source-picker output')?.textContent.includes('0.35'));
  await click('使用当前画面');await ui.setInput('#stage3-edit-title','成片独立坐标');await shot('stage3-live-cover-editor.png');await saveCover();
  const updated=await readMeta('小红书');assert.equal(updated.cover_source.kind,'final');assert.ok(Math.abs(updated.cover_source.final_seconds-.35)<.03);assert.equal(updated.frame_seconds,.7);
  assert.deepEqual(await Promise.all(['抖音','视频号'].flatMap(p=>[hash(coverFile(p)),hash(metaFile(p))])),otherBefore);
  await click('抖音','.stage3-tabs button');await ui.waitFor(()=>document.querySelector('.stage3-tabs button.selected')?.innerText==='抖音'&&!document.querySelector('.stage3-tabs button:disabled'),{message:'抖音平台及素材完成切换'});assert.ok(await ui.evaluate(()=>document.querySelector('.stage3-cover-meta').innerText.includes('原片截帧')));await click('小红书','.stage3-tabs button');await ui.waitFor(()=>document.querySelector('.stage3-tabs button.selected')?.innerText==='小红书'&&!document.querySelector('.stage3-tabs button:disabled'),{message:'返回小红书平台就绪'});
  pass('未保存取消/继续编辑与放弃实际生效；移除测试原片后重开仍可从成片0.35秒保存；原片秒数仍0.7；其他平台JPG/JSON字节不变');

  await click('编辑封面');await ui.queueOpenDialog(picture);await click('上传图片','.stage3-cover-editor button');await saveCover();const imageMeta=await readMeta('小红书');assert.equal(imageMeta.cover_source.kind,'image');assert.ok(imageMeta.cover_source.image_ref);
  await fs.unlink(picture);await click('返回任务');await ui.waitFor(()=>!!document.querySelector('.home-task-card button:not(:disabled)'));await ui.click('.home-task-card button');await resultReady();await click('编辑封面');await ui.waitFor(()=>document.querySelector('.stage3-cover-background')?.naturalWidth>0);await ui.setInput('#stage3-edit-title','图片副本重开保存');await saveCover();
  await shot('stage3-live-result-image.png');
  pass('自定义底图真实保存并复制到本任务；外部图片删除后重开显示和再次生成封面成功');

  report.layouts=[];const verify=async label=>{const m=await measure();assert.ok(m.scroll<=m.width+1);assert.equal(m.panels.length,2);assert.ok(Math.abs(m.panels[0].bottom-m.panels[1].bottom)<1);assert.ok(m.panels.every(p=>p.bottom<=m.height+1));report.layouts.push({label,...m});};
  await verify('result-standard');await ui.resize(818,594);await verify('result-minimum');await shot('stage3-live-minimum.png');await ui.resize(1536,900);
  for(const factor of [1.25,1.5]){await ui.zoom(factor);await ui.waitFor('innerWidth==='+Math.round(1536/factor)+'&&innerHeight==='+Math.round(900/factor),{message:'缩放已应用到renderer'});await verify('result-'+factor);await shot('stage3-live-zoom-'+(factor===1.25?'125':'150')+'.png');}await ui.zoom(1);
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);report.checks.push('生产页面标准/最小/125%/150%无横溢且等高；隔离审计无错误、网络或越界写入');
 }catch(error){report.error=error.stack;report.failureDom=await ui.evaluate(()=>document.body.innerText.slice(0,5000)).catch(()=>null);report.failureAudit=await ui.audit().catch(()=>null);await shot('stage3-live-failure.png').catch(()=>{});throw error;}
 finally{report.exit=await ui.close();report.logs=ui.logs();await fs.writeFile(path.join(ui.root,'cover-export-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:ui.root,checks:report.checks,error:report.error,exit:report.exit}));}
 assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1;});
module.exports={main};
