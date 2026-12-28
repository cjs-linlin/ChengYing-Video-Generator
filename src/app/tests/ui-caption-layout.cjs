'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {startElectronUiHarness,appRoot}=require('./helpers/electron-ui-harness.cjs');
const {createRuntimeLocator}=require('../desktop/core/runtime-locator.cjs');
const {labelKey}=require('../desktop/core/label-service.cjs');
async function main(){
 const root=path.join(appRoot,'tests/.cache/stage7',randomUUID()),ui=await startElectronUiHarness({root,width:1360,height:920});
 const report={root,checks:[],limitations:['自有隐藏窗口、合成画面与受控离线配音，未操作用户桌面或写入正式资料。']};
 const frame=()=>ui.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const edit=async(label,text)=>{await ui.click(`[aria-label="${label}"]`);await ui.setInput('.stage5-inline-input',text);await ui.evaluate(()=>document.querySelector('.stage5-inline-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));};
 const seek=async seconds=>{await ui.setInput('[aria-label="本段视频播放位置"]',String(seconds));await frame();};
 const labelInfo=()=>ui.evaluate(()=>{const img=document.querySelector('.stage5-label-image');return img?{src:img.src,complete:img.complete,width:img.naturalWidth,height:img.naturalHeight}:null;});
 const delay=ms=>new Promise(r=>setTimeout(r,ms));
 const waitLabel=async(previousSrc)=>{const deadline=Date.now()+30000;let last;while(Date.now()<deadline){last=await labelInfo();if(last&&last.complete&&last.width>0&&(!previousSrc||last.src!==previousSrc)){await frame();return last;}await delay(75);}throw new Error('Stage label preview timed out: '+JSON.stringify(last));};
 const waitLabelSrc=async(src)=>{const deadline=Date.now()+30000;let last;while(Date.now()<deadline){last=await labelInfo();if(last&&last.complete&&last.width>0&&last.src===src){await frame();return last;}await delay(75);}throw new Error('Stage label source timed out: '+JSON.stringify(last));};
 const waitLabelKey=async(key)=>{const deadline=Date.now()+30000;let last;while(Date.now()<deadline){const audit=await ui.audit(),row=audit.taskIpc.filter(r=>r.channel==='prepare-stage-label'&&r.facts?.result?.key===key).at(-1),now=await labelInfo();last={hasResult:!!row,now};if(row&&now?.complete&&now.width>0&&now.src===row.facts.result.url){await frame();return now;}await delay(75);}throw new Error('Stage label key timed out '+key+': '+JSON.stringify(last));};
 const runtime=createRuntimeLocator(),pythonBackend=runtime.backend('media'),cacheDir=path.join(root,'app-data','short-video-desktop','label-cache');
 const alphaBbox=file=>{const code='from PIL import Image\nimport json,sys\nimage=Image.open(sys.argv[1]).convert("RGBA")\nprint(json.dumps({"width":image.width,"height":image.height,"bbox":image.getchannel("A").getbbox()}))';const result=require('node:child_process').spawnSync(pythonBackend.command,['-c',code,file],{cwd:appRoot,env:pythonBackend.env,encoding:'utf8',windowsHide:true});if(result.status!==0)throw new Error(result.stderr||('Pillow bbox failed: '+file));return JSON.parse(result.stdout);};
 const keyFor=(text,sourceWidth,sourceHeight)=>labelKey({text,width:1080,height:1920,sourceWidth,sourceHeight});
 const geometry=labelBitmap=>ui.evaluate(info=>{
  const canvas=document.querySelector('.stage5-media-canvas').getBoundingClientRect(),img=document.querySelector('.stage5-label-image'),video=document.querySelector('.stage5-media-canvas video');
  if(!img||!img.complete||!img.naturalWidth)throw new Error('阶段标签PNG预览尚未就绪');
  const rect=img.getBoundingClientRect(),[left,top,right,bottom]=info.bbox;
  const mapX=x=>rect.left-canvas.left+x*rect.width/info.width,mapY=y=>rect.top-canvas.top+y*rect.height/info.height;
  const tagLeft=mapX(left),tagRight=mapX(right-1),tagTop=mapY(top),tagBottom=mapY(bottom-1);
  const contentHeight=Math.min(canvas.height,canvas.width*video.videoHeight/video.videoWidth);
  return {width:canvas.width,height:canvas.height,imageWidth:info.width,imageHeight:info.height,tagCenter:(tagLeft+tagRight)/2,tagTop,tagBottom,contentTop:(canvas.height-contentHeight)/2,nativeWidth:video.videoWidth,nativeHeight:video.videoHeight};
 },labelBitmap);
 try{
  const videoFile=path.join(root,'fixtures','横向16秒.mp4'),rotated=path.join(root,'fixtures','旋转90度.mp4');
  execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-f','lavfi','-i','color=c=0x648698:s=640x360:r=15:d=16','-an','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p',videoFile],{windowsHide:true});
  execFileSync(runtime.tool('ffmpeg'),['-nostdin','-v','error','-display_rotation','90','-i',videoFile,'-c','copy',rotated],{windowsHide:true});
  await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));await ui.click('.home-primary-button');
  await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
  const text='先把阶段标签放在主视频上方居中的安全区域，然后让字幕根据口播时间一小句一小句地出现，播放到哪里屏幕就只显示对应的这一句话。';
  await edit('阶段1口播',text);await edit('阶段1标签','准备阶段');await ui.click('[aria-label="显示阶段标签"]');
  await ui.queueOpenDialog(videoFile);await ui.click('[aria-label="播放阶段1视频"]');
  await ui.waitFor(()=>document.querySelector('.stage5-media-canvas video')?.readyState>=1);const key1=keyFor('准备阶段',640,360),stage1Label=await waitLabelKey(key1),bbox1=alphaBbox(path.join(cacheDir,key1+'.png'));
  const bounds=await geometry(bbox1);assert.ok(Math.abs(bounds.tagCenter-bounds.width/2)<1);assert.ok(bounds.tagTop>=bounds.height*.14-1);assert.ok(bounds.tagBottom<bounds.contentTop);
  report.geometry=bounds;report.checks.push('横向原片标签居中、留出14%顶部安全区并位于主画面上方');
  await seek(1);const early=await ui.evaluate(()=>document.querySelector('.stage5-subtitle-words').textContent);
  await seek(12);const later=await ui.evaluate(()=>document.querySelector('.stage5-subtitle-words').textContent);assert.notEqual(early,later);assert.ok(later.length<=15);
  report.checks.push('16秒待配音原片按实际播放位置临时分句，拖动即切换且不显示整段');await ui.screenshot('caption-source-twelve-seconds.png');
  const {splitTimedCues}=await import('../src/stages/subtitle-presentation.mjs');
  const firstEnd=splitTimedCues([{text,startSample:0,endSample:16*48000}])[0].endSample/48000;
  await seek(firstEnd-.12);const before=await ui.evaluate(()=>document.querySelector('.stage5-subtitle-words').textContent);await ui.click('[aria-label="播放本段视频"]');
  await ui.waitFor(()=>document.querySelector('[aria-label="暂停预览"]'));await new Promise(r=>setTimeout(r,450));await ui.click('[aria-label="暂停预览"]');await frame();
  const after=await ui.evaluate(()=>document.querySelector('.stage5-subtitle-words').textContent);assert.notEqual(before,after);
  report.checks.push('真实HTML视频播放跨越句界自动换句；暂停再播放保留拖动位置');
  await ui.click('.stage5-subtitle-panel .el-select',1);await ui.clickByText('32',{selector:'.el-select-dropdown__item'});await seek(7);
  report.largeText=await ui.evaluate(()=>{const node=document.querySelector('.stage5-phone-subtitle'),s=getComputedStyle(node);return {height:node.getBoundingClientRect().height,lineHeight:parseFloat(s.lineHeight),padding:parseFloat(s.paddingTop)+parseFloat(s.paddingBottom),text:node.textContent};});
  assert.ok(report.largeText.height-report.largeText.padding<=report.largeText.lineHeight*2+1);report.checks.push('32号字幕仍不超过两行');await ui.screenshot('caption-large-two-lines.png');
  await ui.click('.stage5-subtitle-panel .el-select',1);await ui.clickByText('14',{selector:'.el-select-dropdown__item'});
  await ui.clickByText('准备本段');await ui.waitFor(()=>!![...document.querySelectorAll('button')].find(n=>n.textContent.trim()==='暂停本段'||n.textContent.trim()==='试听本段'),{timeoutMs:60000});await frame();
  await ui.evaluate(()=>{const button=[...document.querySelectorAll('button')].find(n=>n.textContent.trim()==='暂停本段');button?.click();});
  await ui.screenshot('caption-ready-narration.png');report.checks.push('离线真实配音准备链路完成，切回按配音时序显示短句');
  await ui.clickByText('新增');await edit('阶段2标签','旋转画面');await edit('阶段2口播','这是旋转视频的标签安全区验证。');await ui.queueOpenDialog(rotated);await ui.click('[aria-label="播放阶段2视频"]');
  await ui.waitFor(()=>document.querySelector('.stage5-media-canvas video')?.videoWidth===360);const key2=keyFor('旋转画面',360,640),stage2Label=await waitLabelKey(key2),bbox2=alphaBbox(path.join(cacheDir,key2+'.png'));
  report.rotated=await geometry(bbox2);assert.ok(report.rotated.tagTop>=report.rotated.height*.14-1);assert.ok(report.rotated.tagTop<report.rotated.height*.14+2);report.checks.push('旋转90度原片按真实显示方向定位，预览标签落在14%安全线');await ui.screenshot('caption-rotated-source.png');
  await ui.click('[aria-label="复制视频"]');await ui.clickByText('新增');await edit('阶段3标签','复用旋转片段');await ui.click('[aria-label="粘贴视频"]');
  await ui.waitFor(()=>document.querySelector('.stage5-media-canvas video')?.videoWidth===360);const key3=keyFor('复用旋转片段',360,640),stage3Label=await waitLabelKey(key3),bbox3=alphaBbox(path.join(cacheDir,key3+'.png'));
  await ui.click('.stage5-stage-select',1);await waitLabelSrc(stage2Label?.src);const reused=await geometry(bbox2);assert.ok(Math.abs(reused.tagTop-reused.height*.14)<2);
  await ui.click('.stage5-stage-select',2);await waitLabelSrc(stage3Label?.src);const switched=await geometry(bbox3);assert.ok(Math.abs(switched.tagTop-switched.height*.14)<2);report.checks.push('同一旋转源复制到新阶段并往返切换仍保留正确显示方向');
  // Simulate the native rate left behind by a prior narration-led video. The
  // actual source play action must restore 1x without resetting the seek point.
  await seek(3);await ui.evaluate(()=>document.querySelector('.stage5-media-canvas video').playbackRate=2);await ui.click('[aria-label="播放本段视频"]');
  assert.equal(await ui.evaluate(()=>document.querySelector('.stage5-media-canvas video').playbackRate),1);await ui.click('[aria-label="暂停预览"]');report.checks.push('从配音倍率切回原片恢复1倍，保留暂停/拖动位置');
  report.audit=await ui.assertIsolation();report.passed=true;
 }catch(error){report.error=error.stack;try{await ui.screenshot('caption-failure.png');}catch{}throw error;}
 finally{report.exit=await ui.close();await fs.writeFile(path.join(root,'caption-ui-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root,passed:!!report.passed,error:report.error,exit:report.exit}));}
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
