'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { startElectronUiHarness } = require('./helpers/electron-ui-harness.cjs');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const { clickButton } = require('./ui-templates.cjs');

async function main() {
  const ui = await startElectronUiHarness({ width:1536, height:932, trashMode:'relocate' });
  const report = { root:ui.root, checks:[], screenshots:[], data:'隔离样例任务；真实生产IPC和页面，回收站在测试根内用移动模拟' };
  const homeReady = () => ui.waitFor(() => !!document.querySelector('.task-home') && document.querySelector('.task-home').getAttribute('aria-busy') === 'false' && !document.querySelector('.task-home-actions .home-primary-button')?.disabled);
  const expectCount = count => ui.waitFor(`document.querySelector('.task-home-count')?.textContent.trim() === '${count}' && document.querySelector('.task-home')?.getAttribute('aria-busy') === 'false'`);
  const refresh = async () => { await ui.click('[aria-label="刷新任务"]'); await homeReady(); };
  const dialogClosed = () => ui.waitFor(()=>[...document.querySelectorAll('.el-overlay')].every(n=>!n.getClientRects().length));
  const confirmDelete = async () => { await clickButton(ui,'移入回收站',{selector:'.el-message-box button'}); await dialogClosed(); };
  const shot = async name => { const s = await ui.screenshot(name); report.screenshots.push(s); return s; };
  const hash = async file => createHash('sha256').update(await fs.readFile(file)).digest('hex');
  try {
    await homeReady(); await ui.resize(1536,900);
    assert.equal((await ui.evaluate(() => window.studio.getDraftState())).draftEpoch,0,'启动首页不得新建/清空草稿');
    assert.deepEqual(await ui.evaluate(() => [...document.querySelectorAll('aside button span')].map(n=>n.textContent)),['首页','素材库','设置']);
    assert.equal(await ui.evaluate(() => document.querySelector('aside button:last-child').disabled),false,'阶段4完整设置入口应可用');
    await shot('home-empty.png');
    await ui.click('.task-home-actions .home-primary-button');
    await ui.waitFor(() => !!document.querySelector('#template-picker') && !!document.querySelector('.app.creation-mode'));
    assert.equal((await ui.evaluate(() => window.studio.getDraftState())).draftEpoch,1);
    await ui.setInput('textarea','首页返回后保留的草稿');
    await ui.clickByText('首页',{selector:'aside button'}); await homeReady();
    assert.equal((await ui.evaluate(() => window.studio.getDraftState())).draftEpoch,1);
    await ui.click('.task-home-actions .home-primary-button');
    await clickButton(ui,'继续编辑',{selector:'.el-message-box button'}); await dialogClosed();
    await ui.waitFor(()=>!!document.querySelector('.app.creation-mode'));
    assert.equal(await ui.evaluate(()=>document.querySelector('textarea').value),'首页返回后保留的草稿');
    assert.equal((await ui.evaluate(()=>window.studio.getDraftState())).draftEpoch,1);
    await ui.clickByText('首页',{selector:'aside button'}); await homeReady();
    await ui.reload(); await homeReady();
    assert.equal((await ui.evaluate(() => window.studio.getDraftState())).draftEpoch,1,'重载首页不得套默认模板');
    report.checks.push('默认首页、三项侧栏、空态、新建进入现有制作、仅显式新建改变draftEpoch');

    const appRoot = path.resolve(__dirname,'..'), assets = path.resolve(appRoot,'../../design/assets');
    const runtime = createRuntimeLocator({appRoot});
    const clips = [0,1,2].map(i=>path.join(ui.root,'fixtures',`home-${i}.mp4`));
    for (let i=0;i<clips.length;i++) {
      const input = i===2 ? 'editor-reference-v2.png' : 'task-list-reference.png';
      const crop = i===0 ? 'crop=290:166:650:150' : i===1 ? 'crop=290:166:1074:150' : 'crop=222:129:278:221';
      execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-loop','1','-i',path.join(assets,input),'-vf',`${crop},scale=640:360`,'-t','1','-r','12','-c:v','libx264','-pix_fmt','yuv420p',clips[i]],{windowsHide:true});
    }
    const sourceHashes = await Promise.all(clips.map(hash));
    const tasksRoot = path.join(ui.root,'documents','短视频工作台','任务');
    await fs.mkdir(tasksRoot,{recursive:true});
    const names=['录屏工具使用指南','操作流程演示','产品功能介绍','快捷键使用技巧','新功能上线介绍','产品操作教程','常见问题解答','活动预告短片','模板配置说明','封面选帧示例','配音试听示例','字幕位置说明','素材整理方法','导出操作流程','测试缺失原片','进行中的样例任务','第十七个样例任务'];
    const records=[];
    for(let i=0;i<17;i++) {
      const created=new Date(Date.now()-i*3600000).toISOString(),id=created.replace(/[:.]/g,'-')+'-'+i.toString(16).padStart(8,'0');
      const status = [1,2,14].includes(i) ? 'failed' : i===7 ? 'cancelled' : i===15 ? 'running' : 'completed';
      const folder=path.join(tasksRoot,id); await fs.mkdir(path.join(folder,'成片'),{recursive:true});
      const data={id,created,name:names[i],status,inputVideo:i===14?path.join(ui.root,'fixtures','missing.mp4'):clips[i%3],inputMusic:null,settings:{voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'},subtitle:false,subtitleMask:false,videoAspect:'16:9',platforms:[],coverTitle:'',music:false,volume:.1,musicSpeed:1},report:{source_seconds:1,voice_seconds:1,output_seconds:1,speed:1,width:640,height:360,aspect:'16:9'}};
      await fs.writeFile(path.join(folder,'task.json'),JSON.stringify(data));
      await fs.writeFile(path.join(folder,'口播稿.txt'),`这是${names[i]}的隔离口播稿。`);
      if(status==='completed')await fs.copyFile(clips[i%3],path.join(folder,'成片','final.mp4'));
      records.push(data);
    }
    await refresh(); await expectCount(17);
    await ui.waitFor(()=>[...document.querySelectorAll('.home-task-cover img')].length===8&&[...document.querySelectorAll('.home-task-cover img')].every(n=>n.complete&&n.naturalWidth>0),{timeoutMs:30000,message:'首屏8张真实缩略图'});
    assert.equal(await ui.evaluate(()=>document.querySelectorAll('.home-task-card').length),8);
    assert.ok(!await ui.evaluate(()=>document.querySelector('.task-home').innerText.includes('已完成')));
    report.layout = await ui.evaluate(()=>{
      const rect = n=>n.getBoundingClientRect().toJSON();
      return {viewport:{width:innerWidth,height:innerHeight},bodyScrollWidth:document.documentElement.scrollWidth,grid:rect(document.querySelector('.home-task-grid')),pager:rect(document.querySelector('.home-pagination')),cards:[...document.querySelectorAll('.home-task-card')].map(rect),covers:[...document.querySelectorAll('.home-task-cover')].map(rect),primary:{background:getComputedStyle(document.querySelector('.home-primary-button')).backgroundColor,color:getComputedStyle(document.querySelector('.home-primary-button')).color},backdrop:getComputedStyle(document.querySelector('.home-task-card')).backdropFilter};
    });
    assert.ok(report.layout.bodyScrollWidth<=report.layout.viewport.width);
    assert.ok(Math.abs(report.layout.pager.bottom-(report.layout.viewport.height-24))<=1);
    assert.ok(Math.abs(report.layout.cards[0].height-report.layout.cards[7].height)<=1);
    assert.equal(report.layout.primary.color,'rgb(32, 33, 36)');
    assert.equal(report.layout.backdrop,'blur(24px)');
    await shot('home-tasks-page1.png');
    await ui.click('[aria-label="第 2 页"]');
    await ui.waitFor(()=>document.querySelectorAll('.home-task-card').length===8&&document.querySelector('.home-task-card h2')?.textContent==='模板配置说明');
    await ui.waitFor(()=>document.querySelectorAll('.home-task-cover img').length>=6,{timeoutMs:30000});
    await shot('home-tasks-page2.png');
    await ui.click('[aria-label="末页"]');await ui.waitFor(()=>document.querySelectorAll('.home-task-card').length===1);
    assert.equal(await ui.evaluate(()=>document.querySelector('[aria-current="page"][aria-label="第 3 页"]')!==null),true);
    report.checks.push('17项每页8项，页码/末页/正常状态隐藏/缺图占位；满高与分页底距24px，卡片等高，黄底黑字与24px磨砂');

    const last = records.at(-1); await ui.click(`[aria-label="删除任务：${last.name}"]`);
    await ui.waitFor(()=>!!document.querySelector('.stage1-dialog'));
    await clickButton(ui,'取消',{selector:'.el-message-box button'});
    await dialogClosed();
    assert.equal((await ui.evaluate(()=>window.studio.listTasks())).items.length,17);
    await ui.click(`[aria-label="删除任务：${last.name}"]`);await confirmDelete();
    await expectCount(16);assert.equal(await ui.evaluate(()=>!!document.querySelector('[aria-current="page"][aria-label="第 2 页"]')),true);
    assert.equal(await fs.stat(path.join(tasksRoot,last.id)).then(()=>true,()=>false),false);
    await refresh();await expectCount(16);
    const retired=path.join(ui.root,'retired-fixtures');await fs.mkdir(retired);
    // Every moved path is a fixture beneath the isolated test root.
    for(const row of records.slice(9,16)) await fs.rename(path.join(tasksRoot,row.id),path.join(retired,row.id));
    await refresh();await expectCount(9);
    assert.equal(await ui.evaluate(()=>document.querySelectorAll('.home-task-card').length),1);
    await ui.click(`[aria-label="删除任务：${records[8].name}"]`);await confirmDelete();await expectCount(8);
    assert.equal(await ui.evaluate(()=>!!document.querySelector('[aria-current="page"][aria-label="第 1 页"]')),true);
    report.checks.push('取消删除不变；删除末页唯一任务自动回退；重新读取确认磁盘已移动；9→8项边界正确');

    await ui.click(`[aria-label="打开任务：${records[0].name}"]`);await ui.waitFor(()=>!!document.querySelector('.stage3-result'));
    assert.ok(await ui.evaluate(()=>document.querySelector('video')?.src.startsWith('studio-media:')));
    await ui.clickByText('首页',{selector:'aside button'});await homeReady();
    await ui.click(`[aria-label="打开任务：${records[1].name}"]`);await ui.waitFor(()=>!!document.querySelector('.app.creation-mode'));
    assert.match(await ui.evaluate(()=>document.querySelector('textarea').value),/操作流程演示/);
    await ui.clickByText('首页',{selector:'aside button'});await homeReady();
    report.checks.push('旧完成任务真实load-task进入原成品页；失败任务恢复既有稿件进入制作；后续页面未重构');

    await ui.resize(818,594);
    await ui.waitFor(()=>innerWidth<1000);
    report.minimum=await ui.evaluate(()=>({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,pager:document.querySelector('.home-pagination').getBoundingClientRect().toJSON(),grid:document.querySelector('.home-task-grid').getBoundingClientRect().toJSON()}));
    assert.ok(report.minimum.scrollWidth<=report.minimum.width);
    assert.ok(report.minimum.pager.bottom<=report.minimum.height);
    await shot('home-minimum.png');
    await ui.resize(1536,900);
    report.zoom=[];
    for(const factor of [1.25,1.5]) {
      await ui.zoom(factor);
      await ui.waitFor(`innerWidth === ${Math.round(1536/factor)}`);
      const layout=await ui.evaluate(()=>({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,scrollWidth:document.documentElement.scrollWidth,pager:document.querySelector('.home-pagination').getBoundingClientRect().toJSON()}));
      assert.ok(layout.scrollWidth<=layout.width);assert.ok(layout.pager.bottom<=layout.height);
      report.zoom.push({factor,...layout});await shot(`home-scale-${factor===1.25?'125':'150'}.png`);
    }
    await ui.zoom(1);await ui.waitFor(()=>innerWidth===1536);
    for(const row of records.slice(0,8)) {
      await ui.click(`[aria-label="删除任务：${row.name}"]`);await confirmDelete();await expectCount(7-records.indexOf(row));
    }
    await refresh();await expectCount(0);assert.equal(await ui.evaluate(()=>document.querySelectorAll('.home-task-card').length),0);
    await shot('home-empty-after-delete.png');
    assert.deepEqual(await Promise.all(clips.map(hash)),sourceHashes);
    await ui.clickByText('素材库',{selector:'aside button'});await ui.waitFor(()=>!!document.querySelector('.library-tabs'));
    await ui.clickByText('首页',{selector:'aside button'});await homeReady();
    report.checks.push('最小视口及Electron实际125%/150%页面缩放可操作（非系统DPI切换）；删除后空态、全部原始测试视频字节不变；素材库原页面入口仍可用');
    report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);
  } catch(error) {
    report.error=error.stack;report.failureBody=await ui.evaluate(()=>document.body.innerText.slice(0,3500)).catch(()=>null);throw error;
  } finally {
    report.exit=await ui.close();report.logs=ui.logs();
    await fs.writeFile(path.join(ui.root,'home-report.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({root:ui.root,report:path.join(ui.root,'home-report.json'),checks:report.checks,error:report.error,screenshots:report.screenshots,exit:report.exit},null,2));
  }
  assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
if(require.main===module)main().catch(error=>{console.error(error.stack||error);process.exitCode=1});
