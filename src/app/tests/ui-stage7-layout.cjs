'use strict';
// Independent reachability inspection, including locally scrolled parameters.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {startElectronUiHarness}=require('./helpers/electron-ui-harness.cjs');
async function main(){
 const sourceRoot=path.resolve(process.argv[2]),archive=path.join(sourceRoot,'archive');let source;
 for(const name of await fs.readdir(archive)){try{const folder=path.join(archive,name),meta=JSON.parse(await fs.readFile(path.join(folder,'meta.json'),'utf8'));if(meta.status==='completed'&&meta.project?.stages.length===4&&meta.report?.fps===30)source={folder,id:meta.id};}catch{}}
 assert.ok(source,'current 4-stage/30fps regression archive required');
 const root=path.join(__dirname,'.cache','stage7',randomUUID()),ui=await startElectronUiHarness({root,width:1536,height:900});
 const report={root,source,layouts:[],screenshots:[],started:new Date().toISOString()};
 const shot=async name=>report.screenshots.push(await ui.screenshot(name+'.png'));
 try{
  await ui.waitFor(()=>!!document.querySelector('.home-refresh:not(:disabled)'));const settings=await ui.evaluate(()=>window.studio.getWorkspaceSettings());await fs.cp(source.folder,path.join(settings.archiveRoot,source.id),{recursive:true,errorOnExist:true});
  for(let i=0;i<2;i++){const id='2026-12-03T23-59-5'+i+'-999Z-'+randomUUID().slice(0,8),folder=path.join(settings.archiveRoot,id);await fs.cp(source.folder,folder,{recursive:true,errorOnExist:true});const file=path.join(folder,'meta.json'),meta=JSON.parse(await fs.readFile(file,'utf8'));meta.id=id;meta.name='三任务卡片回归 '+(i+1);await fs.writeFile(file,JSON.stringify(meta));}
  await ui.click('.home-refresh');await ui.waitFor(()=>document.querySelectorAll('.home-task-card').length===3);const home=await ui.evaluate(()=>{const r=n=>n.getBoundingClientRect().toJSON();return{width:innerWidth,height:innerHeight,grid:r(document.querySelector('.home-task-grid')),pager:r(document.querySelector('.home-pagination')),cards:[...document.querySelectorAll('.home-task-card')].map(r)};});assert.ok(home.cards.every(c=>c.height<=home.grid.height/2+1),'3 tasks retain a normal half-grid row');assert.ok(Math.abs(home.pager.bottom-(home.height-24))<=1,'pager remains 24px from bottom');report.home=home;await shot('stage7-three-task-home');
  await ui.waitFor(`!!document.querySelector('[data-task-id="${source.id}"] [aria-label^="打开任务"]:not(:disabled)')`);await ui.click(`[data-task-id="${source.id}"] [aria-label^="打开任务"]`);await ui.waitFor(()=>[...document.querySelectorAll('.stage3-read-only button')].some(n=>!n.disabled&&n.innerText.trim()==='继续编辑'));await ui.clickByText('继续编辑',{selector:'.stage3-read-only button'});await ui.waitFor(()=>!!document.querySelector('.stage3-result [aria-label="继续编辑"]:not(:disabled)'),{timeoutMs:120000,message:'explicit restoration of four archived sources and narration artifacts'});await ui.click('[aria-label="继续编辑"]');await ui.waitFor(()=>!!document.querySelector('.stage5-editor'));
  for(const [name,w,h,z]of [['minimum',840,650,1],['dpi150',1536,900,1.5]]){
   await ui.zoom(1);await ui.resize(w,h);await ui.zoom(z);await ui.waitFor(`Math.abs(innerWidth-${w/z})<2&&Math.abs(innerHeight-${h/z})<2`);
   await ui.evaluate(()=>document.querySelectorAll('.stage5-panel-scroll').forEach(n=>n.scrollTop=0));await shot('stage7-reachable-'+name+'-top');
   const reachable=await ui.evaluate(()=>{
    const rows=[];for(const panel of document.querySelectorAll('.stage5-panel-scroll')){
     for(const control of panel.querySelectorAll('.stage5-field,.stage6-gain,.stage5-style-tiles,.stage5-switch-row')){
      control.scrollIntoView({block:'nearest'});const clip=panel.getBoundingClientRect(),rect=control.getBoundingClientRect();rows.push({text:control.innerText,clientHeight:panel.clientHeight,scrollTop:panel.scrollTop,visibleHeight:Math.max(0,Math.min(rect.bottom,clip.bottom)-Math.max(rect.top,clip.top)),height:rect.height});
     }
    }return rows;
   });
   assert.ok(reachable.length>=14,name+' all fields discovered');assert.ok(reachable.every(n=>n.visibleHeight>=Math.min(n.height-1,30)),name+' every field can enter its local viewport');assert.ok(reachable.some(n=>n.text.includes('背景音乐')));assert.ok(reachable.some(n=>n.text.includes('标签')));assert.ok(reachable.some(n=>n.text.includes('画幅')));assert.ok(reachable.some(n=>n.scrollTop>0),name+' actual scroll occurred');
   const music=await ui.evaluate(()=>{const n=document.querySelector('[aria-label="背景音乐音量"]'),p=n.closest('.stage5-panel-scroll');n.scrollIntoView({block:'nearest'});const r=n.getBoundingClientRect(),c=p.getBoundingClientRect();return{rect:r.toJSON(),clip:c.toJSON(),visible:Math.min(r.bottom,c.bottom)-Math.max(r.top,c.top)};});assert.ok(music.visible>=Math.min(music.rect.height-1,16),name+' BGM slider reachable');await shot('stage7-reachable-'+name+'-music-and-labels');
   const geometry=await ui.evaluate(()=>({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight}));assert.ok(geometry.scrollWidth<=geometry.width+1&&geometry.scrollHeight<=geometry.height+1);report.layouts.push({name,reachable,music,geometry});
  }
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.equal(report.audit.backendCalls.filter(n=>n.kind==='narration').length,0);report.passed=true;
 }catch(error){report.error=error.stack;report.body=await ui.evaluate(()=>document.body.innerText).catch(()=>null);report.audit=await ui.audit().catch(()=>null);await shot('stage7-layout-failure').catch(()=>{});throw error;}
 finally{report.exit=await ui.close();report.finished=new Date().toISOString();await fs.writeFile(path.join(root,'ui-stage7-layout-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root,passed:!!report.passed,error:report.error,exit:report.exit}));}
 assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
async function inspectHome(root){
 const ui=await startElectronUiHarness({root:path.resolve(root),width:1536,height:900}),report={root:ui.root,mode:'existing-private-profile-home',started:new Date().toISOString()};
 try{await ui.zoom(1);await ui.resize(1536,900);await ui.waitFor(()=>innerWidth===1536&&innerHeight===900);await ui.waitFor(()=>document.querySelectorAll('.home-task-card').length===3);await ui.waitFor(()=>document.querySelectorAll('.home-task-cover img').length===3&&[...document.querySelectorAll('.home-task-cover img')].every(n=>n.complete&&n.naturalWidth>0),{timeoutMs:90000,message:'three actual local thumbnail images'});report.geometry=await ui.evaluate(()=>{const r=n=>n.getBoundingClientRect().toJSON();return{height:innerHeight,grid:r(document.querySelector('.home-task-grid')),pager:r(document.querySelector('.home-pagination')),cards:[...document.querySelectorAll('.home-task-card')].map(r)};});assert.ok(report.geometry.cards.every(c=>c.height<=report.geometry.grid.height/2+1));assert.ok(Math.abs(report.geometry.pager.bottom-(report.geometry.height-24))<=1);report.screenshot=await ui.screenshot('stage7-three-task-home-loaded.png');report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);report.passed=true;}
 catch(error){report.error=error.stack;throw error;}
 finally{report.exit=await ui.close();await fs.writeFile(path.join(ui.root,'ui-stage7-home-inspection-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({root:ui.root,passed:!!report.passed,error:report.error,exit:report.exit}));}
 assert.equal(report.exit.code,0);assert.ok(!report.exit.forced);
}
if(require.main===module)(process.argv.includes('--home-only')?inspectHome(process.argv[2]):main()).catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={main,inspectHome};
