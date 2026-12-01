const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {fork}=require('node:child_process');
const {once}=require('node:events');
const {templateDefaults}=require('../desktop/material-library.cjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function worker(root){
 const child=fork(path.join(__dirname,'fixtures/tts-reference-worker.cjs'),[root],{windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
 const pending=new Map(),events=new Map(),exit=once(child,'exit');exit.catch(()=>{});let sequence=0;
 const event=(name,id='')=>new Promise(resolve=>events.set(name+id,resolve));
 const ready=event('ready');
 child.once('exit',()=>{for(const request of pending.values()){clearTimeout(request.timer);request.reject(new Error('Owned worker exited'));}pending.clear();});
 child.on('message',message=>{
  if(message.event){const key=message.event+(message.event==='started'?message.id:'');events.get(key)?.();events.delete(key);return;}
  const request=pending.get(message.id);if(!request)return;pending.delete(message.id);clearTimeout(request.timer);message.error?request.reject(new Error(message.error)):request.resolve(message.value);
 });
 function request(input){const work=new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>reject(new Error('Owned worker request timeout')),15000);pending.set(id,{resolve,reject,timer});child.send({...input,id});});work.catch(()=>{});return work;}
 let startupTimer;
 try{await Promise.race([ready,exit.then(()=>{throw new Error('Owned worker exited before ready');}),new Promise((_,reject)=>{startupTimer=setTimeout(()=>reject(new Error('Owned worker startup timeout')),10000);})]);}
 catch(error){child.kill();await exit.catch(()=>{});throw error;}finally{clearTimeout(startupTimer);}
 return{event,call:(channel,...args)=>request({channel,args}),pause:type=>request({op:'pause',type}),resume:()=>request({op:'resume'}),async close(){if(child.exitCode!==null||child.signalCode!==null)return;const timer=setTimeout(()=>child.kill(),2000);try{await request({op:'close'});}finally{await exit;clearTimeout(timer);}}};
}
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'studio-tts-references-'));
 const workers=[];t.after(async()=>{await Promise.all(workers.map(item=>item.close()));await fs.rm(root,{recursive:true,force:true});});
 const a=await worker(root);workers.push(a);const b=await worker(root);workers.push(b);
 return{root,a,b};
}
const connectionInput=name=>({name,baseUrl:'https://api.example.com/v1',keyAction:'keep'});
const voice=id=>({provider:'connection',connectionId:id,voice:'speaker-id',rate:1});
test('大小写UUID使用相同连接，引用保护不被大写删除绕过',async t=>{
 const {a,b}=await fixture(t),connection=(await a.call('tts-save-connection',connectionInput('被引用连接'))).item;
 const preset=await a.call('library-save-config',{type:'voice',name:'引用预设',settings:voice(connection.id.toUpperCase())});
 assert.ok(preset.id,preset.error);assert.equal(preset.settings.connectionId,connection.id);
 assert.equal((await b.call('tts-delete-connection',{id:connection.id.toUpperCase(),expectedRevision:1})).code,'CONNECTION_IN_USE');
 assert.equal((await b.call('tts-list-connections')).items.length,1);
});
test('两个实际Node进程在连接校验与配音/模板保存期间不能交叉删除',async t=>{
 const {a,b}=await fixture(t);
 for(const type of ['saveConfig','saveTemplate']){
  const connection=(await a.call('tts-save-connection',connectionInput(type))).item;
  await a.pause(type);const paused=a.event('paused');
  const settings=templateDefaults();settings.voice=voice(connection.id);
  const pendingSave=type==='saveConfig'?a.call('library-save-config',{type:'voice',name:type,settings:voice(connection.id)}):a.call('library-save-template',{name:type,settings});
  await paused;const pendingDelete=b.call('tts-delete-connection',{id:connection.id,expectedRevision:1});
  assert.equal(await Promise.race([pendingDelete.then(()=>true),delay(150).then(()=>false)]),false,'删除应等待保存的跨进程边界');
  await a.resume();const saved=await pendingSave,removed=await pendingDelete;
  assert.ok(type==='saveConfig'?saved.id:saved.item?.id,saved.error);assert.equal(removed.code,'CONNECTION_IN_USE');
  assert.ok((await b.call('tts-list-connections')).items.some(item=>item.id===connection.id));
 }
});
