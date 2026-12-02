const path = require('node:path');
const Module = require('node:module');
const { createLibrary } = require('../../desktop/material-library.cjs');
const root = process.argv[2], handlers = new Map();
const dirs = { appData:path.join(root,'data'), documents:path.join(root,'docs'), temp:root };
let pauseType=null,resume;
const electron = { app:{isPackaged:false,getPath:key=>dirs[key],setPath:(key,value)=>{dirs[key]=value;},setAppUserModelId() {}, whenReady:()=>Promise.resolve(),on(){},quit(){}},Menu: { setApplicationMenu() {} }, BrowserWindow: class { loadFile() {} on() {} removeMenu() {} setMenuBarVisibility() {} },ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},protocol:{registerSchemesAsPrivileged(){},handle(){}},nativeImage:{},net:{},shell:{},dialog:{} };
const original=Module._load;
Module._load=function(request,...args){
  if(request==='electron')return electron;
  if(request==='./material-library.cjs')return{createLibrary(...options){
    const library=createLibrary(...options);
    for(const type of ['saveConfig','saveTemplate']){const method=library[type];library[type]=async input=>{
      if(pauseType===type){pauseType=null;const gate=new Promise(resolve=>{resume=resolve;});process.send({event:'paused'});await gate;}
      return method(input);
    };}
    return library;
  }};
  return original.call(this,request,...args);
};
try{require('../../desktop/main.cjs');}finally{Module._load=original;}
process.on('message',async message=>{
  if(message.op==='close'){process.send({id:message.id,value:true},()=>process.exit(0));return;}
  if(message.op==='pause'){pauseType=message.type;process.send({id:message.id,value:true});return;}
  if(message.op==='resume'){resume?.();resume=null;process.send({id:message.id,value:true});return;}
  process.send({event:'started',id:message.id});
  try{const value=await handlers.get(message.channel)({sender:{send(){}}},...(message.args||[]));process.send({id:message.id,value});}
  catch{process.send({id:message.id,error:'Owned reference fixture failed'});}
});
setImmediate(()=>process.send({event:'ready'}));
