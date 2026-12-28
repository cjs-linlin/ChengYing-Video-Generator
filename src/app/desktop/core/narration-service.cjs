const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { canonicalNarrationRequest, narrationKey, requestKey } = require('./project-model.cjs');
const { runBackend, throwIfAborted, notify } = require('./backend-runner.cjs');
const { ordinaryDirectory, samePath } = require('./workspace-settings.cjs');
const { hashFile } = require('./asset-integrity.cjs');
const { performance } = require('node:perf_hooks');
const { withTiming, timed } = require('./performance-timing.cjs');
const HASH = /^[a-f0-9]{64}$/;
const invalid = () => Object.assign(new Error('配音缓存不完整或校验失败。'), { code:'INVALID_NARRATION_CACHE' });
const names = { raw:'raw.mp3',pcm:'voice.wav',events:'events.json',manifest:'manifest.json' };
async function readJson(file, limit) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || !stat.size || stat.size > limit || !samePath(file, await fs.realpath(file))) throw invalid();
  return JSON.parse(await fs.readFile(file,'utf8'));
}
async function wavSamples(file) {
  const handle=await fs.open(file,'r');
  try {
    const size=(await handle.stat()).size, header=Buffer.alloc(12);await handle.read(header,0,12,0);
    if(header.toString('ascii',0,4)!=='RIFF'||header.toString('ascii',8,12)!=='WAVE'||header.readUInt32LE(4)+8!==size) throw invalid();
    let offset=12,format=false,count=null;
    while(offset+8<=size){
      const chunk=Buffer.alloc(8);await handle.read(chunk,0,8,offset);const type=chunk.toString('ascii',0,4),length=chunk.readUInt32LE(4);offset+=8;
      if(offset+length>size) throw invalid();
      if(type==='fmt '){const fmt=Buffer.alloc(16);if(length<16)throw invalid();await handle.read(fmt,0,16,offset);if(fmt.readUInt16LE(0)!==1||fmt.readUInt16LE(2)!==1||fmt.readUInt32LE(4)!==48000||fmt.readUInt32LE(8)!==96000||fmt.readUInt16LE(12)!==2||fmt.readUInt16LE(14)!==16)throw invalid();format=true;}
      if(type==='data'){if(count!==null||length%2)throw invalid();count=length/2;}
      offset+=length+(length%2);
    }
    if(!format||!Number.isSafeInteger(count)||count<1)throw invalid();return count;
  } finally {await handle.close();}
}
async function wavFacts(file) {
  const handle=await fs.open(file,'r');
  try {
    const size=(await handle.stat()).size, hash=createHash('sha256');
    const readAt=async(length,position)=>{
      const buffer=Buffer.allocUnsafe(length);
      let offset=0;
      while(offset<length){
        const {bytesRead}=await handle.read(buffer,offset,length-offset,position+offset);
        if(!bytesRead) throw invalid();
        offset+=bytesRead;
      }
      hash.update(buffer);return buffer;
    };
    const header=await readAt(12,0);
    if(header.toString('ascii',0,4)!=='RIFF'||header.toString('ascii',8,12)!=='WAVE'||header.readUInt32LE(4)+8!==size) throw invalid();
    let offset=12,format=false,count=null;
    const digestRange=async(start,length)=>{
      let left=length, cursor=start;
      while(left){const take=Math.min(left,512*1024);await readAt(take,cursor);cursor+=take;left-=take;}
    };
    while(offset+8<=size){
      const chunk=await readAt(8,offset);const type=chunk.toString('ascii',0,4),length=chunk.readUInt32LE(4);offset+=8;
      if(offset+length>size) throw invalid();
      if(type==='fmt '){
        if(length<16||format) throw invalid();
        const fmt=await readAt(16,offset);
        if(fmt.readUInt16LE(0)!==1||fmt.readUInt16LE(2)!==1||fmt.readUInt32LE(4)!==48000||fmt.readUInt32LE(8)!==96000||fmt.readUInt16LE(12)!==2||fmt.readUInt16LE(14)!==16)throw invalid();
        if(length>16) await digestRange(offset+16,length-16);
        format=true;
      } else if(type==='data'){
        if(count!==null||length%2)throw invalid();
        count=length/2;
        await digestRange(offset,length);
      } else await digestRange(offset,length);
      offset+=length+(length%2);
      if(offset>size) throw invalid();
      if(length%2) await readAt(1,offset-1);
    }
    if(offset<size) await digestRange(offset,size-offset);
    if(!format||!Number.isSafeInteger(count)||count<1)throw invalid();
    return {samples:count,sha256:hash.digest('hex')};
  } finally {await handle.close();}
}
function validateEvents(events,request,count) {
  if(request.provider==='siliconflow') {
    if(events?.version!==1||events.sampleRate!==48000||events.sampleCount!==count||events.text!==request.text||events.timingSource!=='sentence-synthesis'||!Array.isArray(events.rawEvents)||events.rawEvents.length||!Array.isArray(events.words)||events.words.length||!Array.isArray(events.sentences)||!events.sentences.length||!Array.isArray(events.cues)||!Array.isArray(events.splitPoints))throw invalid();
    const parts=[];let cursor=0;
    for(const match of request.text.matchAll(/[。！？!?；;\n]+[”’"'）)》]*\s*/gu)){parts.push(request.text.slice(cursor,match.index+match[0].length));cursor=match.index+match[0].length;}
    if(cursor<request.text.length)parts.push(request.text.slice(cursor));
    if(parts.length!==events.sentences.length)throw invalid();
    let char=0,sample=0;const cues=[],splits=[];
    for(let i=0;i<parts.length;i++){
      const row=events.sentences[i],text=parts[i],end=char+text.length;
      if(!row||Object.keys(row).sort().join(',')!=='charEnd,charStart,endSample,startSample,text'||row.text!==text||!text.trim()||![row.charStart,row.charEnd,row.startSample,row.endSample].every(Number.isSafeInteger)||row.charStart!==char||row.charEnd!==end||row.startSample!==sample||row.endSample<=sample||row.endSample>count)throw invalid();
      cues.push({text,startSample:sample,endSample:row.endSample});char=end;sample=row.endSample;
      if(i+1<parts.length)splits.push({charIndex:char,sample});
    }
    if(sample!==count||JSON.stringify(cues)!==JSON.stringify(events.cues)||JSON.stringify(splits)!==JSON.stringify(events.splitPoints))throw invalid();
    return;
  }
  if(events?.version!==1||events.sampleRate!==48000||events.sampleCount!==count||events.text!==request.text||!Array.isArray(events.rawEvents)||!events.rawEvents.length||!Array.isArray(events.words)||!events.words.length||!Array.isArray(events.cues)||!events.cues.length||!Array.isArray(events.splitPoints))throw invalid();
  for(const raw of events.rawEvents) if(!['WordBoundary','SentenceBoundary'].includes(raw.type)||typeof raw.text!=='string'||!Number.isFinite(raw.offset)||raw.offset<0||!Number.isFinite(raw.duration)||raw.duration<=0)throw invalid();
  for(const list of [events.words,events.cues]){
    let end=0;
    for(const event of list){if(typeof event.text!=='string'||!event.text.trim()||!Number.isSafeInteger(event.startSample)||!Number.isSafeInteger(event.endSample)||event.startSample<end||event.endSample<=event.startSample||event.endSample>count)throw invalid();end=event.endSample;}
  }
  let charEnd=0;
  const ignorable=/^[\s，。！？；：、,.!?;:“”‘’"'（）()《》—…\-]*$/u;
  for(const word of events.words){
    if(!Number.isSafeInteger(word.charStart)||!Number.isSafeInteger(word.charEnd)||word.charStart<charEnd||word.charEnd<=word.charStart||word.charEnd>request.text.length||request.text.slice(word.charStart,word.charEnd)!==word.text||!ignorable.test(request.text.slice(charEnd,word.charStart)))throw invalid();charEnd=word.charEnd;
  }
  if(!ignorable.test(request.text.slice(charEnd)))throw invalid();
  let lastChar=0,lastSample=0;
  for(const point of events.splitPoints){
    if(!Number.isSafeInteger(point.charIndex)||!Number.isSafeInteger(point.sample)||point.charIndex<=lastChar||point.charIndex>=request.text.length||point.sample<=lastSample||point.sample>=count||!/[。！？!?；;\n][\s”’"'）)》]*$/u.test(request.text.slice(0,point.charIndex)))throw invalid();
    lastChar=point.charIndex;lastSample=point.sample;
  }
}
async function validateArtifact({ key,rawPath,pcmPath,eventsPath,manifestPath }, expectedRequest) {
  return timed('tts.cache.validate', { key:typeof key==='string'?key.slice(0,16):undefined }, () => validateArtifactChecked({key,rawPath,pcmPath,eventsPath,manifestPath},expectedRequest));
}
async function validateArtifactChecked({ key,rawPath,pcmPath,eventsPath,manifestPath }, expectedRequest) {
  if(!HASH.test(key))throw invalid();
  for(const file of [rawPath,pcmPath,eventsPath,manifestPath]){
    if(typeof file!=='string'||!path.isAbsolute(file))throw invalid();await ordinaryDirectory(fs,path.dirname(file));
  }
  const manifest=await readJson(manifestPath,2*1024*1024), request=manifest.request;
  if(manifest.version!==1||manifest.key!==key||request?.version!==1||!['edge','siliconflow'].includes(request.provider)||request.providerVersion!==1||request.eventVersion!==1||request.sampleRate!==48000||request.channels!==1||request.sampleFormat!=='s16le'||!Number.isInteger(request.ratePercent)||request.ratePercent< -25||request.ratePercent>1500||!Number.isSafeInteger(manifest.sampleCount)||manifest.sampleCount<1||manifest.sampleRate!==48000||manifest.channels!==1||manifest.sampleFormat!=='s16le')throw invalid();
  const tts=request.provider==='edge'?{provider:'edge',...(request.pitchHz?{pitch:request.pitchHz}:{})}:{provider:'connection',connectionId:request.connectionId,connectionRevision:request.connectionRevision,model:request.model};
  const canonical=canonicalNarrationRequest({text:request.text,voice:request.voice,rate:1+request.ratePercent/100,tts});
  if(JSON.stringify(canonical)!==JSON.stringify(request)||requestKey(request)!==key||expectedRequest&&JSON.stringify(request)!==JSON.stringify(expectedRequest))throw invalid();
  for(const [role,file]of Object.entries({raw:rawPath,pcm:pcmPath,events:eventsPath})){
    const fact=manifest.files?.[role],stat=await fs.lstat(file);
    if(!fact||!Number.isSafeInteger(fact.size)||fact.size<1||!HASH.test(fact.sha256)||!stat.isFile()||stat.isSymbolicLink()||stat.size!==fact.size||!samePath(file,await fs.realpath(file))||await hashFile(file)!==fact.sha256)throw invalid();
  }
  if(await wavSamples(pcmPath)!==manifest.sampleCount)throw invalid();
  const events=await readJson(eventsPath,16*1024*1024);validateEvents(events,request,manifest.sampleCount);
  return {key,rawPath,pcmPath,eventsPath,manifestPath,sampleRate:48000,sampleCount:manifest.sampleCount,text:request.text,splitPoints:events.splitPoints,cues:events.cues,hashes:Object.fromEntries(['raw','pcm','events'].map(role=>[role,manifest.files[role].sha256])),cacheHit:true};
}
function createNarrationService({userDataDir,runtime,runner=runBackend,resolveConnection}) {
  const root=path.resolve(userDataDir,'narration-cache'),controllers=new Set(),holds=new Map(),lookups=new Set();let tail=Promise.resolve(),closed=false;
  const paths=(folder,key)=>({key,...Object.fromEntries(Object.entries(names).map(([role,name])=>[role+'Path',path.join(folder,name)]))});
  async function ensureRoot(){await fs.mkdir(root,{recursive:true});await ordinaryDirectory(fs,root);}
  async function resolve(key){
    if(!HASH.test(key))return null;
    try{await ordinaryDirectory(fs,root);const folder=path.join(root,key);await ordinaryDirectory(fs,folder);return await validateArtifact(paths(folder,key));}catch{return null;}
  }
  function prepareQueued(input,{signal,onProgress}={},timingDetails={},initiallyChecked=false) {
    const queuedAt=performance.now();
    if(closed)return Promise.reject(new Error('配音服务已关闭。'));
    let request,key;
    try{request=canonicalNarrationRequest(input);key=requestKey(request);if(!initiallyChecked)throwIfAborted(signal);}catch(error){return Promise.reject(error);}
    const controller=new AbortController(),abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();controllers.add(controller);
    notify(onProgress,{status:'queued',key});
    const work=tail.then(async()=>{
      timingDetails.queueMs=+(performance.now()-queuedAt).toFixed(3);
      let temporary, commitLock;
      try{
        throwIfAborted(controller.signal);
        let privatePayload={};
        if(request.provider==='siliconflow'){
          const connection=await resolveConnection?.(request.connectionId);
          if(!connection||connection.provider!=='siliconflow'||typeof connection.apiKey!=='string'||!connection.apiKey||typeof connection.baseUrl!=='string')throw Object.assign(new Error('请选择已配置密钥的 SiliconFlow 连接。'),{code:'CONNECTION_UNAVAILABLE'});
          if(connection.revision!==request.connectionRevision)throw Object.assign(new Error('配音连接已更新，请重新选择连接后重试。'),{code:'REVISION_CONFLICT'});
          privatePayload={providerConfig:{baseUrl:connection.baseUrl},credentials:{apiKey:connection.apiKey}};
        }
        await ensureRoot();const hit=await resolve(key);if(hit){throwIfAborted(controller.signal);return hit;}
        temporary=path.join(root,'.prepare-'+randomUUID());await fs.mkdir(temporary);await ordinaryDirectory(fs,temporary);
        notify(onProgress,{status:'preparing',key});
        await runner(runtime.backend('narration',['--output',temporary]),{input:{version:1,key,request,...privatePayload},signal:controller.signal,onProgress:message=>notify(onProgress,{status:'preparing',key,message}),timeoutMs:180000});
        throwIfAborted(controller.signal);await validateArtifact(paths(temporary,key),request);
        // Serialize only the atomic commit across app processes. A crashed writer
        // is reported as busy; never guess ownership or remove another lock.
        const lock=path.join(root,'.commit-'+key),deadline=Date.now()+10000;
        for(;;){
          throwIfAborted(controller.signal);
          try{await fs.mkdir(lock);commitLock=lock;break;}
          catch(error){
            if(error.code!=='EEXIST')throw error;
            const hit=await resolve(key);if(hit)return hit;
            if(Date.now()>=deadline)throw Object.assign(new Error('另一工作台正在提交此段配音，请稍后重试。'),{code:'NARRATION_CACHE_BUSY'});
            await new Promise(done=>setTimeout(done,25));
          }
        }
        await ordinaryDirectory(fs,commitLock);
        const existing=await resolve(key);if(existing)return existing;
        const target=path.join(root,key);
        try{
          const stat=await fs.lstat(target);
          if(stat.isSymbolicLink()||!stat.isDirectory())throw invalid();
          await ordinaryDirectory(fs,target);
          const bad=path.join(root,'.bad-'+randomUUID());await fs.rename(target,bad);await fs.rm(bad,{recursive:true,force:true});
        }catch(error){if(error.code!=='ENOENT')throw error;}
        throwIfAborted(controller.signal);
        try{await fs.rename(temporary,target);temporary=null;}
        catch(error){const concurrent=await resolve(key);if(concurrent)return concurrent;throw error;}
        const artifact=await resolve(key);if(!artifact)throw invalid();return {...artifact,cacheHit:false};
      }finally{
        if(commitLock){await ordinaryDirectory(fs,commitLock);await fs.rmdir(commitLock);}
        if(temporary){await ordinaryDirectory(fs,root);await ordinaryDirectory(fs,temporary);await fs.rm(temporary,{recursive:true,force:true});}
      }
    });
    tail=work.catch(()=>{});
    return work.finally(()=>{controllers.delete(controller);signal?.removeEventListener('abort',abort);});
  }
  // A verified hit must not sit behind an unrelated slow provider request.
  // Misses still enter the established serial writer/commit/cancellation path.
  function prepare(input,options={},timingDetails={}) {
    if(closed)return Promise.reject(new Error('配音服务已关闭。'));
    const controller=new AbortController(),relay=()=>controller.abort();options.signal?.addEventListener('abort',relay,{once:true});if(options.signal?.aborted)relay();controllers.add(controller);
    const work=(async()=>{
      const request=canonicalNarrationRequest(input),key=requestKey(request);throwIfAborted(controller.signal);
      // A disk hit cannot bypass revoked credentials or a connection revision.
      if(request.provider==='siliconflow'){
        const connection=await resolveConnection?.(request.connectionId);
        if(!connection||connection.provider!=='siliconflow'||typeof connection.apiKey!=='string'||!connection.apiKey||typeof connection.baseUrl!=='string')throw Object.assign(new Error('请选择已配置密钥的 SiliconFlow 连接。'),{code:'CONNECTION_UNAVAILABLE'});
        if(connection.revision!==request.connectionRevision)throw Object.assign(new Error('配音连接已更新，请重新选择连接后重试。'),{code:'REVISION_CONFLICT'});
      }
      const hit=await resolve(key);
      if(hit){throwIfAborted(controller.signal);timingDetails.queueMs=0;return hit;}
      return prepareQueued(input,{...options,signal:controller.signal},timingDetails,true);
    })();
    lookups.add(work);
    return work.finally(()=>{lookups.delete(work);controllers.delete(controller);options.signal?.removeEventListener('abort',relay);});
  }
  function hold(keys){const unique=[...new Set(keys)];for(const key of unique){if(!HASH.test(key))throw invalid();holds.set(key,(holds.get(key)||0)+1);}let released=false;return()=>{if(released)return;released=true;for(const key of unique){const remaining=holds.get(key)-1;if(remaining)holds.set(key,remaining);else holds.delete(key);}};}
  async function close(){closed=true;for(const controller of controllers)controller.abort();await Promise.allSettled([...lookups]);await tail;}
  function prepareTimed(input,options){
    const details={};
    return withTiming(userDataDir,'tts.prepare',details,async()=>{
      const result=await prepare(input,options,details);
      Object.assign(details,{key:result.key.slice(0,16),cacheHit:result.cacheHit,sampleCount:result.sampleCount});
      return result;
    });
  }
  return {keyFor:narrationKey,prepare:prepareTimed,resolve,hold,close};
}
module.exports={createNarrationService,validateArtifact,wavSamples,wavFacts};
