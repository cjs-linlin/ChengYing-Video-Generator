'use strict';
// Stage-7 acceptance through production dist/IPC and real FFmpeg, in an owned
// hidden/muted Electron. Speech alone is a declared offline fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { startElectronUiHarness, appRoot } = require('./helpers/electron-ui-harness.cjs');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const { SAMPLE_TEXT } = require('../desktop/core/sample-preview.cjs');
const { cardAction } = require('./ui-templates.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const json = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const sha = async file => createHash('sha256').update(await fs.readFile(file)).digest('hex');
function pcm(bytes) { let p=12; while(p+8<=bytes.length) { const n=bytes.readUInt32LE(p+4); if(bytes.toString('ascii',p,p+4)==='data')return bytes.subarray(p+8,p+8+n); p+=8+n+n%2; } throw Error('PCM data missing'); }

async function main() {
  const root=path.join(__dirname,'.cache','stage7',randomUUID());
  let ui=await startElectronUiHarness({root,width:1536,height:900,trashMode:'relocate'});
  const report={root,started:new Date().toISOString(),checks:[],screenshots:[],layouts:[],products:[],limitations:['离线Provider fixture；未访问真实Edge或付费服务。窗口隐藏静音，媒体时钟和解码不代表人工扬声器听感。回收站用私有目录内rename验证，不调用用户回收站。']};
  const pass=(name,detail)=>{report.checks.push({name,detail});console.log('PASS '+name);};
  const frame=()=>ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const shot=async name=>{await frame();report.screenshots.push(await ui.screenshot(name+'.png'));};
  const click=async(text,selector='button')=>{const expression=`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(n=>n.getClientRects().length&&!n.disabled&&((n.getAttribute('aria-label')===${JSON.stringify(text)})||(n.innerText||n.textContent||'').replace(/\\s+/g,' ').trim()${text==='更新配音'?'.startsWith('+JSON.stringify(text)+')':'==='+JSON.stringify(text)}))`;await ui.waitFor(expression,{message:'enabled '+text});await ui.evaluate(`(()=>{const n=${expression};n.scrollIntoView({block:'nearest'});n.click();return true;})()`);await frame();};
  const home=async()=>{await click('首页','aside button');await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));};
  const edit=async(i,field,value)=>{await ui.click(`[aria-label="阶段${i}${field}"]`);await ui.setInput('.stage5-inline-input',value);await ui.evaluate(()=>document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));await frame();};
  const option=async(selector,label)=>{await ui.evaluate(s=>{const n=document.querySelector(s);(n.matches('.el-select')?n:n.closest('.el-select')).querySelector('.el-select__wrapper').click();},selector);await click(label,'.el-select-dropdown__item');};
  const narrationCalls=async()=>(await ui.audit()).backendCalls.filter(n=>n.kind==='narration').length;
  const cacheRows=async sub=>{const base=path.join(root,'app-data','short-video-desktop',sub),rows=[];for(const name of await fs.readdir(base).catch(()=>[])){if(!/^[a-f0-9]{64}$/.test(name))continue;const file=path.join(base,name,'manifest.json');rows.push({folder:path.dirname(file),mtime:(await fs.stat(file)).mtimeMs,...await json(file)});}return rows.sort((a,b)=>b.mtime-a.mtime);};
  const speechReady=count=>ui.waitFor(`Array.from(document.querySelectorAll('.stage5-narration-meta>span')).filter(n=>/\\d+\\.\\d+s/.test(n.textContent)).length===${count}`,{timeoutMs:90000,message:count+' stage narration artifacts'});
  const editorReady=()=>ui.waitFor(()=>!!document.querySelector('.stage5-editor')&&!document.querySelector('.stage5-next')?.disabled);
  const resultReady=()=>ui.waitFor(()=>!!document.querySelector('.stage3-result')&&!document.querySelector('.stage3-toolbar button:disabled'),{timeoutMs:240000,message:'real media output'});
  const runtime=createRuntimeLocator({appRoot});
  const command=(kind,args)=>execFileSync(runtime.tool(kind),args,{encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
  async function layout(name) {
    const row=await ui.evaluate(()=>{const rect=s=>document.querySelector(s)?.getBoundingClientRect().toJSON();return{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,voice:rect('.stage5-voice-panel'),right:rect('.stage6-right-column'),workspace:rect('.stage5-workspace'),timeline:rect('.stage5-timeline'),next:rect('.stage5-next'),cardGrid:rect('.home-task-grid')||rect('.library-grid'),cards:[...document.querySelectorAll('.home-task-card,.library-card')].map(n=>n.getBoundingClientRect().toJSON())};});
    assert.ok(row.scrollWidth<=row.width+1,name+' horizontal fit');assert.ok(row.scrollHeight<=row.height+1,name+' vertical fit');
    if(row.voice){assert.ok(Math.abs(row.voice.top-row.right.top)<2&&Math.abs(row.voice.bottom-row.right.bottom)<2,name+' equal panels');assert.ok(row.workspace.bottom<=row.timeline.top+1,name+' timeline cannot overlap');assert.ok(row.next.top>=0&&row.next.right<=row.width+1,name+' primary reachable');}
    if(row.cards.length)assert.ok(row.cards.every(c=>c.height<=row.cardGrid.height/2+1),name+' cards retain the normal two-row grid height');
    report.layouts.push({name,...row});await shot(name);
  }
  async function saveProduct(label,count,fps) {
    await ui.click('.stage5-next');await ui.waitFor(()=>!!document.querySelector('#stage6-fps'));
    await option('#stage3-aspect','16:9');await option('#stage6-resolution','1080p');await option('#stage6-fps',fps+' fps');
    await ui.setInput('#stage3-cover-title',label);await click('开始生成','.stage3-publish-settings button');await resultReady();
    const settings=await ui.evaluate(()=>window.studio.getWorkspaceSettings());
    const rows=(await ui.evaluate(()=>window.studio.listTasks())).items.filter(n=>n.kind==='current').sort((a,b)=>b.created.localeCompare(a.created));
    const task=rows[0],folder=path.join(settings.archiveRoot,task.id),meta=await json(path.join(folder,'meta.json')),file=path.join(folder,'成片','final.mp4');
    assert.equal(meta.project.stages.length,count);assert.equal(meta.settings.outputFps,fps);assert.equal(meta.timeline.transitions.length,count-1);
    const probe=JSON.parse(command('ffprobe',['-v','error','-show_streams','-of','json',file]));const video=probe.streams.find(s=>s.codec_type==='video');
    assert.equal(video.width,1920);assert.equal(video.height,1080);assert.equal(video.avg_frame_rate,fps+'/1');
    const frames=JSON.parse(command('ffprobe',['-v','error','-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',file])).frames.map(f=>+f.best_effort_timestamp_time);
    const samples=meta.report.total_samples;assert.equal(frames.length,Math.ceil(samples*fps/48000));assert.ok(frames.every((t,i)=>Math.abs(t-i/fps)<1.1e-6));
    assert.ok(frames.length/fps-samples/48000<=1/fps+1e-7);assert.ok(frames.length/fps-samples/48000>=-1e-7);
    const voice=pcm(await fs.readFile(path.join(folder,'成片','voice.wav')));let expected=[];
    for(const stage of meta.project.stages){const n=meta.narration.find(n=>n.stageId===stage.id);assert.ok(n?.pcmRelative,'archived stage PCM reference');expected.push(pcm(await fs.readFile(path.join(folder,n.pcmRelative))));}
    assert.equal(expected.length,count);assert.deepEqual(voice,Buffer.concat(expected),'every archived narration PCM byte survives the complete video timeline');
    command('ffmpeg',['-nostdin','-v','error','-i',file,'-f','null','-']);
    for(const platform of ['小红书','抖音','视频号'])assert.ok((await fs.stat(path.join(folder,'平台素材',platform,'封面.jpg'))).size>1000);
    const row={label,id:task.id,folder,count,fps,frames:frames.length,samples,tailSeconds:frames.length/fps-samples/48000,metaSha256:await sha(path.join(folder,'meta.json')),finalSha256:await sha(file),probe};report.products.push(row);await shot(label);return row;
  }
  async function continueEditor(){await ui.click('[aria-label="继续编辑"]');await editorReady();}
  async function newTask(){await home();await ui.click('.home-primary-button');await ui.waitFor(()=>!!document.querySelector('.stage5-editor')||!!document.querySelector('.el-message-box')?.getClientRects().length);if(await ui.evaluate(()=>!!document.querySelector('.el-message-box')?.getClientRects().length))await click('新建','.el-message-box button');await editorReady();}
  try {
    await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));await layout('stage7-home-empty');
    const initialAudit=await ui.audit();assert.equal(initialAudit.menuRemoved,true);assert.ok(initialAudit.windowOptions.every(n=>/\.ico$/i.test(n.icon)));assert.ok(initialAudit.windows.every(n=>!n.visible&&n.audioMuted));
    await click('素材库','aside button');await ui.waitFor(()=>document.querySelector('.library')?.getAttribute('aria-busy')==='false');await click('配音','.library-tabs button');await click('新建配音配置');await ui.setInput('#config-name','阶段七回归配音');await click('保存配置','.library-heading button');await ui.waitFor(()=>!!document.querySelector('.library-grid'));
    await cardAction(ui,'阶段七回归配音','编辑');assert.equal(await ui.evaluate(()=>document.querySelector('#config-name').value),'阶段七回归配音');await click('另存为新配置','.library-heading button');await ui.waitFor(()=>!!document.querySelector('.el-message-box__input input'));await ui.setInput('.el-message-box__input input','阶段七独立副本');await click('另存','.el-message-box button');await ui.waitFor(()=>!!document.querySelector('.library-grid'));const library=await ui.evaluate(()=>window.studio.libraryList());assert.ok(library.configs.some(n=>n.name==='阶段七回归配音'));assert.ok(library.configs.some(n=>n.name==='阶段七独立副本'));await layout('stage7-library-small-list');pass('素材库真实保存、重开、另存为独立配置');
    const archiveRoot=path.join(root,'archive'),exportRoot=path.join(root,'exports');await fs.mkdir(archiveRoot);await fs.mkdir(exportRoot);
    await click('设置','aside button');await ui.waitFor(()=>document.querySelector('.storage-settings')?.getAttribute('aria-busy')==='false');
    for(const [button,dir]of [['选择任务归档目录',archiveRoot],['选择默认导出目录',exportRoot]]){await ui.queueOpenDialog(dir);await click(button);}
    await click('保存设置','.storage-toolbar button');await ui.waitFor(()=>document.querySelector('.studio-toast')?.textContent.includes('已保存'));assert.equal((await ui.evaluate(()=>window.studio.getWorkspaceSettings())).archiveRoot,archiveRoot);await shot('stage7-settings');pass('设置独立归档与默认导出真实落盘');
    await newTask();await click('同步试听','.stage5-panel-bottom button');await ui.waitFor(()=>document.querySelector('.stage6-audio-player audio')?.readyState>=2,{timeoutMs:65000});let voices=await cacheRows('narration-cache');assert.equal(voices.length,1);assert.equal(voices[0].request.text,SAMPLE_TEXT);assert.equal(await narrationCalls(),1);
    const beforeClock=await ui.evaluate(()=>document.querySelector('.stage6-audio-player audio').currentTime);await sleep(250);const afterClock=await ui.evaluate(()=>document.querySelector('.stage6-audio-player audio').currentTime);assert.ok(afterClock>beforeClock+.05);await shot('stage7-fixed-example');
    await edit(1,'标签','阶段七首段');await edit(1,'口播','阶段七实际口播，必须完整保留最后的尾音。');await ui.queueOpenDialog(ui.fixtures.source);await ui.click('[aria-label="播放阶段1视频"]');await ui.waitFor(()=>!document.querySelector('.stage5-video-cell.is-empty'));await ui.queueOpenDialog(ui.fixtures.music);await ui.click('[aria-label="导入背景音乐"]');await ui.waitFor(()=>document.querySelector('.stage5-voice-panel')?.innerText.includes('音乐.wav'));await frame();
    await click('同步试听','.stage5-panel-bottom button');await ui.waitFor(()=>document.querySelector('.stage6-audio-player audio')?.readyState>=2,{timeoutMs:65000});assert.equal(await narrationCalls(),1);assert.ok((await cacheRows('narration-cache')).every(n=>n.request.text===SAMPLE_TEXT));pass('空任务及编辑后同步试听均固定“这是我的声音”，不读取全稿，真实音频时钟前进',{beforeClock,afterClock});
    await click('更新配音','.stage5-voice-actions button');await speechReady(1);assert.equal(await narrationCalls(),2);const sourceHash=await sha(ui.fixtures.source);const single=await saveProduct('stage7-single-30',1,30);pass('单阶段真实生成1080p30，三个平台封面、完整解码及尾差通过',single);
    await continueEditor();
    for(let i=2;i<=4;i++){await ui.click('[aria-label="新增阶段"]');await edit(i,'标签','阶段七第'+i+'段');await edit(i,'口播','阶段七第'+i+'段独立实际口播，最后一个字要保留。');await ui.queueOpenDialog(ui.fixtures.source);await ui.click(`[aria-label="播放阶段${i}视频"]`);await ui.waitFor(()=>!document.querySelector('.stage5-column.active .stage5-video-cell.is-empty'));}
    await click('更新配音','.stage5-voice-actions button');await speechReady(4);assert.equal(await narrationCalls(),5);
    for(const [index,label]of [[0,'淡入淡出'],[1,'左右滑入'],[2,'缩放切换']]){await ui.click('.stage5-stage-select',index);await ui.click(`.stage6-transitions [aria-label="${label}"]`);}
    for(const [name,w,h,z]of [['desktop',1536,900,1],['minimum',840,650,1],['dpi125',1536,900,1.25],['dpi150',1536,900,1.5]]){await ui.zoom(z);await ui.resize(w,h);await frame();await layout('stage7-editor-'+name);}await ui.zoom(1);await ui.resize(1536,900);
    const multi30=await saveProduct('stage7-four-three-30',4,30);await continueEditor();const multi60=await saveProduct('stage7-four-three-60',4,60);assert.equal(await narrationCalls(),5);assert.equal(await sha(ui.fixtures.source),sourceHash);pass('四段三连续转场1080p30/60，逐帧PTS、帧数、完整解码和≤1帧尾差通过，0新增TTS',[multi30,multi60]);
    await click('编辑封面');await ui.waitFor(()=>!!document.querySelector('#stage3-edit-title'));await ui.setInput('#stage3-edit-title','阶段七已修改封面');await click('保存封面','.stage3-toolbar button');await resultReady();assert.equal((await json(path.join(multi60.folder,'平台素材','小红书','编辑数据.json'))).cover_text,'阶段七已修改封面');await click('导出视频与全部封面','.stage3-toolbar button');await ui.waitFor(()=>document.querySelector('.studio-toast')?.textContent.includes('已导出：'));const exportFolders=await fs.readdir(exportRoot);assert.equal(exportFolders.length,1);const exported=path.join(exportRoot,exportFolders[0]);assert.equal(await sha(path.join(exported,'成片.mp4')),multi60.finalSha256);for(const p of ['小红书','抖音','视频号'])assert.equal(await sha(path.join(exported,p+'-封面.jpg')),await sha(path.join(multi60.folder,'平台素材',p,'封面.jpg')));pass('生成后编辑封面及默认目录导出，视频和三平台封面逐字节一致',{exported});
    await home();await ui.waitFor(`!!document.querySelector('[data-task-id="${multi60.id}"] [aria-label^="打开任务"]:not(:disabled)')`);const backendBefore=(await ui.audit()).backendCalls.length;const metaBefore=await sha(path.join(multi60.folder,'meta.json'));await ui.click(`[data-task-id="${multi60.id}"] [aria-label^="打开任务"]`);await ui.waitFor(()=>document.querySelector('.stage3-read-only video')?.readyState>=1,{timeoutMs:15000});assert.equal((await ui.audit()).backendCalls.length,backendBefore);assert.equal(await sha(path.join(multi60.folder,'meta.json')),metaBefore);await shot('stage7-fast-open');pass('首页眼睛仅元数据快开已有产物，不调用后台、不改写meta');
    await newTask();await edit(1,'标签','取消归档');await edit(1,'口播','这是独立归档取消测试。');const large=path.join(root,'fixtures','cancel-large.mp4');await fs.copyFile(ui.fixtures.source,large);const handle=await fs.open(large,'r+');await handle.truncate(64*1024*1024);await handle.close();const largeHash=await sha(large);await ui.queueOpenDialog(large);await ui.click('[aria-label="播放阶段1视频"]');await ui.waitFor(()=>!document.querySelector('.stage5-video-cell.is-empty'));await ui.click('.stage5-next');await ui.waitFor(()=>!!document.querySelector('#stage6-fps'));await ui.setInput('#stage3-cover-title','取消归档');await ui.archiveControl({delayMs:60});await click('开始生成','.stage3-publish-settings button');await ui.waitFor(()=>{const p=document.querySelector('.archive-progress-track');return p&&+p.getAttribute('aria-valuenow')>0&&+p.getAttribute('aria-valuenow')<100;},{timeoutMs:65000,message:'real asynchronous byte-copy feedback'});await shot('stage7-archive-copying');await click('取消归档','.archive-feedback button');await ui.waitFor(()=>!document.querySelector('.archive-feedback'),{timeoutMs:65000});assert.equal(await sha(large),largeHash);assert.equal((await fs.readdir(archiveRoot)).filter(n=>n.startsWith('.studio-stage-')).length,0);await ui.archiveControl({});pass('真实64MiB异步复制有字节反馈，取消清理staging且外部源哈希不变');
    await home();await ui.click(`[aria-label^="删除任务："]`);await ui.waitFor(()=>!!document.querySelector('.el-message-box')?.getClientRects().length);await click('取消','.el-message-box button');await ui.waitFor(()=>[...document.querySelectorAll('.el-overlay-message-box')].every(n=>!n.getClientRects().length||getComputedStyle(n).visibility==='hidden'));const itemsBefore=(await ui.evaluate(()=>window.studio.listTasks())).items;const toDelete=itemsBefore.find(n=>n.id===single.id);assert.ok(toDelete);await ui.click(`[data-task-id="${single.id}"] [aria-label^="删除任务"]`);await click('移入回收站','.el-message-box button');await ui.waitFor(`window.studio.listTasks().then(value=>!value.items.some(n=>n.id===${JSON.stringify(single.id)}))`);await assert.rejects(fs.stat(single.folder),{code:'ENOENT'});assert.equal(await sha(ui.fixtures.source),sourceHash);assert.equal(await sha(path.join(exported,'成片.mp4')),multi60.finalSha256);pass('删除取消保留，确认只回收登记归档；源与外部导出保全');
    report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.blockedNetwork.length,0);report.firstExit=await ui.close();assert.equal(report.firstExit.code,0);assert.ok(!report.firstExit.forced);
    ui=await startElectronUiHarness({root,width:1536,height:900,trashMode:'relocate'});await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));const reloaded=await ui.evaluate(()=>window.studio.libraryList());assert.ok(reloaded.configs.some(n=>n.name==='阶段七回归配音'));assert.ok(reloaded.configs.some(n=>n.name==='阶段七独立副本'));assert.equal((await ui.evaluate(()=>window.studio.getWorkspaceSettings())).archiveRoot,archiveRoot);report.restartAudit=await ui.assertIsolation();assert.deepEqual(report.restartAudit.errors,[]);pass('关闭重开隔离桌面后素材库、设置和任务仍持久化');report.passed=true;
  } catch(error) {report.error=error.stack;try{report.body=await ui.evaluate(()=>document.body.innerText);report.failureAudit=await ui.audit();await shot('stage7-failure');}catch{}throw error;}
  finally {report.exit=await ui.close();report.logs=ui.logs();report.finished=new Date().toISOString();await fs.writeFile(path.join(root,'ui-stage7-regression-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root,passed:!!report.passed,checks:report.checks.length,error:report.error,exit:report.exit}));}
  assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
if(require.main===module)main().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={main};
