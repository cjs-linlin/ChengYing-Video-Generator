'use strict';
// Design-only validation. It opens our preview in an owned hidden window and
// never connects it to production data or claims these are implemented screens.
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {startElectronUiHarness}=require('../src/app/tests/helpers/electron-ui-harness.cjs');

async function main(){
 const ui=await startElectronUiHarness({width:1552,height:939});
 const report={version:'stage3-draft1',kind:'交互设计预览；不是生产页面',root:ui.root,checks:[],screenshots:[]};
 const state=()=>ui.evaluate(()=>window.__studioStage3Preview.getState());
 const click=action=>ui.click('[data-action="'+action+'"]');
 const go=view=>ui.evaluate(view=>window.__studioStage3Preview.go(view),view);
 const shot=async name=>{await ui.waitFor(()=>!document.querySelector('.toast'),{timeoutMs:5000});report.screenshots.push(await ui.screenshot(name));};
 const layout=()=>ui.evaluate(()=>{
  const rect=n=>n.getBoundingClientRect().toJSON();
  return {width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,main:rect(document.querySelector('.main')),panels:[...document.querySelectorAll('.workspace>.panel')].map(rect),posters:[...document.querySelectorAll('.poster')].map(node=>({rect:rect(node),ratio:node.dataset.aspect})),buttons:[...document.querySelectorAll('.toolbar button,.footer-actions button')].filter(n=>n.getClientRects().length).map(n=>({text:n.innerText,rect:rect(n)}))};
 });
 try{
  await ui.waitFor(()=>!!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));
  const file=pathToFileURL(path.join(__dirname,'ui-preview.html')).href;
  await ui.evaluate(url=>{location.href=url;return true;},file).catch(()=>{});
  await ui.waitFor(()=>!!window.__studioStage3Preview);
  await ui.resize(1536,900);await ui.waitFor(()=>innerWidth===1536);await ui.evaluate(()=>document.fonts.ready);
  const baseline=await ui.audit();
  await shot('stage3-publish.png');await ui.setInput('#aspect','16:9');await ui.waitFor(()=>document.querySelector('.poster').dataset.aspect==='16:9');await ui.setInput('#publish-style','醒目大字 · 上方标题');assert.equal((await state()).publishStyle,'醒目大字 · 上方标题');assert.equal(await ui.evaluate(()=>document.querySelector('#publish-style').value),'醒目大字 · 上方标题');await ui.setInput('#publish-style','简约标题 · 居中排版');await ui.setInput('#aspect','9:16');
  assert.equal((await state()).publishKind,'original');
  assert.ok(!await ui.evaluate(()=>document.querySelector('[aria-label="发布设置"]').innerText.includes('成片选帧')));
  await ui.setInput('#original-frame','7.5');assert.equal((await state()).originalTime,7.5);
  await ui.click('[data-kind="image"]');await click('modal-cancel');assert.equal((await state()).publishKind,'original');
  await ui.click('[data-kind="image"]');await click('modal-confirm');assert.equal((await state()).publishKind,'image');
  await shot('stage3-publish-upload.png');await ui.click('[data-kind="original"]');
  await click('generate');await ui.waitFor(()=>window.__studioStage3Preview.getState().view==='result');
  await shot('stage3-result.png');
  assert.equal(await ui.evaluate(()=>document.querySelectorAll('.row .path').length),0,'成品页不应有目录输入区');
  const before=(await state()).exports;await click('export-all');await click('modal-cancel');assert.equal((await state()).exports,before);assert.equal((await state()).defaultDirectory,'');
  await click('export-all');await shot('stage3-export-dialog.png');await click('modal-confirm');assert.equal((await state()).exports,before+1);assert.equal((await state()).defaultDirectory,'','临时导出不能设默认目录');
  report.checks.push('生成前仅原片/图片；原片时间与取消上传、选择图片状态可操作；生成进入成品；取消导出不记成功，临时目录不设默认');
  await click('edit-cover');await ui.setInput('#final-frame','4.2');await click('capture-final');assert.equal((await state()).draftCover.kind,'final');assert.equal((await state()).draftCover.seconds,4.2);
  await shot('stage3-cover-editor.png');await click('settings');assert.equal((await state()).modal,'leave-settings');await click('modal-cancel');assert.equal((await state()).view,'cover');await click('cancel-cover');await click('modal-cancel');assert.equal((await state()).view,'cover');
  await click('save-cover');assert.equal((await state()).covers.xiaohongshu.kind,'final');assert.equal((await state()).covers.xiaohongshu.seconds,4.2);assert.equal((await state()).covers.douyin.kind,'original');
  await ui.click('[data-cover-platform="douyin"]');assert.equal((await state()).platform,'douyin');
  report.checks.push('成片时间独立于原片；未保存取消保留编辑；保存只改当前平台，平台切换保留各自来源');
  await click('settings');await shot('stage3-settings.png');assert.equal(await ui.evaluate(()=>{const root=document.querySelector('.settings-sheet'),buttons=[...root.querySelectorAll('button')];buttons[0].focus();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));return document.activeElement===buttons.at(-1);}),true);await click('choose-directory');await click('modal-confirm');assert.equal((await state()).defaultDirectory,'');assert.ok((await state()).draftDirectory);
  await click('cancel-settings');assert.equal((await state()).defaultDirectory,'');
  await click('settings');await click('choose-directory');await click('modal-confirm');await click('save-settings');assert.ok((await state()).defaultDirectory);
  const exported=(await state()).exports;await click('export-all');assert.equal((await state()).exports,exported+1);assert.equal((await state()).modal,null);
  await ui.evaluate(()=>window.__studioStage3Preview.invalidDirectory());await shot('stage3-settings-invalid.png');await click('cancel-settings');await click('export-cover');assert.equal((await state()).modal,'export-directory');
  await click('modal-cancel');report.checks.push('设置中选择后仍须保存；取消不改默认；有默认可导出；失效目录引导重新选，成品顶部无目录栏');
  await ui.evaluate(()=>window.__studioStage3Preview.missingOriginal());
  assert.ok(await ui.evaluate(()=>document.body.innerText.includes('原片不可用，仍可从当前成片选帧')));
  await shot('stage3-cover-missing-original.png');await ui.setInput('#final-frame','6.1');await click('capture-final');await click('save-cover');assert.equal((await state()).covers.douyin.seconds,6.1);
  await ui.evaluate(()=>window.__studioStage3Preview.partialFailure());
  assert.equal(await ui.evaluate(()=>document.querySelector('[data-action="export-cover"]').disabled),true);
  assert.ok(await ui.evaluate(()=>document.querySelector('[data-action="export-all"]').innerText.includes('已生成封面')));
  await shot('stage3-result-partial.png');await click('retry-cover');assert.equal((await state()).covers.douyin.error,undefined);
  await click('settings');await click('choose-directory');await click('modal-confirm');await click('save-settings');
  const beforeFailure=(await state()).exports;await ui.evaluate(()=>window.__studioStage3Preview.failNextExport());await click('export-all');assert.equal((await state()).exports,beforeFailure);assert.ok((await state()).exportError);
  await shot('stage3-export-failure.png');await click('retry-export');await click('modal-confirm');assert.equal((await state()).exports,beforeFailure+1);assert.equal((await state()).exportError,'');
  report.checks.push('缺原片仍可选成片；单平台失败保留成片与其他封面、可重试；导出失败不记成功，重选目录可继续');
  report.layouts=[];
  for(const view of ['publish','result','cover','settings']){
   await go(view);await ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const m=await layout();assert.ok(m.scrollWidth<=m.width);if(m.panels.length===2){assert.ok(Math.abs(m.panels[0].top-m.panels[1].top)<1);assert.ok(Math.abs(m.panels[0].bottom-m.panels[1].bottom)<1);}
   for(const p of m.posters){const [w,h]=p.ratio.split(':').map(Number);assert.ok(Math.abs(p.rect.width/p.rect.height-w/h)<.015);}
   report.layouts.push({view,...m});
  }
  await go('publish');await ui.resize(818,594);await ui.waitFor(()=>innerWidth<1000);report.minimum=await layout();assert.ok(report.minimum.scrollWidth<=report.minimum.width);assert.ok(report.minimum.panels.every(p=>p.bottom<=report.minimum.height));await shot('stage3-minimum.png');
  await ui.resize(1536,900);report.zoom=[];for(const factor of [1.25,1.5]){await ui.zoom(factor);await ui.waitFor(`innerWidth===${Math.round(1536/factor)}`);const m=await layout();assert.ok(m.scrollWidth<=m.width);report.zoom.push({factor,...m});await shot('stage3-zoom-'+(factor===1.25?'125':'150')+'.png');}
  await ui.zoom(1);
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);assert.equal(report.audit.backendCalls.length,baseline.backendCalls.length,'预览交互不能调用业务后台');
  report.checks.push('四视图等高、图片比例正确、最小窗口/125%/150%无横溢；预览交互未调用业务后台，无网络/越界写入/控制台错误');
 }catch(error){report.error=error.stack;report.failureDom=await ui.evaluate(()=>document.body.innerText.slice(0,4500)).catch(()=>null);report.failureAudit=await ui.audit().catch(()=>null);await shot('stage3-preview-failure.png').catch(()=>{});throw error;}
 finally{report.exit=await ui.close();await fs.writeFile(path.join(ui.root,'stage3-preview-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:ui.root,checks:report.checks,error:report.error,exit:report.exit,screenshots:report.screenshots.map(s=>s.file)}));}
 assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
if(require.main===module)main().catch(error=>{console.error(error.stack);process.exitCode=1;});
