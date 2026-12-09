'use strict';
// Rasterize one approved vector master in an owned hidden Electron.
const fs=require('node:fs/promises'),path=require('node:path');
const root=path.resolve(__dirname,'..');
async function render(){
 const {app,BrowserWindow}=require('electron');app.disableHardwareAcceleration();await app.whenReady();
 const win=new BrowserWindow({show:false,width:256,height:256,frame:false,transparent:true,webPreferences:{offscreen:true,backgroundThrottling:false,sandbox:true,contextIsolation:true,nodeIntegration:false}});
 try{
  const svg=await fs.readFile(path.join(root,'src/assets/chengying-icon.svg'),'utf8'),sizes=[16,24,32,48,64,128,256],images=[];
  for(const size of sizes){
   win.setContentSize(size,size);
   await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(`<style>html,body{margin:0;width:100%;height:100%;overflow:hidden}svg{width:100%;height:100%;display:block}</style>${svg}`));
   await win.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
   const capture=await win.webContents.capturePage({x:0,y:0,width:size,height:size});images.push(capture.resize({width:size,height:size}).toPNG());
  }
  const output=path.join(root,'desktop/assets/icons');await fs.mkdir(output,{recursive:true});
  const header=Buffer.alloc(6+16*sizes.length);header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);let offset=header.length;
  for(let i=0;i<sizes.length;i++){const at=6+16*i;header[at]=sizes[i]===256?0:sizes[i];header[at+1]=header[at];header.writeUInt16LE(1,at+4);header.writeUInt16LE(32,at+6);header.writeUInt32LE(images[i].length,at+8);header.writeUInt32LE(offset,at+12);offset+=images[i].length;}
  await fs.writeFile(path.join(output,'video-studio.ico'),Buffer.concat([header,...images]));await fs.writeFile(path.join(output,'video-studio.png'),images.at(-1));
  console.log('Rendered 成映 SVG: '+sizes.join(', ')+'px.');
 }finally{win.destroy();app.quit();}
}
if(process.versions.electron)render().catch(error=>{console.error(error);require('electron').app.exit(1);});
else{
 const {spawnSync}=require('node:child_process'),{randomUUID}=require('node:crypto');const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
 const result=spawnSync(env.STUDIO_ICON_ELECTRON||require('electron'),[__filename,'--user-data-dir='+path.join(root,'tests/.cache/stage7/icon-'+randomUUID())],{cwd:root,env,windowsHide:true,stdio:'inherit'});
 if(result.error)throw result.error;process.exitCode=result.status??1;
}
