'use strict';
// Isolated hidden Electron design checks. Never attach to an existing desktop window.
// ClipboardEvent uses an in-memory DataTransfer; the user's OS clipboard is untouched.
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {startElectronUiHarness}=require('../src/app/tests/helpers/electron-ui-harness.cjs');
async function main(){
  const ui=await startElectronUiHarness({width:1552,height:939});
  const report={version:'stage5-draft2',kind:'设计预览：真实本地视频播放；配音/缓存/时长为模拟，不验证真实TTS或成片',root:ui.root,checks:[],screenshots:[],layouts:[]};
  const state=()=>ui.evaluate(()=>window.__studioStage5Preview.getState());
  const scene=async value=>{await ui.evaluate(v=>window.__studioStage5Preview.setScene(v),value);await frames();};
  const click=(action,id)=>ui.click('[data-action="'+action+'"]'+(id?'[data-id="'+id+'"]':''));
  const frames=()=>ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const key=(selector,value,extra={})=>ui.evaluate((s,k,e)=>{const target=s==='.option:focus'?document.activeElement:document.querySelector(s);if(!target)throw Error('Missing key target: '+s);return target.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true,...e}));},selector,value,extra);
  const shot=async name=>{await ui.waitFor(()=>!document.querySelector('.toast'));report.screenshots.push(await ui.screenshot(name));};
  const pass=name=>{report.checks.push(name);console.log('PASS '+name);};
  async function layout(label,count){
    const m=await ui.evaluate(()=>{const rect=n=>n.getBoundingClientRect().toJSON(),vp=document.querySelector('.stage-viewport');return {width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,workspace:rect(document.querySelector('.workspace')),phone:rect(document.querySelector('.phone')),audio:rect(document.querySelector('.audio-panel')),visual:rect(document.querySelector('.visual-panel')),timeline:rect(document.querySelector('.timeline')),viewport:{rect:rect(vp),height:vp.clientHeight,scrollHeight:vp.scrollHeight,width:vp.clientWidth,scrollWidth:vp.scrollWidth,overflowY:getComputedStyle(vp).overflowY,scrollbar:getComputedStyle(vp).scrollbarWidth},cells:[...document.querySelectorAll('.track-cell')].map(n=>({rect:rect(n),height:n.clientHeight,scrollHeight:n.scrollHeight})),columns:[...document.querySelectorAll('.stage-column')].map(rect),buttons:[...document.querySelectorAll('.toolbar button,.timeline-toolbar button')].filter(n=>n.getBoundingClientRect().width).map(rect),controls:document.querySelectorAll('.window-controls span').length,selects:document.querySelectorAll('select').length,dialogs:document.querySelectorAll('[role="dialog"]').length};});
    assert.ok(m.scrollWidth<=m.width&&m.scrollHeight<=m.height,label+' 外壳溢出');
    for(const p of [m.phone,m.audio,m.visual]){assert.ok(Math.abs(p.top-m.workspace.top)<1,label+' 顶对齐');assert.ok(Math.abs(p.bottom-m.workspace.bottom)<1,label+' 底对齐');}
    assert.ok(m.height-m.timeline.bottom<=25&&m.timeline.bottom<=m.height,label+' 时间轴沉底');
    assert.ok(m.viewport.scrollHeight<=m.viewport.height+1,label+' 轨道纵向不应溢出');assert.equal(m.viewport.overflowY,'hidden');assert.equal(m.viewport.scrollbar,'none');
    if(count<=6)assert.ok(m.viewport.scrollWidth<=m.viewport.width+1,label+' 六段以内不应横向溢出');
    for(const cell of m.cells)assert.ok(cell.rect.top>=m.viewport.rect.top&&cell.rect.bottom<=m.viewport.rect.bottom+1,label+' 三轨容器高度匹配');
    for(const b of m.buttons)assert.ok(b.left>=0&&b.right<=m.width&&b.top>=32&&b.bottom<=m.height,label+' 控件可达');
    assert.equal(m.selects,0);assert.equal(m.dialogs,0);assert.equal(m.controls,3);report.layouts.push({label,...m});
  }
  try{
    await ui.waitFor(()=>!!document.querySelector('.task-home-actions .home-primary-button:not(:disabled)'));
    await ui.evaluate(url=>{location.href=url;return true;},pathToFileURL(path.join(__dirname,'ui-stage5-preview.html')).href).catch(()=>{});
    await ui.waitFor(()=>!!window.__studioStage5Preview);await ui.resize(1536,900);await ui.waitFor(()=>innerWidth===1536&&innerHeight===900);
    const baseline=await ui.audit();await ui.waitFor(()=>document.querySelector('#preview-video').readyState>=2);await shot('stage5-draft2-overview.png');await layout('three-standard',3);
    let initial=await state();assert.ok(Math.abs(initial.total-16.4)<1e-9);
    await ui.click('[data-edit="label"][data-id="s2"]');await ui.setInput('.inline-editor','重点操作');await key('.inline-editor','Enter');
    let current=await state();assert.equal(current.stages[1].label,'重点操作');assert.equal(current.stages[1].seconds,6.4);assert.deepEqual(current.calls,{});assert.equal(current.edit,null);
    await click('undo');assert.equal((await state()).stages[1].label,'操作阶段');await click('redo');
    await ui.click('[data-edit="text"][data-id="s2"]');await ui.setInput('.inline-editor','调整窗口大小。然后开始录屏。');await shot('stage5-draft2-inline.png');
    await key('.inline-editor','Enter',{isComposing:true,keyCode:229});assert.ok((await state()).edit,'输入法确认不应保存');
    // Browser focus loss commits synchronously; the following video selection must still run.
    await ui.evaluate(()=>{const other=document.querySelector('.video-cell[data-id="s3"]');other.focus();other.click();});
    current=await state();assert.equal(current.edit,null);assert.equal(current.selected,'s3');assert.equal(current.stages[1].status,'stale');assert.equal(current.stages[1].text,'调整窗口大小。然后开始录屏。');assert.equal(current.starts[2],null);assert.equal(current.stages[0].seconds,5.2);assert.equal(current.stages[2].seconds,4.8);
    await ui.click('[data-edit="label"][data-id="s3"]');await ui.setInput('.inline-editor','不保存');await key('.inline-editor','Escape');assert.equal((await state()).stages[2].label,'导出阶段');
    await click('prepare','s2');await ui.waitFor(()=>window.__studioStage5Preview.getState().stages[1].status==='ready');assert.deepEqual((await state()).calls,{s2:1});
    pass('标签/口播行内编辑，Enter/失焦保存、IME不误提交、Esc取消；失焦不吞后续选择，单段失效与缓存模拟保留');

    await scene('overview');await click('video','s3');await ui.waitFor(()=>document.querySelector('#preview-video').dataset.stage==='s3'&&document.querySelector('#preview-video').currentTime>=10.4);
    assert.ok(await ui.evaluate(()=>!document.querySelector('#preview-video').paused));await click('play');
    const interval=await ui.evaluate(()=>{const p=document.querySelector('#preview-video');p.currentTime=17.59;p.dispatchEvent(new Event('timeupdate'));return {stage:p.dataset.stage,src:p.currentSrc};});assert.ok(interval.src.endsWith('stage5-demo-a.mp4'));
    await click('video-menu','s3');await shot('stage5-draft2-video-menu.png');await click('sample','s3');await ui.waitFor(()=>document.querySelector('#preview-video').readyState>=2&&document.querySelector('#preview-video').currentSrc.endsWith('stage5-demo-b.mp4'));
    assert.equal((await state()).stages[2].asset,'demo-b');assert.equal((await state()).stages[2].seconds,4.8);
    // Copy source range only; labels, narration and timing cache on the target stay untouched.
    await click('copy');await click('add');let id=(await state()).selected;await click('paste');current=await state();assert.equal(current.stages[3].asset,'demo-b');assert.equal(current.stages[3].label,'');assert.equal(current.stages[3].text,'');
    await click('select','s1');await ui.evaluate(()=>{document.querySelector('.video-cell[data-id="s1"]').focus();const data=new DataTransfer();document.dispatchEvent(new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}));window.fixtureClipboard=data;});
    await click('select','s2');await ui.evaluate(()=>{document.querySelector('.video-cell[data-id="s2"]').focus();document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:window.fixtureClipboard,bubbles:true,cancelable:true}));});
    current=await state();assert.equal(current.stages[1].start,0);assert.equal(current.stages[1].end,6);assert.equal(current.stages[1].text,initial.stages[1].text);assert.equal(current.stages[1].seconds,6.4);assert.deepEqual(current.calls,{});
    const before=current.stages[1];await ui.evaluate(()=>{const d=new DataTransfer();d.setData('application/x-studio-video',JSON.stringify({asset:'demo-a',start:0,end:6,id:'bad',label:'不应覆盖',text:'不应覆盖',seconds:999}));document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));});assert.deepEqual((await state()).stages[1],before);
    await ui.click('[data-edit="text"][data-id="s2"]');await ui.evaluate(()=>{const e=new ClipboardEvent('paste',{clipboardData:window.fixtureClipboard,bubbles:true,cancelable:true});document.querySelector('.inline-editor').dispatchEvent(e);window.textPastePrevented=e.defaultPrevented;});assert.equal(await ui.evaluate(()=>window.textPastePrevented),false);await key('.inline-editor','Escape');
    await ui.evaluate(()=>{document.querySelector('.video-cell[data-id="s2"]').focus();const d=new DataTransfer();d.setData('text/plain','普通文本，不是视频');document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));});assert.deepEqual((await state()).stages[1],before);
    pass('已有视频点选即播放对应区间；轻量菜单替换/切换；显式复制到空槽及覆盖槽，剪贴板复制/粘贴事件不改标签口播、不劫持文本粘贴');

    await scene('empty');
    const fileBytes=Array.from(await fs.readFile(path.join(__dirname,'assets/stage5-demo-b.mp4')));
    await ui.evaluate((bytes)=>{const d=new DataTransfer();d.items.add(new File([new Uint8Array(bytes)],'本地替换示例.mp4',{type:'video/mp4'}));const input=document.querySelector('#video-file');input.dataset.id='s2';input.files=d.files;input.dispatchEvent(new Event('change',{bubbles:true}));},fileBytes);
    await ui.waitFor(()=>window.__studioStage5Preview.getState().stages[1].asset?.startsWith('local-'));await ui.waitFor(()=>document.querySelector('#preview-video').readyState>=2);assert.equal((await state()).stages[1].text,'');assert.ok(await ui.evaluate(()=>document.querySelector('#preview-video').currentSrc.startsWith('blob:')));
    await scene('overview');await ui.evaluate(bytes=>{document.querySelector('.video-cell[data-id="s2"]').focus();const d=new DataTransfer();d.items.add(new File([new Uint8Array(bytes)],'粘贴视频.mp4',{type:'video/mp4'}));document.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));},fileBytes);await ui.waitFor(()=>window.__studioStage5Preview.getState().stages[1].asset?.startsWith('local-'));assert.equal((await state()).stages[1].seconds,6.4);
    pass('本地文件输入与视频文件粘贴读取真实元数据、播放blob视频，替换不刷新示例配音');

    await scene('overview');await ui.click('[data-combo="tagPosition"]');await shot('stage5-draft2-dropdown.png');await key('.option:focus','ArrowDown');assert.equal(await ui.evaluate(()=>document.activeElement.dataset.option),'1');await key('.option:focus','ArrowUp');assert.equal(await ui.evaluate(()=>document.activeElement.dataset.option),'0');await key('.option:focus','End');await key('.option:focus','Home');assert.equal(await ui.evaluate(()=>document.activeElement.dataset.option),'0');await key('.option:focus','End');await key('.option:focus','Enter');assert.equal((await state()).tagPosition,'right');assert.equal(await ui.evaluate(()=>document.activeElement.dataset.combo),'tagPosition');
    for(const name of ['voice','rate','scene']){await ui.click('[data-combo="'+name+'"]');assert.ok(await ui.evaluate(()=>!!document.querySelector('[role="listbox"]')));await key('.option:focus','Escape');assert.equal(await ui.evaluate(()=>document.activeElement.dataset.combo),name);}
    await ui.click('[data-combo="rate"]');await key('.option:focus','End');await key('.option:focus','Enter');assert.equal((await state()).rate,1.15);assert.ok((await state()).stages.every(s=>s.status==='stale'));
    pass('所有下拉均为V12自定义listbox，选中/悬停/键盘上下与首末/Esc/焦点回归可用，零原生select和编辑模态');

    await scene('failure');await shot('stage5-draft2-failure.png');await click('prepare','s2');await ui.waitFor(()=>window.__studioStage5Preview.getState().stages[1].status==='loading');await shot('stage5-draft2-loading.png');await ui.waitFor(()=>window.__studioStage5Preview.getState().stages[1].status==='ready');assert.deepEqual((await state()).calls,{s2:1});
    await scene('speed');assert.ok((await state()).speeds[1]>2.5);await shot('stage5-draft2-speed.png');await click('edit-text','s2');assert.ok(await ui.evaluate(()=>document.activeElement.matches('.inline-editor')));await key('.inline-editor','Escape');
    await scene('empty');await shot('stage5-draft2-empty.png');assert.ok(await ui.evaluate(()=>document.querySelector('[data-action="next"]').disabled));
    pass('保留单段加载/失败重试/异常倍率提示/缺项禁用，修改口播直接聚焦轨道，没有区间表单');

    for(const [label,width,height,zoom] of [['standard',1536,900,1],['minimum',818,594,1],['125',1536,900,1.25],['150',1536,900,1.5]]){
      await ui.zoom(1);await ui.resize(width,height);if(label==='minimum')await ui.waitFor(()=>innerWidth<900);else await ui.waitFor(()=>innerWidth===1536&&innerHeight===900);if(zoom!==1){await ui.zoom(zoom);await ui.waitFor('innerWidth==='+Math.round(width/zoom)+'&&innerHeight==='+Math.round(height/zoom));}await frames();
      for(const value of ['overview','six']){await scene(value);await layout(value+'-'+label,value==='six'?6:3);await shot('stage5-draft2-'+value+'-'+label+'.png');}
    }
    await ui.zoom(1);await ui.resize(1536,900);await ui.waitFor(()=>innerWidth===1536&&innerHeight===900);await scene('many');await layout('ten-standard',10);
    assert.ok(await ui.evaluate(()=>document.querySelector('.stage-viewport').scrollWidth>document.querySelector('.stage-viewport').clientWidth));
    await ui.evaluate(()=>document.querySelector('.stage-viewport').dispatchEvent(new WheelEvent('wheel',{deltaY:350,bubbles:true,cancelable:true})));assert.ok(await ui.evaluate(()=>document.querySelector('.stage-viewport').scrollLeft>0));await shot('stage5-draft2-many.png');
    await click('scroll-left');await ui.waitFor(()=>document.querySelector('.stage-viewport').scrollLeft===0);await click('scroll-right');await ui.waitFor(()=>document.querySelector('.stage-viewport').scrollLeft>0);
    pass('3/6段在标准/最小/125%/150%均适配无横纵原生滚动条，三列等高、三轨完整、时间轴沉底；10段滚轮横滑与左右切换');
    report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);assert.equal(report.audit.backendCalls.length,baseline.backendCalls.length);
    pass('隔离运行：无可见窗口接管、无新增业务/网络调用、无用户数据写入');
  }catch(error){report.error=error.stack;try{report.failureDom=await ui.evaluate(()=>document.body.innerText);report.screenshots.push(await ui.screenshot('stage5-draft2-test-failure.png'));report.failureAudit=await ui.audit();}catch{}throw error;}
  finally{report.exit=await ui.close();await fs.writeFile(path.join(ui.root,'stage5-preview-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:ui.root,checks:report.checks.length,error:report.error,exit:report.exit}));}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});module.exports={main};
