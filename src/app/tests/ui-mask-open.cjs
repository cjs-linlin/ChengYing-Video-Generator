'use strict';
// Real hidden production Electron; private fixture tasks only, no desktop takeover.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { startElectronUiHarness, appRoot } = require('./helpers/electron-ui-harness.cjs');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function main() {
  const fingerprint = async () => {
    const html=await fs.readFile(path.join(appRoot,'dist/index.html'),'utf8');
    const files=['dist/index.html',...Array.from(html.matchAll(/(?:src|href)="\.\/(assets\/[^\"]+)"/g),m=>'dist/'+m[1])];
    return Promise.all(files.map(async file=>({file,sha256:crypto.createHash('sha256').update(await fs.readFile(path.join(appRoot,file))).digest('hex')})));
  };
  const built=await fingerprint();
  const ui = await startElectronUiHarness({width:1300,height:900});
  const report = {root:ui.root,built,checks:[],screenshots:[]};
  const pass = (name,detail) => {report.checks.push({name,detail});console.log('PASS',name);};
  const frames = () => ui.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const click = async (text,selector='button') => {
    await ui.waitFor(`Array.from(document.querySelectorAll(${JSON.stringify(selector)})).some(n=>n.getClientRects().length&&!n.disabled&&(n.textContent.trim()===${JSON.stringify(text)}||n.getAttribute('aria-label')===${JSON.stringify(text)}))`);
    await ui.evaluate((text,selector)=>{const n=[...document.querySelectorAll(selector)].find(n=>n.getClientRects().length&&!n.disabled&&(n.textContent.trim()===text||n.getAttribute('aria-label')===text));n.click();},text,selector); await frames();
  };
  async function capture(name){report.screenshots.push(await ui.screenshot(name));}
  try {
    await ui.waitFor(()=>!!document.querySelector('.home-primary-button:not(:disabled)'));
    const archive=path.join(ui.root,'documents','短视频工作台','任务');
    const sourceData=await fs.readFile(ui.fixtures.source),sha=crypto.createHash('sha256').update(sourceData).digest('hex');
    const golden=JSON.parse(await fs.readFile(path.join(appRoot,'tests/.cache/stage2/ui/99e11935-6016-4501-bb40-63a7c19b25a5/stage3-legacy-golden.json'),'utf8'));
    const ids=[];
    for(let i=0;i<3;i++){
      const id=`2026-12-02T09-00-0${i}-000Z-abcdef0${i}`;ids.push(id);
      const folder=path.join(archive,id); await fs.mkdir(path.join(folder,'原片'),{recursive:true});
      await fs.mkdir(path.join(folder,'成片'),{recursive:true});await fs.mkdir(path.join(folder,'任务素材'),{recursive:true});
      await fs.writeFile(path.join(folder,'原片/source.mp4'),sourceData);await fs.writeFile(path.join(folder,'成片/final.mp4'),sourceData);
      // A real multi-megabyte custom-font attachment proves the eye path sends no bytes.
      const fonts = JSON.parse(await fs.readFile(path.join(appRoot,'desktop/assets/fonts/manifest.json'),'utf8'));
      const font = fonts.fonts.find(x=>x.id==='builtin-noto-sans-sc-black');
      await fs.copyFile(path.join(appRoot,'desktop/assets/fonts',font.file),path.join(folder,'任务素材/font.ttf'));
      await fs.writeFile(path.join(folder,'口播稿.txt'),'这是一条用于任务秒开验证的口播。');
      const settings={platforms:['xiaohongshu','douyin','shipinhao'],coverTitle:'任务加载验证',videoAspect:'9:16',voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'}};
      const record={id,name:['旧任务快速查看','归档任务快速查看','第三条快速查看'][i],status:'completed',created:'2026-12-02T09:00:00Z',settings,report:{output_seconds:1.5,width:320,height:480,aspect:'2:3',speed:1}};
      if(i===0)Object.assign(record,{inputVideo:path.join(folder,'原片/source.mp4'),assets:{font:'任务素材/font.ttf'}});
      else Object.assign(record,{format:'studio-task',schemaVersion:1,source:{name:'source.mp4',relative:'原片/source.mp4',size:sourceData.length,sha256:sha},assets:{font:'任务素材/font.ttf'},assetHashes:{}});
      await fs.writeFile(path.join(folder,i===0?'task.json':'meta.json'),JSON.stringify(record));
      for(const name of ['小红书','抖音','视频号']){
        const dir=path.join(folder,'平台素材',name);await fs.mkdir(dir,{recursive:true});
        await fs.copyFile(path.join(golden.result.folder,'平台素材',name,'封面.jpg'),path.join(dir,'封面.jpg'));
        await fs.writeFile(path.join(dir,'编辑数据.json'),JSON.stringify({cover_text:'任务加载验证',frame_seconds:0,mask_mode:'bottom-gradient',mask_color:'#000000',mask_opacity:50,title_position:'middle',title_font:'builtin-smiley-sans'}));
      }
    }
    await click('刷新任务');await ui.waitFor(()=>document.querySelectorAll('.home-task-card').length===3);
    // Let the home page finish its independent thumbnail work before measuring eye actions.
    await ui.waitFor(()=>![...document.querySelectorAll('.home-task-placeholder')].some(n=>n.textContent.includes('读取')),{timeoutMs:30000});
    for(let index=0;index<3;index++){
      if(index){await click('首页','.stage1-navigation button');await ui.waitFor(()=>document.querySelectorAll('.home-task-card').length===3);await pause(250);}
      const before=await ui.audit();
      const immediate=await ui.evaluate(index=>{
        const buttons=[...document.querySelectorAll('.home-task-card button[aria-label]')].filter(n=>/^打开任务：/.test(n.getAttribute('aria-label')));
        const start=performance.now();buttons[index].click();
        return new Promise(resolve=>requestAnimationFrame(()=>resolve({milliseconds:performance.now()-start,view:!!document.querySelector('.stage3-read-only')})));
      },index);
      assert.equal(immediate.view,true,'first paint switches to task view');
      await ui.waitFor(()=>!!document.querySelector('.stage3-read-only video')?.getAttribute('src'));
      await ui.waitFor(()=>[...document.querySelectorAll('.stage3-saved-cover')].some(n=>n.complete&&n.naturalWidth>0));
      const after=await ui.audit(),calls=after.taskIpc.slice(before.taskIpc.length);
      assert.equal(calls.length,1);assert.equal(calls[0].channel,'inspect-task');
      assert.equal(calls[0].hasBinary,false);assert.equal(calls[0].hasDataUrl,false);assert.ok(calls[0].bytes<24000);
      assert.deepEqual(after.backendCalls,before.backendCalls);assert.deepEqual(after.toolCalls,before.toolCalls);
      assert.ok(calls[0].milliseconds<1000,'metadata read finishes within one second on this machine');
      const video=await ui.evaluate(()=>{const n=document.querySelector('.stage3-read-only video');return {src:n.getAttribute('src'),preload:n.preload};});
      assert.ok(video.src.startsWith('studio-media://'));assert.equal(video.preload,'metadata');
      pass('eye fast path '+index,{firstPaint:immediate.milliseconds,ipc:calls[0],video});
    }
    const audit=await ui.assertIsolation();assert.equal(audit.menuRemoved,true);assert.ok(audit.windows.every(w=>!w.menuVisible));assert.ok(audit.windowOptions.every(w=>w.icon.endsWith('video-studio.ico')));
    pass('menu removed and own Windows icon',{menuRemoved:audit.menuRemoved,windows:audit.windows,options:audit.windowOptions});
    await capture('fast-task-preview.png');
    await click('素材库','.stage1-navigation button');await ui.waitFor(()=>!!document.querySelector('.library-tabs'));
    await click('封面','.library-tabs button');await ui.waitFor(()=>!!document.querySelector('.library-card'));
    await ui.evaluate(()=>{const n=document.querySelector('.library-card button[aria-label*="编辑"]');if(!n)throw Error('No cover edit action');n.click();});
    await ui.waitFor(()=>!!document.querySelector('.editor-tabs'));await click('蒙版与 IP','.editor-tabs button');
    await ui.click('#cover-mask-mode');
    await ui.waitFor(()=>[...document.querySelectorAll('.el-select-dropdown__item')].some(n=>n.getClientRects().length&&n.textContent.includes('无蒙版')));
    await pause(250);await frames();
    // capturePage also flushes the hidden Chromium compositor's enter animation.
    await capture('cover-mask-menu.png');
    await ui.waitFor(()=>[...document.querySelectorAll('.el-select-dropdown__item')].filter(n=>n.getClientRects().length).every(n=>n.getBoundingClientRect().height>20));
    const overlay=await ui.evaluate(()=>{
      const options=[...document.querySelectorAll('.el-select-dropdown__item')].filter(n=>n.getClientRects().length), popper=options[0].closest('.el-popper');
      return {z:getComputedStyle(popper).zIndex,body:document.body.contains(popper)&&!popper.closest('#app'),parent:popper.parentElement.id,options:options.map(n=>{const r=n.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {text:n.textContent.trim(),rect:r.toJSON(),hit:hit?.className,unobscured:n.contains(hit)};})};
    });
    report.overlay=overlay;
    assert.equal(overlay.body,true);assert.ok(overlay.options.every(x=>x.unobscured));
    assert.deepEqual(overlay.options.filter(x=>!x.text.includes('旧配置')).map(x=>x.text),['无蒙版','底部深色渐变（推荐）','居中 / 四周暗角','全屏纯色','背景图片']);
    pass('cover dropdown options are above opacity slider',overlay);
    await click('底部深色渐变（推荐）','.el-select-dropdown__item');await frames();await capture('cover-mask-preview.png');
    const final=await ui.assertIsolation();assert.deepEqual(final.errors,[]);report.audit=final;
    assert.deepEqual(await fingerprint(),built,'tested build remains unchanged');
  } finally {
    report.exit=await ui.close();assert.ok(!report.exit?.forced,'owned hidden window exits normally');
    await fs.writeFile(path.join(ui.root,'ui-mask-open-report.json'),JSON.stringify(report,null,2));console.log('REPORT',path.join(ui.root,'ui-mask-open-report.json'));
  }
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={main};
