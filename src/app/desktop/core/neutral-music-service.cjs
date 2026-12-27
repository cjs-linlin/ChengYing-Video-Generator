'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {requestKey}=require('./project-model.cjs');
const {ordinaryDirectory,samePath}=require('./workspace-settings.cjs');
const {hashFile}=require('./asset-integrity.cjs');
const {openPcmAsset}=require('./pcm-reader.cjs');
const {runBackend,throwIfAborted,abortError}=require('./backend-runner.cjs');
const HASH=/^[a-f0-9]{64}$/;
const fail=message=>Object.assign(new Error(message),{code:'INVALID_NEUTRAL_MUSIC'});
const fingerprint=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');
function createNeutralMusicService({userDataDir,runtime,runner=runBackend}){
 const root=path.resolve(userDataDir,'neutral-music-cache'),sources=new Map(),ready=new Map(),inflight=new Map(),holds=new Map();let closed=false;
 async function sourceFacts(source,expectedHash){
  if(typeof source!=='string'||!path.isAbsolute(source)||expectedHash!=null&&!HASH.test(expectedHash))throw fail('背景音乐引用无效。');
  await ordinaryDirectory(fs,path.dirname(source));const stat=await fs.lstat(source);
  if(!stat.isFile()||stat.isSymbolicLink()||!samePath(source,await fs.realpath(source)))throw fail('背景音乐不是有效普通文件。');
  const stamp=fingerprint(stat),memo=sources.get(source);
  if(memo?.stamp===stamp&&memo.expectedHash===expectedHash)return memo;
  const sha256=await hashFile(source);if(expectedHash&&sha256!==expectedHash)throw fail('背景音乐已变化，请重新选择。');
  if(fingerprint(await fs.lstat(source))!==stamp)throw fail('背景音乐在准备期间变化。');
  const fact={source,stamp,sha256,expectedHash};sources.set(source,fact);return fact;
 }
 async function checkedFile(file,count,hash){
  await ordinaryDirectory(fs,path.dirname(file));const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||!samePath(file,await fs.realpath(file)))throw fail('中性音乐缓存文件无效。');
  if(hash&&await hashFile(file)!==hash)throw fail('中性音乐缓存校验失败。');
  const pcm=await openPcmAsset(file,count);const sampleCount=pcm.sampleCount;await pcm.close();return {sampleCount,stamp:fingerprint(stat)};
 }
 async function lookup(key){
  const memo=ready.get(key);
  if(memo){try{if(fingerprint(await fs.lstat(memo.pcmPath))===memo.stamp)return memo;}catch{}ready.delete(key);}
  const folder=path.join(root,key);
  try{
   await ordinaryDirectory(fs,root);await ordinaryDirectory(fs,folder);const manifestPath=path.join(folder,'manifest.json'),stat=await fs.lstat(manifestPath);
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8192)throw fail('中性音乐缓存记录无效。');
   const manifest=JSON.parse(await fs.readFile(manifestPath,'utf8'));
   if(manifest.version!==1||manifest.key!==key||!HASH.test(manifest.sha256)||!Number.isSafeInteger(manifest.sampleCount)||manifest.sampleCount<1)throw fail('中性音乐缓存记录无效。');
   const pcmPath=path.join(folder,'music.wav'),facts=await checkedFile(pcmPath,manifest.sampleCount,manifest.sha256),artifact={key,pcmPath,...facts};ready.set(key,artifact);return artifact;
  }catch(error){if(['EACCES','EPERM'].includes(error.code))throw error;return null;}
 }
 async function convert(fact,speed,key,signal){
  throwIfAborted(signal);await fs.mkdir(root,{recursive:true});await ordinaryDirectory(fs,root);
  const temp=path.join(root,'.prepare-'+randomUUID());await fs.mkdir(temp);await ordinaryDirectory(fs,temp);
  try{
   const output=path.join(temp,'music.wav');
   await runner(runtime.backend('neutral-audio',['--output',output]),{input:{version:1,source:fact.source,speed},signal,timeoutMs:180000});throwIfAborted(signal);
   if(fingerprint(await fs.lstat(fact.source))!==fact.stamp)throw fail('背景音乐在准备期间变化。');
   const {sampleCount}=await checkedFile(output),sha256=await hashFile(output);
   await fs.writeFile(path.join(temp,'manifest.json'),JSON.stringify({version:1,key,sha256,sampleCount}),{flag:'wx'});throwIfAborted(signal);
   const existing=await lookup(key);if(existing)return existing;
   const target=path.join(root,key);
   try{await fs.rename(temp,target);}catch(error){
    if(!['EEXIST','ENOTEMPTY','EPERM'].includes(error.code))throw error;
    const hit=await lookup(key);if(hit)return hit;
    // Do not remove or replace a corrupt directory owned by another process.
    throw fail('中性音乐缓存正在提交或需要清理，请重试。');
   }
   const result=await lookup(key);if(!result)throw fail('中性音乐缓存提交失败。');return result;
  }finally{try{await ordinaryDirectory(fs,temp);await fs.rm(temp,{recursive:true,force:true});}catch(error){if(error.code!=='ENOENT')throw error;}}
 }
 function join(entry,signal){
  throwIfAborted(signal);entry.waiters++;
  return new Promise((resolve,reject)=>{
   let settled=false;
   const finish=(fn,value)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',cancel);entry.waiters--;if(!entry.settled&&!entry.waiters)entry.controller.abort();fn(value);};
   const cancel=()=>finish(reject,abortError());signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)return cancel();
   entry.promise.then(value=>finish(resolve,value),error=>finish(reject,error));
  });
 }
 async function prepare({source,sourceHash=null,speed=1},{signal,allowPrepare=false}={}){
  if(closed)throw fail('中性音乐服务已关闭。');throwIfAborted(signal);
  if(!Number.isFinite(speed)||speed<.5||speed>16)throw fail('背景音乐倍速无效。');
  const fact=await sourceFacts(source,sourceHash);throwIfAborted(signal);if(closed)throw fail('中性音乐服务已关闭。');
  const key=requestKey({version:1,source:fact.sha256,speed,sampleRate:48000,channels:1,format:'s16le',implementationVersion:1});
  if(speed===1){
   try{const facts=await checkedFile(source);throwIfAborted(signal);return {key,pcmPath:source,...facts,speedApplied:speed,cacheHit:true};}
   catch(error){if(error.code==='ABORT_ERR')throw error;/* Other source formats need neutral normalization. */}
  }
  const cached=await lookup(key);throwIfAborted(signal);if(closed)throw fail('中性音乐服务已关闭。');if(cached)return {...cached,speedApplied:speed,cacheHit:true};
  if(!allowPrepare)return {key,pending:true,speedApplied:speed};
  let entry=inflight.get(key);
  if(entry?.controller.signal.aborted){await entry.promise.catch(()=>{});throwIfAborted(signal);if(closed)throw fail('中性音乐服务已关闭。');entry=inflight.get(key);}
  if(!entry){entry={controller:new AbortController(),waiters:0,settled:false};entry.promise=convert(fact,speed,key,entry.controller.signal).finally(()=>{entry.settled=true;if(inflight.get(key)===entry)inflight.delete(key);});inflight.set(key,entry);}
  const result=await join(entry,signal);return {...result,speedApplied:speed,cacheHit:false};
 }
 function hold(key){holds.set(key,(holds.get(key)||0)+1);let done=false;return()=>{if(done)return;done=true;const count=holds.get(key)-1;if(count)holds.set(key,count);else holds.delete(key);};}
 async function close(){closed=true;for(const entry of inflight.values())entry.controller.abort();await Promise.allSettled([...inflight.values()].map(entry=>entry.promise));ready.clear();sources.clear();}
 return {prepare,hold,close};
}
module.exports={createNeutralMusicService};
