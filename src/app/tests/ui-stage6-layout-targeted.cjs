'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {startElectronUiHarness,appRoot}=require('./helpers/electron-ui-harness.cjs');
async function main(){
 const sourceRoot=path.join(appRoot,'tests/.cache/stage2/ui/4cf0da3c-36a2-41c5-a434-9200ad726944');
 const previous=JSON.parse(await fs.readFile(path.join(sourceRoot,'stage6-independent-report.json'),'utf8'));
 const ui=await startElectronUiHarness({width:1536,height:900}),report={root:ui.root,layouts:[],screenshots:[]};
 const shot=async name=>report.screenshots.push(await ui.screenshot(name));
 try{
  report.dist=await fs.readFile(path.join(appRoot,'dist/index.html'),'utf8');
  await ui.waitFor(()=>!!document.querySelector('.home-refresh:not(:disabled)'));const settings=await ui.evaluate(()=>window.studio.getWorkspaceSettings());await fs.cp(previous.task.folder,path.join(settings.archiveRoot,previous.task.id),{recursive:true,errorOnExist:true});await ui.click('.home-refresh');await ui.waitFor(`!!document.querySelector('[data-task-id="${previous.task.id}"] [aria-label^="打开任务"]:not(:disabled)')`);await ui.click(`[data-task-id="${previous.task.id}"] [aria-label^="打开任务"]`);await ui.waitFor(()=>[...document.querySelectorAll('.stage3-read-only button')].some(n=>!n.disabled&&n.innerText.trim()==='继续编辑'));await ui.clickByText('继续编辑',{selector:'.stage3-read-only button'});await ui.waitFor(()=>!!document.querySelector('.stage3-result [aria-label="继续编辑"]:not(:disabled)'));await ui.click('[aria-label="继续编辑"]');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
  for(const [name,w,h,z]of [['desktop',1536,900,1],['minimum',840,650,1],['dpi125',1536,900,1.25],['dpi150',1536,900,1.5]]){
   await ui.zoom(1);await ui.resize(w,h);await ui.zoom(z);await ui.waitFor(`Math.abs(innerWidth-${w/z})<2&&Math.abs(innerHeight-${h/z})<2`,{message:name+' actual zoom viewport'});
   const data=await ui.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect().toJSON(),scrolls=[...document.querySelectorAll('.stage5-panel-scroll')].map(n=>({parent:n.parentElement.className,clientHeight:n.clientHeight,scrollHeight:n.scrollHeight}));return {width:innerWidth,height:innerHeight,voice:r('.stage5-voice-panel'),right:r('.stage6-right-column'),timeline:r('.stage5-timeline'),globalOverflow:document.documentElement.scrollWidth>innerWidth+2||document.documentElement.scrollHeight>innerHeight+2,scrolls};});report.layouts.push({name,...data});assert.equal(data.globalOverflow,false,name+' global fits');assert.ok(Math.abs(data.voice.bottom-data.right.bottom)<2,name+' bottom alignment');assert.ok(data.scrolls.every(n=>n.clientHeight>=32),name+' all parameter viewports >=32px');
   await ui.evaluate(()=>document.querySelectorAll('.stage5-panel-scroll').forEach(n=>n.scrollTop=0));await shot('stage6-final-'+name+'-top.png');
   const reachable=await ui.evaluate(()=>{
    const rows=[];
    for(const panel of document.querySelectorAll('.stage5-panel-scroll')){
     const clip=panel.getBoundingClientRect();
     for(const control of panel.querySelectorAll('.stage5-field,.stage6-gain,.stage5-style-tiles,.stage5-switch-row')){
      control.scrollIntoView({block:'nearest'});const rect=control.getBoundingClientRect();rows.push({text:control.innerText,clientHeight:panel.clientHeight,visibleHeight:Math.max(0,Math.min(rect.bottom,clip.bottom)-Math.max(rect.top,clip.top)),height:rect.height});
     }
    }
    return rows;
   });data.reachable=reachable;assert.ok(reachable.length>=14,name+' all settings discovered');assert.ok(reachable.every(n=>n.visibleHeight>=Math.min(n.height-1,30)),name+' all controls can enter scroll viewport');await shot('stage6-final-'+name+'-scrolled.png');
  }
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.backendCalls.filter(n=>n.kind==='narration').length,0);report.passed=true;
 }catch(error){report.error=error.stack;try{report.body=await ui.evaluate(()=>document.body.innerText);report.audit=await ui.audit();await shot('stage6-final-layout-failure.png');}catch{}throw error;}
 finally{report.exit=await ui.close();await fs.writeFile(path.join(ui.root,'stage6-final-layout-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:ui.root,passed:!!report.passed,error:report.error,exit:report.exit}));}
}
if(require.main===module)main().catch(error=>{console.error(error.stack||error);process.exitCode=1;});
module.exports={main};
