'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {randomUUID}=require('node:crypto');
const {UUID}=require('./project-model.cjs');
const {abortError}=require('./backend-runner.cjs');
// One owned, cancelable preview per renderer. Successful files live only until
// replacement, explicit release, window destruction, or orderly app shutdown.
function createLibraryMusicPreview({root,runtime,runner,resolveUrl,mediaUrl,revokeUrl}){
 const entries=new Map();let closed=false;
 async function cleanup(entry){if(entry.url){revokeUrl(entry.url);entry.url=null;}if(entry.file)await fs.unlink(entry.file).catch(error=>{if(error.code!=='ENOENT')throw error;});}
 async function release(owner,id){const entry=entries.get(owner);if(!entry||id&&entry.id!==id)return{ok:true};entries.delete(owner);entry.controller.abort();await entry.done.catch(()=>{});await cleanup(entry);return{ok:true};}
 async function prepare(request,owner){
  if(closed)throw abortError();
  if(!request||!UUID.test(request.id)||![[request.volume,0,5],[request.speed,.5,16],[request.fadeOut??1.5,0,5]].every(([v,a,b])=>Number.isFinite(v)&&v>=a&&v<=b))throw new Error('音乐试听参数无效。');
  const source=resolveUrl(request.url);if(!source)throw new Error('请重新选择音乐。');
  const previous=entries.get(owner),entry={id:request.id,controller:new AbortController(),file:path.join(root,randomUUID()+'.wav')};entries.set(owner,entry);
  if(previous)previous.controller.abort();
  entry.done=(async()=>{
   try{
    if(previous){await previous.done.catch(()=>{});await cleanup(previous);}
    if(entry.controller.signal.aborted)throw abortError();
    await fs.mkdir(root,{recursive:true});
    await runner(runtime.backend('voice',['music-preview','--stdin','--output',entry.file]),{signal:entry.controller.signal,timeoutMs:100000,input:{source,volume:request.volume,speed:request.speed,fadeOut:request.fadeOut??1.5}});
    if(entry.controller.signal.aborted||entries.get(owner)!==entry)throw abortError();
    entry.url=mediaUrl(entry.file);return{id:entry.id,url:entry.url};
   }catch(error){await cleanup(entry);if(entries.get(owner)===entry)entries.delete(owner);throw error;}
  })();
  return entry.done;
 }
 async function close(){closed=true;await Promise.all([...entries.keys()].map(owner=>release(owner)));}
 return{prepare,release,close};
}
module.exports={createLibraryMusicPreview};
