'use strict';
// Independent tester: production code is deliberately never modified here.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { startElectronUiHarness, appRoot } = require('./helpers/electron-ui-harness.cjs');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const hash = async file => crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
const json = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const ui = await startElectronUiHarness({width:1536,height:900,trashMode:'relocate',...(process.env.STAGE5_RESUME_ROOT?{root:process.env.STAGE5_RESUME_ROOT}:{})});
  const report = process.env.STAGE5_RESUME_ROOT?await json(path.join(ui.root,'ui-stage5-independent-report.json')):{role:'independent tester, no implementation participation',root:ui.root,pid:ui.pid,checks:[],layouts:[],screenshots:[],limitations:['UI provider explicitly offline fixture; no actual acoustic listening in muted window.']};
  if(process.env.STAGE5_RESUME_ROOT){report.previousRun={pid:report.pid,exit:report.exit,error:report.error};report.pid=ui.pid;delete report.error;delete report.audit;delete report.body;delete report.exit;}
  const pass=(name,detail)=>{report.checks.push({name,detail});console.log('PASS '+name);};
  const shot=async name=>{const item=await ui.screenshot(name);report.screenshots.push(item);return item;};
  const frames=()=>ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const calls=async()=>(await ui.audit()).backendCalls.filter(c=>c.kind==='narration').length;
  const waitCalls=async count=>{const end=Date.now()+30000;while(Date.now()<end){if(await calls()>=count)return;await sleep(100);}throw Error('Narration backend did not start '+count);};
  const ids=()=>ui.evaluate(()=>[...document.querySelectorAll('.stage5-column')].map(n=>n.dataset.stageId));
  const text=(i,field)=>ui.evaluate((i,field)=>document.querySelector(`[aria-label="阶段${i}${field}"]`).textContent.trim(),i,field);
  const states=()=>ui.evaluate(()=>[...document.querySelectorAll('.stage5-narration-meta>span')].map(n=>n.textContent.trim()));
  const ready=n=>ui.waitFor(`Array.from(document.querySelectorAll('.stage5-narration-meta>span')).filter(n=>/\\d+\\.\\d+s/.test(n.textContent)).length===${n}`,{timeoutMs:70000,message:n+' prepared'});
  const edit=async(i,field,value,mode='Enter')=>{
    await ui.click(`[aria-label="阶段${i}${field}"]`);await ui.waitFor(()=>!!document.querySelector('.stage5-inline-input'));
    await ui.setInput('.stage5-inline-input',value);
    if(mode==='blur')await ui.evaluate(()=>{const n=document.querySelector('.stage5-inline-input');n.blur();n.dispatchEvent(new FocusEvent('blur'));});
    else await ui.evaluate(key=>document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})),mode);
    await ui.waitFor(()=>!document.querySelector('.stage5-inline-input'));await frames();
  };
  const select=async i=>{await ui.click('.stage5-stage-select',i-1);await frames();};
  const add=async()=>{await select((await ids()).length);await ui.click('[aria-label="新增阶段"]');await frames();};
  const update=()=>ui.clickByText('更新配音',{selector:'.stage5-voice-actions button',exact:false});
  const control=value=>fs.writeFile(path.join(ui.root,'stage-narration-control.json'),JSON.stringify(value));
  const home=async()=>{await ui.clickByText('首页',{selector:'.stage1-navigation button'});await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)')&&document.querySelector('.task-home')?.getAttribute('aria-busy')!=='true');};
  const option=async(selector,label)=>{await ui.click(selector);await ui.clickByText(label,{selector:'.el-select-dropdown__item',exact:true});await frames();};
  const open=async id=>{await home();await ui.waitFor(`!!document.querySelector('[data-task-id="${id}"] [aria-label^="打开任务"]:not(:disabled)')`);await ui.click(`[data-task-id="${id}"] [aria-label^="打开任务"]`);await ui.waitFor(()=>!!document.querySelector('.stage3-result')||!!document.querySelector('.stage3-read-only')||!!document.querySelector('.el-message-box')?.getClientRects().length,{timeoutMs:60000,message:'task load with real media probes'});if(await ui.evaluate(()=>!!document.querySelector('.el-message-box')?.getClientRects().length))await ui.clickByText('打开任务',{selector:'.el-message-box button'});};
  async function layout(name){
    await frames();const g=await ui.evaluate(()=>{
      const r=s=>document.querySelector(s)?.getBoundingClientRect().toJSON();const vp=document.querySelector('.stage5-stage-viewport');
      return {width:innerWidth,height:innerHeight,voice:r('.stage5-voice-panel'),subtitle:r('.stage5-subtitle-panel'),preview:r('.stage5-preview-area'),canvas:r('.stage5-media-canvas'),controls:r('.stage5-phone-controls'),timeline:r('.stage5-timeline'),editor:r('.stage5-editor'),fits:vp.scrollWidth<=vp.clientWidth+2,
        overflow:document.documentElement.scrollHeight>innerHeight+2||document.documentElement.scrollWidth>innerWidth+2,
        nativeBars:[...document.querySelectorAll('.stage5-editor *')].filter(n=>{const c=getComputedStyle(n);return n.clientWidth&&n.clientHeight&&c.scrollbarWidth!=='none'&&((n.scrollHeight>n.clientHeight+2&&['auto','scroll'].includes(c.overflowY))||(n.scrollWidth>n.clientWidth+2&&['auto','scroll'].includes(c.overflowX)));}).map(n=>n.className),
        next:r('.stage5-next'),subtitleBottom:document.querySelector('.stage5-phone-subtitle')?.style.bottom};
    });report.layouts.push({name,...g});
    assert.equal(g.overflow,false,name+' global overflow');assert.deepEqual(g.nativeBars,[],name+' native bars');
    assert.ok(Math.abs(g.voice.top-g.subtitle.top)<2&&Math.abs(g.voice.bottom-g.subtitle.bottom)<2,name+' card alignment');
    assert.ok(Math.abs(g.preview.top-g.voice.top)<2&&Math.abs(g.preview.bottom-g.voice.bottom)<2,name+' preview alignment');
    assert.ok(g.canvas.bottom<=g.controls.top+1,name+' canvas controls overlap');
    assert.ok(g.next.top>=0&&g.next.right<=g.width+1&&g.timeline.bottom<=g.height+1,name+' actions fit');
    return g;
  }
  try{
    let own,settings,folder;
    if(process.env.STAGE5_RESUME_ROOT){await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));own={id:report.generated.id};settings=await ui.evaluate(()=>window.studio.getWorkspaceSettings());folder=report.generated.folder;await open(own.id);await ui.waitFor(()=>!!document.querySelector('.stage3-result'));}
    else {
    report.dist={html:await fs.readFile(path.join(appRoot,'dist/index.html'),'utf8')};
    const assets=[...report.dist.html.matchAll(/\.\/assets\/([^"']+)/g)].map(m=>m[1]);report.dist.assets=await Promise.all(assets.map(async name=>({name,sha256:await hash(path.join(appRoot,'dist/assets',name))})));
    await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));await ui.click('.home-primary-button');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
    const initialIds=await ids();
    await edit(1,'标签','准备');assert.equal(await text(1,'标签'),'准备');
    await ui.click('[aria-label="撤销"]');assert.equal(await text(1,'标签'),'填写标签');await ui.click('[aria-label="重做"]');assert.equal(await text(1,'标签'),'准备');
    await edit(1,'标签','未保存','Escape');assert.equal(await text(1,'标签'),'准备');
    await edit(1,'口播','第一句介绍工具。第二句检查设置。','blur');
    await ui.click('[aria-label="阶段1标签"]');await ui.setInput('.stage5-inline-input','输入法确认');
    const ime=await ui.evaluate(()=>{const n=document.querySelector('.stage5-inline-input');n.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));n.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,keyCode:229,bubbles:true,cancelable:true}));return !!document.querySelector('.stage5-inline-input');});assert.equal(ime,true);
    await ui.evaluate(()=>document.querySelector('.stage5-inline-input').dispatchEvent(new CompositionEvent('compositionend',{bubbles:true})));await ui.evaluate(()=>document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})));await frames();assert.equal(await text(1,'标签'),'输入法确认');
    await edit(1,'标签','准备');
    const fixtureSources=[];
    for(let i=1;i<=3;i++){
      if(i>1){await add();await edit(i,'标签',['','准备','设置','导出'][i]);await edit(i,'口播',i===2?'中段查看参数。然后保存设置。':'最后确认成片。现在可以发布了。');}
      const file=path.join(ui.root,'fixtures',`独立源${i}.mp4`);await fs.copyFile(ui.fixtures.source,file);fixtureSources.push(file);
      await ui.queueOpenDialog(file);await ui.click(`[aria-label="播放阶段${i}视频"]`);await ui.waitFor(`!document.querySelectorAll('.stage5-column')[${i-1}].querySelector('.stage5-video-cell').classList.contains('is-empty')`);
    }
    await select(1);await ui.click('[aria-label="阶段1口播"]');await ui.setInput('.stage5-inline-input','第一句介绍工具。第二句检查设置。');
    await ui.evaluate(()=>{const n=document.querySelector('.stage5-inline-input');n.blur();n.dispatchEvent(new FocusEvent('blur'));document.querySelector('[aria-label="播放阶段1视频"]').click();});
    await ui.waitFor(()=>{const v=document.querySelector('.stage5-media-canvas video');return v&&!v.paused&&v.currentTime>0;});
    assert.equal((await ids())[0],initialIds[0]);pass('Enter/blur单提交、Esc恢复、IME确认不提交、失焦紧接视频点击继续真实播放');
    await ui.evaluate(()=>{window.__independentNarrationEvents=[];window.__independentNarrationStates=[];window.studio.onNarrationProgress(e=>window.__independentNarrationEvents.push(e));window.__independentStateTimer=setInterval(()=>window.__independentNarrationStates.push([...document.querySelectorAll('.stage5-narration-meta>span')].map(n=>n.textContent.trim())),100);});
    await control({delaySeconds:1,failText:'最后确认'});await update();
    await ui.waitFor(()=>[...document.querySelectorAll('.stage5-narration-meta>span')].some(n=>/准备中|排队中/.test(n.textContent)));
    assert.ok((await states()).includes('排队中'));await shot('independent-queued.png');
    await ui.waitFor(()=>!!document.querySelector('[aria-label="重试阶段3"]'),{timeoutMs:60000});assert.equal(await calls(),3);
    report.narrationProgress=await ui.evaluate(()=>{clearInterval(window.__independentStateTimer);return {events:window.__independentNarrationEvents,states:window.__independentNarrationStates};});
    report.preparingStatusObserved=report.narrationProgress.states.some(row=>row.includes('准备中'));
    if(!report.preparingStatusObserved)report.limitations.push('Preparing IPC absent in hidden harness: retained for root investigation, queued/ready/failed observed.');
    await control({});await ui.click('[aria-label="重试阶段3"]');await ready(3);assert.equal(await calls(),4);
    await edit(2,'口播','只更新中间一段。其他两段使用原配音。');await update();await ready(3);assert.equal(await calls(),5);
    pass('逐段queued/ready/failed状态、C失败后单段重试、只改B仅B新增Provider调用',{calls:await calls(),preparingObserved:report.preparingStatusObserved});
    // ClipboardEvent flow, no OS clipboard permissions or desktop keys.
    await select(1);const clip=await ui.evaluate(()=>{
      const timeline=document.querySelector('.stage5-timeline');timeline.focus();
      const key=new KeyboardEvent('keydown',{key:'c',ctrlKey:true,bubbles:true,cancelable:true});timeline.dispatchEvent(key);
      const data=new DataTransfer(),e=new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true});timeline.dispatchEvent(e);
      window.__independentClip=data;return {keyPrevented:key.defaultPrevented,prevented:e.defaultPrevented,source:data.getData('application/x-studio-stage-source+json')};
    });assert.equal(clip.prevented,true);assert.ok(clip.source);
    await add();await edit(4,'标签','复制目标');await edit(4,'口播','目标文字保持。');
    await ui.evaluate(()=>{const n=document.querySelector('.stage5-timeline');n.focus();n.dispatchEvent(new KeyboardEvent('keydown',{key:'v',ctrlKey:true,bubbles:true,cancelable:true}));n.dispatchEvent(new ClipboardEvent('paste',{clipboardData:window.__independentClip,bubbles:true,cancelable:true}));});await frames();
    assert.equal(await text(4,'标签'),'复制目标');assert.equal(await text(4,'口播'),'目标文字保持。');assert.ok(!await ui.evaluate(()=>document.querySelectorAll('.stage5-column')[3].querySelector('.stage5-video-cell').classList.contains('is-empty')));
    await ui.click('[aria-label="删除阶段"]');await select(2);const bId=(await ids())[1],bText=await text(2,'口播'),bLabel=await text(2,'标签');
    await ui.click('[aria-label="粘贴视频"]');assert.equal((await ids())[1],bId);assert.equal(await text(2,'口播'),bText);assert.equal(await text(2,'标签'),bLabel);assert.match((await states())[1],/\d+\.\d+s/);assert.equal(await calls(),5);
    await ui.click('[aria-label="阶段2口播"]');const nativeClip=await ui.evaluate(()=>{const n=document.querySelector('.stage5-inline-input'),data=new DataTransfer();data.setData('application/x-studio-stage-source+json',window.__independentClip.getData('application/x-studio-stage-source+json'));const c=new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true}),p=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});n.dispatchEvent(c);n.dispatchEvent(p);return {copy:c.defaultPrevented,paste:p.defaultPrevented};});assert.deepEqual(nativeClip,{copy:false,paste:false});await ui.evaluate(()=>document.querySelector('.stage5-inline-input').dispatchEvent(new FocusEvent('blur')));
    pass('Ctrl+C/V及ClipboardEvent source-only空槽和覆盖槽，保留ID/标签/口播/已就绪音频，文字编辑不劫持',{clip,nativeClip});
    await control({delaySeconds:3});await edit(2,'口播','迟到旧稿测试。旧音频不能出现。');const beforeDelayed=await calls();await ui.click('[aria-label="试听阶段2"]');await waitCalls(beforeDelayed+1);
    await edit(2,'口播','迟到后新稿测试。现在才是当前文字。');await sleep(4300);assert.doesNotMatch((await states())[1],/\d+\.\d+s/);await control({});await update();await ready(3);
    const delayedCalls=await calls();
    await control({delaySeconds:3});await add();await edit(4,'标签','将被删除');await edit(4,'口播','删除阶段旧结果。不得自动复活。');const pendingId=(await ids())[3],beforeDelete=await calls();await ui.click('[aria-label="试听阶段4"]');await waitCalls(beforeDelete+1);await ui.click('[aria-label="删除阶段"]');await sleep(4200);assert.equal((await ids()).includes(pendingId),false);await ui.click('[aria-label="撤销"]');assert.equal((await ids())[3],pendingId);assert.doesNotMatch((await states())[3],/\d+\.\d+s/);await ui.click('[aria-label="删除阶段"]');await control({});
    pass('改稿迟到响应、删除请求与撤销均不复活旧音频',{callsBeforeDelete:delayedCalls,callsAfter:await calls()});
    // Real production splitter consumes the current artifact's actual events.
    await select(1);await ui.click('[aria-label="按句界分割"]');await ui.waitFor(()=>document.querySelectorAll('.stage5-column').length===4);assert.equal(await text(1,'口播'),'第一句介绍工具。');assert.equal(await text(2,'口播'),'第二句检查设置。');assert.equal((await ids())[0],initialIds[0]);await ui.click('[aria-label="撤销"]');await ui.waitFor(()=>document.querySelectorAll('.stage5-column').length===3);await ui.click('[aria-label="重做"]');await ui.waitFor(()=>document.querySelectorAll('.stage5-column').length===4);await ui.click('[aria-label="撤销"]');await update();await ready(3);pass('实际事件句界分割及撤销/重做恢复稳定ID与完整编辑关联');
    // Shape and window checks are independent of developer's measurements.
    await select(1);const initialBottom=await ui.evaluate(()=>document.querySelector('.stage5-phone-subtitle').style.bottom);
    for(const aspect of ['9:16','16:9','1:1']){await option('.stage5-subtitle-panel .stage5-field:last-of-type .el-select',aspect);const g=await layout('aspect-'+aspect);const [w,h]=aspect.split(':').map(Number);assert.ok(Math.abs(g.canvas.width/g.canvas.height-w/h)<.01,aspect+' real canvas');assert.equal(g.subtitleBottom,initialBottom);await shot('independent-aspect-'+aspect.replace(':','-')+'.png');}
    const sizes=[['standard',1536,900,1],['minimum',840,650,1],['zoom125',1536,900,1.25],['zoom150',1536,900,1.5]];
    for(const count of [3,6,7]){
      while((await ids()).length<count)await add();
      for(const [label,w,h,z]of sizes){await ui.zoom(z);await ui.resize(w,h);await frames();const g=await layout(count+'-'+label);assert.equal(g.fits,count<=6);await shot(`independent-${count}-${label}.png`);}
    }
    await ui.zoom(1);await ui.resize(1536,900);await ui.click('[aria-label="向右查看阶段"]');assert.ok(await ui.evaluate(()=>document.querySelector('.stage5-stage-viewport').scrollLeft>0));
    while((await ids()).length>3){await select((await ids()).length);await ui.click('[aria-label="删除阶段"]');}
    pass('3/6/7阶段标准、840×650、125%/150%无原生滚动条且顶底齐平；三画幅真实比例、canvas不遮控件、字幕位置不私调',{layouts:report.layouts.length});
    await select(2);await ui.click('.stage5-next');await ui.waitFor(()=>!!document.querySelector('#stage5-cover-stage'));await option('#stage5-cover-stage','阶段 2 · 设置');await ui.setInput('#stage3-original-time','0.4');await ui.setInput('#stage3-cover-title','独立阶段五验证');await shot('independent-publish-stage2.png');
    await ui.click('[aria-label="返回制作"]');await select(2);await ui.click('[aria-label="删除阶段"]');await ui.click('.stage5-next');await ui.waitFor(()=>!!document.querySelector('#stage5-cover-stage'));await ui.waitFor(()=>document.body.innerText.includes('封面阶段已删除或替换视频'));assert.ok(await ui.evaluate(()=>!document.querySelector('#stage5-cover-stage').textContent.includes('阶段 1 ·')));await shot('independent-cover-reselect.png');
    await ui.click('[aria-label="返回制作"]');await ui.click('[aria-label="撤销"]');await update();await ready(3);await ui.click('.stage5-next');await option('#stage5-cover-stage','阶段 2 · 设置');await ui.setInput('#stage3-original-time','0.4');await ui.setInput('#stage3-cover-title','独立阶段五验证');
    await ui.clickByText('开始生成',{selector:'.stage3-publish-settings button'});await ui.waitFor(()=>!!document.querySelector('.stage3-result'),{timeoutMs:150000,message:'actual UI generation'});await shot('independent-result.png');
    let list=(await ui.evaluate(()=>window.studio.listTasks())).items;own=list.find(t=>t.kind==='current');assert.ok(own);settings=await ui.evaluate(()=>window.studio.getWorkspaceSettings());folder=path.join(settings.archiveRoot,own.id);const meta=await json(path.join(folder,'meta.json'));assert.equal(meta.schemaVersion,2);assert.equal(meta.project.stages.length,3);assert.equal(meta.narration.length,3);assert.equal(meta.settings.coverSource.stage_id,meta.project.stages[1].id);assert.equal(meta.settings.coverSource.original_seconds,.4);
    const archived=await verifyArchive(folder,meta);report.generated={id:own.id,folder,...archived};pass('发布页明确选择B阶段/0.4秒，删除所选阶段明确重选，UI完整生成三段schema2、MP4及三封面',report.generated);
    }
    if(!report.checks.some(x=>x.name==='成品继续编辑后另建任务，原meta和final哈希不变')){
    const firstHash=await hash(path.join(folder,'meta.json')),firstVideo=await hash(path.join(folder,'成片/final.mp4'));
    await ui.click('[aria-label="继续编辑"]');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));await edit(2,'口播','再次编辑中段。生成必须另建任务。');await update();await ready(3);await ui.click('.stage5-next');await ui.waitFor(()=>!!document.querySelector('.stage3-publish-settings'));await ui.clickByText('开始生成',{selector:'.stage3-publish-settings button'});await ui.waitFor(()=>!!document.querySelector('.stage3-result'),{timeoutMs:150000});
    const list=(await ui.evaluate(()=>window.studio.listTasks())).items;assert.equal(list.filter(t=>t.kind==='current').length,2);assert.equal(await hash(path.join(folder,'meta.json')),firstHash);assert.equal(await hash(path.join(folder,'成片/final.mp4')),firstVideo);pass('成品继续编辑后另建任务，原meta和final哈希不变');
    }
    // Reopen genuine Edge archive into this isolated root, clear only this root cache.
    const realVerification=await json(path.join(appRoot,'tests/.cache/stage5-real-task/fba288e0-61e1-431f-9275-a48a12cba197/verification.json'));
    report.realEvidence=await verifyReal(realVerification,ui.root);
    if(!report.checks.some(x=>x.name==='重开schema2真实Edge归档、清自有缓存后仍可真实PCM试听和事件句界分割，零Provider新增')){
    const realTask=realVerification.rounds[0],realFolder=path.join(settings.archiveRoot,realTask.id);await fs.cp(realTask.folder,realFolder,{recursive:true});
    const audit=await ui.audit(),cache=path.join(audit.paths.userData,'narration-cache');
    if(await fs.stat(cache).catch(()=>null))await fs.rm(cache,{recursive:true});
    await open(realTask.id);await ui.waitFor(()=>!!document.querySelector('.stage3-result'));await ui.click('[aria-label="继续编辑"]');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));await ready(3);const beforeArchiveCalls=await calls();await ui.click('[aria-label="试听阶段1"]');await ui.waitFor(()=>{const a=document.querySelector('.stage5-editor audio');return a&&!a.paused&&a.currentTime>0;});await ui.click('[aria-label="按句界分割"]');await ui.waitFor(()=>document.querySelectorAll('.stage5-column').length===4);assert.equal(await calls(),beforeArchiveCalls);await shot('independent-reopen-real-split.png');pass('重开schema2真实Edge归档、清自有缓存后仍可真实PCM试听和事件句界分割，零Provider新增');
    await ui.click('[aria-label="撤销"]');
    }
    // Unknown future and legacy future must stay exportable and byte-identical.
    const futureIds=[];
    for(const [i,version,recordName]of [[1,999,'meta.json'],[2,2,'task.json']]){
      const id=`2026-12-02T00-00-00-00${i}Z-${i===1?'a1a1a1a1':'b2b2b2b2'}`,dest=path.join(settings.archiveRoot,id);await fs.cp(folder,dest,{recursive:true});await fs.unlink(path.join(dest,'meta.json'));const data=recordName==='meta.json'?{format:'studio-task',schemaVersion:version,id,name:'未知未来只读',status:'completed'}:{version,id,name:'旧格式未来只读',status:'completed'};await fs.writeFile(path.join(dest,recordName),JSON.stringify(data));const before=await hash(path.join(dest,recordName));futureIds.push(id);
      await open(id);await ui.waitFor(()=>document.querySelector('.stage3-read-only .stage3-pill')?.textContent==='只读');assert.equal(await ui.evaluate(()=>[...document.querySelectorAll('.stage3-read-only button')].some(n=>/继续编辑|继续制作/.test(n.innerText))),false);
      const target=path.join(ui.root,'exports',`future-${i}-${Date.now()}`);await fs.mkdir(target,{recursive:true});const previous=await fs.readdir(target);await ui.queueOpenDialog(target);await ui.clickByText('导出视频与封面',{selector:'.stage3-read-only button'});await ui.waitFor(()=>!!document.querySelector('.stage3-read-only .stage3-actions .primary:not(:disabled)')&&!document.querySelector('.stage3-read-only .stage3-actions .primary')?.textContent.includes('正在'),{timeoutMs:30000});const added=(await fs.readdir(target)).filter(n=>!previous.includes(n));assert.equal(added.length,1);assert.equal(await hash(path.join(target,added[0],'成片.mp4')),await hash(path.join(folder,'成片/final.mp4')));assert.equal(await hash(path.join(dest,recordName)),before);await shot('independent-future-'+i+'.png');}
    pass('未知schema与旧task.json未来版本实际只读页面、按钮导出可用，记录哈希不变',{futureIds});
    // Copy cancellation on owned large fixture; no production source changes.
    await open(own.id);await ui.waitFor(()=>!!document.querySelector('.stage3-result'));await ui.click('[aria-label="继续编辑"]');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
    const large=path.join(ui.root,'fixtures','independent-copy-large.mp4');await fs.copyFile(ui.fixtures.source,large);const h=await fs.open(large,'a'),header=Buffer.alloc(8);header.writeUInt32BE(32*1024*1024+8);header.write('free',4);try{await h.write(header);for(let i=0;i<64;i++)await h.write(Buffer.alloc(524288,19));}finally{await h.close();}const largeHash=await hash(large);
    await ui.queueOpenDialog(large);await ui.click('[aria-label="阶段1视频操作"]');await ui.clickByText('替换本地视频',{selector:'.el-dropdown-menu__item'});await ui.waitFor(()=>document.querySelector('.stage5-column .stage5-clip-label strong')?.textContent.includes('independent-copy-large'));
    await ui.archiveControl({delayMs:60});await ui.click('.stage5-next');await ui.clickByText('开始生成',{selector:'.stage3-publish-settings button'});await ui.waitFor(()=>!!document.querySelector('.archive-feedback [role="progressbar"]'),{timeoutMs:30000});await shot('independent-copy-cancel.png');await ui.clickByText('取消归档',{selector:'.archive-feedback button'});await ui.waitFor(async()=>!(await window.studio.getActiveJob()).active,{timeoutMs:60000});assert.equal(await hash(large),largeHash);await ui.archiveControl({});pass('实际32MiB复制进度、取消归档完成并保留外部源哈希');
    report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);assert.ok(report.audit.windows.every(w=>!w.visible&&w.audioMuted));
  }catch(error){report.error=error.stack;try{report.body=await ui.evaluate(()=>document.body.innerText);report.audit=await ui.audit();await shot('independent-failure.png');}catch{}throw error;
  }finally{report.exit=await ui.close();await fs.writeFile(path.join(ui.root,'ui-stage5-independent-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:ui.root,checks:report.checks.length,error:report.error,exit:report.exit}));}
}

async function verifyArchive(folder,meta){
  for(const s of meta.sources)assert.equal(await hash(path.join(folder,s.relative)),s.sha256);
  const samples=[];for(const n of meta.narration){for(const role of ['raw','pcm','events','manifest'])assert.equal(await hash(path.join(folder,n[role+'Relative'])),n.hashes[role]);const b=await fs.readFile(path.join(folder,n.pcmRelative));let offset=12,count;while(offset+8<=b.length){const size=b.readUInt32LE(offset+4);if(b.toString('ascii',offset,offset+4)==='data'){count=size/2;break;}offset+=8+size+(size%2);}assert.equal(count,n.sampleCount);samples.push(count);}
  const runtime=createRuntimeLocator({appRoot}),file=path.join(folder,'成片/final.mp4');
  const actual=JSON.parse(execFileSync(runtime.tool('ffprobe'),['-v','error','-count_frames','-show_streams','-of','json',file],{windowsHide:true,encoding:'utf8'}));const video=actual.streams.find(s=>s.codec_type==='video');const total=samples.reduce((a,b)=>a+b,0);assert.equal(Number(video.nb_read_frames),meta.report.total_frames);const end=Number(video.duration),tail=end-total/48000;assert.ok(tail>=-1e-6&&tail<1/30);const decoded=execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-i',file,'-map','0:a:0','-ac','1','-ar','48000','-f','s16le','-'],{windowsHide:true,maxBuffer:64*1024*1024});assert.ok(Math.abs(decoded.length/2-total)<=1024);const covers=[];for(const name of ['小红书','抖音','视频号']){const p=path.join(folder,'平台素材',name,'封面.jpg');const stat=await fs.stat(p);assert.ok(stat.size>0);covers.push({name,path:p,bytes:stat.size,sha256:await hash(p)});}return {totalSamples:total,actualVideoFrames:Number(video.nb_read_frames),videoEnd:end,tailSeconds:tail,decodedAacSamples:decoded.length/2,finalSha256:await hash(file),covers};
}
async function verifyReal(evidence,root){
  assert.equal(evidence.rounds.length,2);const tasks=[];for(const t of evidence.rounds){const meta=await json(path.join(t.folder,'meta.json'));tasks.push({id:t.id,folder:t.folder,...await verifyArchive(t.folder,meta)});}const [a,b]=evidence.rounds;for(const id of Object.keys(a.pcm)){assert.equal(a.pcm[id].sha256===b.pcm[id].sha256,id!==Object.keys(a.pcm)[1]);}for(const[file,expected]of Object.entries(evidence.externalSourceHashes))assert.equal(await hash(file),expected);assert.equal(evidence.successfulTts,1);return {tasks,onlyBChanged:true,additionalRealTtsFromProducer:evidence.successfulTts,independentNetworkCalls:0};
}
async function targeted(){
  // Controlled fault injection uses a private copy of the harness and actual
  // Electron IPC. No production/harness source file is edited.
  const probeDir=path.join(appRoot,'tests/.cache/stage5-independent-probe/final-targeted');await fs.mkdir(probeDir,{recursive:true});
  let code=await fs.readFile(path.join(appRoot,'tests/helpers/electron-ui-harness.cjs'),'utf8');
  code=code.replace("const appRoot = path.resolve(__dirname, '../..');",'const appRoot = '+JSON.stringify(appRoot)+';')
    .replace("require('../../desktop/core/runtime-locator.cjs')",'require('+JSON.stringify(path.join(appRoot,'desktop/core/runtime-locator.cjs'))+')')
    .replace("require('./media-fixture.cjs')",'require('+JSON.stringify(path.join(appRoot,'tests/helpers/media-fixture.cjs'))+')')
    .replace('async assertIsolation() {',"injectNarration: value => request('independent-narration-event', {value}), async assertIsolation() {")
    .replace("case 'evaluate': return evaluate(message.expression);","case 'independent-narration-event': contents.send('narration-progress', message.value); return true; case 'evaluate': return evaluate(message.expression);");
  const helper=path.join(probeDir,'targeted-harness.cjs');await fs.writeFile(helper,code);
  const ui=await require(helper).startElectronUiHarness({width:1536,height:900}),report={root:ui.root,pid:ui.pid,checks:[],screenshots:[]};
  const shot=async name=>report.screenshots.push(await ui.screenshot(name));
  const state=()=>ui.evaluate(()=>[...document.querySelectorAll('.stage5-narration-meta>span')].map(n=>n.textContent.trim()));
  const edit=async(i,field,value)=>{await ui.click(`[aria-label="阶段${i}${field}"]`);await ui.setInput('.stage5-inline-input',value);await ui.evaluate(()=>document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));};
  try{
    report.dist=await fs.readFile(path.join(appRoot,'dist/index.html'),'utf8');report.hashes=await Promise.all([...report.dist.matchAll(/\.\/assets\/([^"']+)/g)].map(async m=>({name:m[1],sha256:await hash(path.join(appRoot,'dist/assets',m[1]))})));
    await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));await ui.click('.home-primary-button');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
    await ui.evaluate(()=>{window.__targetedProgress=[];window.studio.onNarrationProgress(e=>window.__targetedProgress.push(e));});
    await fs.writeFile(path.join(ui.root,'stage-narration-control.json'),JSON.stringify({delaySeconds:2}));
    await edit(1,'标签','定向验证');await edit(1,'口播','最后版本独立测试。核对状态保护。');await ui.queueOpenDialog(ui.fixtures.source);await ui.click('[aria-label="播放阶段1视频"]');await ui.waitFor(()=>!document.querySelector('.stage5-video-cell').classList.contains('is-empty'));
    await ui.clickByText('更新配音',{selector:'.stage5-voice-actions button',exact:false});await ui.waitFor(()=>document.querySelector('.stage5-narration-meta>span')?.textContent.includes('准备中'),{timeoutMs:30000});
    const active=await ui.evaluate(()=>window.__targetedProgress.findLast(e=>e.status==='preparing'));assert.ok(active);
    await ui.injectNarration({...active,status:'queued'});await sleep(150);assert.equal((await state())[0],'准备中');
    await ui.waitFor(()=>/\d+\.\d+s/.test(document.querySelector('.stage5-narration-meta>span').textContent),{timeoutMs:60000});
    for(const status of ['queued','preparing']){await ui.injectNarration({...active,status});await sleep(100);assert.match((await state())[0],/\d+\.\d+s/);}
    report.progress=await ui.evaluate(()=>window.__targetedProgress);report.checks.push('actual queued/preparing/ready with delayed queued ignored while preparing and queued/preparing ignored after ready');await shot('independent-final-progress.png');
    // Completed artifact remains bound while UI is compressed into six columns.
    for(let i=2;i<=6;i++){await ui.click('[aria-label="新增阶段"]');await edit(i,'标签','阶段'+i);await edit(i,'口播','定向测试第'+i+'段。保留一句边界。');await ui.queueOpenDialog(ui.fixtures.source);await ui.click(`[aria-label="播放阶段${i}视频"]`);await ui.waitFor(`!document.querySelectorAll('.stage5-video-cell')[${i-1}].classList.contains('is-empty')`);}
    await fs.writeFile(path.join(ui.root,'stage-narration-control.json'),'{}');await ui.clickByText('更新配音',{selector:'.stage5-voice-actions button',exact:false});await ui.waitFor(()=>[...document.querySelectorAll('.stage5-narration-meta>span')].filter(n=>/\d+\.\d+s/.test(n.textContent)).length===6,{timeoutMs:90000});
    await ui.resize(840,650);await ui.zoom(1);await ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    report.layout=await ui.evaluate(()=>{
      const r=n=>n.getBoundingClientRect().toJSON();return {width:innerWidth,height:innerHeight,cells:[...document.querySelectorAll('.stage5-video-cell')].map(n=>({cell:r(n),name:r(n.querySelector('.stage5-clip-label')),more:r(n.querySelector('.stage5-clip-more')),speed:r(n.querySelector('.stage5-speed')),lineHeight:getComputedStyle(n.querySelector('.stage5-speed')).lineHeight})),labels:[...document.querySelectorAll('.stage5-track-labels>span')].map(n=>({text:n.textContent,whiteSpace:getComputedStyle(n).whiteSpace,rect:r(n)})),canvas:r(document.querySelector('.stage5-media-canvas')),controls:r(document.querySelector('.stage5-phone-controls'))};
    });
    for(const c of report.layout.cells){assert.ok(c.speed.top>=c.cell.top&&c.speed.bottom<=c.cell.bottom,'speed row within video cell');assert.equal(c.lineHeight,'11px');assert.ok(c.name.right<=c.more.left+1&&c.more.right<=c.cell.right,'name/menu row fits');}
    assert.ok(report.layout.canvas.bottom<=report.layout.controls.top+1);assert.ok(report.layout.labels.every(l=>l.whiteSpace==='nowrap'));await shot('independent-final-six-minimum.png');report.checks.push('all six prepared speed rows fully inside 840x650 cells, menu/name fit, track labels nowrap, canvas separate from footer');
    // Explicit owned-process exit during active narration, not a clean idle exit.
    await edit(6,'口播','独立退出中断测试。旧进程必须结束。');await fs.writeFile(path.join(ui.root,'stage-narration-control.json'),JSON.stringify({delaySeconds:5}));await ui.click('[aria-label="试听阶段6"]');await ui.waitFor(()=>document.querySelectorAll('.stage5-narration-meta>span')[5]?.textContent.includes('准备中'),{timeoutMs:30000});report.exitDuringNarration=true;
    report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);report.checks.push('exit requested while real owned offline narration Python is preparing');
  }catch(error){report.error=error.stack;try{report.body=await ui.evaluate(()=>document.body.innerText);report.audit=await ui.audit();await shot('independent-targeted-failure.png');}catch{}throw error;}
  finally{report.exit=await ui.close();await fs.writeFile(path.join(probeDir,'targeted-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:report.root,pid:report.pid,checks:report.checks,error:report.error,exit:report.exit}));}
}
async function quitCopy(){
  const root=process.env.STAGE5_RESUME_ROOT;if(!root)throw Error('Quit-copy test requires an owned existing test root.');
  const previous=await json(path.join(root,'ui-stage5-independent-report.json'));
  const ui=await startElectronUiHarness({root,width:1536,height:900}),report={root,pid:ui.pid,task:previous.generated.id};
  let closed=false;
  try{
    await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));await ui.waitFor(`!!document.querySelector('[data-task-id="${report.task}"] [aria-label^="打开任务"]:not(:disabled)')`);await ui.click(`[data-task-id="${report.task}"] [aria-label^="打开任务"]`);await ui.waitFor(()=>!!document.querySelector('.stage3-result'),{timeoutMs:60000});await ui.click('[aria-label="继续编辑"]');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
    const source=path.join(root,'fixtures/independent-copy-large.mp4'),sourceHash=await hash(source),settings=await ui.evaluate(()=>window.studio.getWorkspaceSettings());
    report.before=await fs.readdir(settings.archiveRoot);await ui.queueOpenDialog(source);await ui.click('[aria-label="阶段1视频操作"]');await ui.clickByText('替换本地视频',{selector:'.el-dropdown-menu__item'});await ui.waitFor(()=>document.querySelector('.stage5-column .stage5-clip-label strong')?.textContent.includes('independent-copy-large'));
    await ui.archiveControl({delayMs:100});await ui.click('.stage5-next');await ui.waitFor(()=>!!document.querySelector('.stage3-publish-settings'));await ui.clickByText('开始生成',{selector:'.stage3-publish-settings button'});await ui.waitFor(()=>!!document.querySelector('.archive-feedback [role="progressbar"]'),{timeoutMs:30000});report.screenshot=await ui.screenshot('independent-quit-copy.png');report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);
    report.exit=await ui.close();closed=true;report.after=await fs.readdir(settings.archiveRoot);assert.deepEqual(report.after.sort(),report.before.sort());assert.equal(await hash(source),sourceHash);assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);report.passed=true;
  }catch(error){report.error=error.stack;throw error;}
  finally{if(!closed)report.exit=await ui.close();await fs.writeFile(path.join(root,'independent-quit-copy-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:report.root,pid:report.pid,passed:report.passed,error:report.error,exit:report.exit}));}
}
if(require.main===module)(process.env.STAGE5_QUIT_COPY?quitCopy():process.env.STAGE5_TARGETED?targeted():main()).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={main,verifyArchive,verifyReal,targeted,quitCopy};
