'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {ordinaryDirectory,samePath}=require('./workspace-settings.cjs');
const {throwIfAborted}=require('./backend-runner.cjs');
const MAX_READ_SAMPLES=96000;
const invalid=()=>Object.assign(new Error('PCM资源格式或文件已改变。'),{code:'INVALID_PCM_ASSET'});
async function exact(handle,length,position){const bytes=Buffer.alloc(length);let read=0;while(read<length){const result=await handle.read(bytes,read,length-read,position+read);if(!result.bytesRead)throw invalid();read+=result.bytesRead;}return bytes;}
async function readPcmHeader(handle){
 const stat=await handle.stat(),head=await exact(handle,12,0);
 if(head.toString('ascii',0,4)!=='RIFF'||head.toString('ascii',8,12)!=='WAVE'||head.readUInt32LE(4)+8!==stat.size)throw invalid();
 let position=12,format=false,dataOffset=null,sampleCount=null;
 while(position+8<=stat.size){
  const chunk=await exact(handle,8,position),type=chunk.toString('ascii',0,4),length=chunk.readUInt32LE(4);position+=8;
  if(position+length>stat.size)throw invalid();
  if(type==='fmt '){const fmt=await exact(handle,16,position);if(format||length<16||fmt.readUInt16LE(0)!==1||fmt.readUInt16LE(2)!==1||fmt.readUInt32LE(4)!==48000||fmt.readUInt32LE(8)!==96000||fmt.readUInt16LE(12)!==2||fmt.readUInt16LE(14)!==16)throw invalid();format=true;}
  if(type==='data'){if(dataOffset!==null||length%2)throw invalid();dataOffset=position;sampleCount=length/2;}
  position+=length+(length%2);
 }
 if(!format||dataOffset===null||!Number.isSafeInteger(sampleCount)||sampleCount<1||position!==stat.size)throw invalid();
 return {dataOffset,sampleCount,sampleRate:48000,channels:1,format:'s16le',size:stat.size,mtimeMs:stat.mtimeMs,ctimeMs:stat.ctimeMs};
}
async function openPcmAsset(file,expectedSampleCount){
 if(typeof file!=='string'||!path.isAbsolute(file))throw invalid();
 await ordinaryDirectory(fs,path.dirname(file));
 const before=await fs.lstat(file);if(!before.isFile()||before.isSymbolicLink()||!samePath(file,await fs.realpath(file)))throw invalid();
 const handle=await fs.open(file,'r');
 try{
  const info=await readPcmHeader(handle);if(expectedSampleCount!==undefined&&info.sampleCount!==expectedSampleCount)throw invalid();
  const after=await fs.lstat(file),opened=await handle.stat();
  if(!after.isFile()||after.isSymbolicLink()||before.ino!==after.ino||opened.ino!==after.ino||before.size!==info.size||before.mtimeMs!==info.mtimeMs||before.ctimeMs!==info.ctimeMs)throw invalid();
  let closed=false;
  return {...info,async read(startSample,sampleCount,signal){
   throwIfAborted(signal);if(closed)throw invalid();
   if(!Number.isSafeInteger(startSample)||startSample<0||!Number.isSafeInteger(sampleCount)||sampleCount<1||sampleCount>MAX_READ_SAMPLES||startSample+sampleCount>info.sampleCount)throw Object.assign(new Error('PCM读取范围无效。'),{code:'INVALID_PCM_RANGE'});
   const current=await handle.stat();if(current.size!==info.size||current.mtimeMs!==info.mtimeMs||current.ctimeMs!==info.ctimeMs)throw invalid();
   const bytes=await exact(handle,sampleCount*2,info.dataOffset+startSample*2);throwIfAborted(signal);
   // Buffer pools may contain other requests; expose exactly this independently owned range.
   const pcm=new ArrayBuffer(bytes.length);new Uint8Array(pcm).set(bytes);
   return {startSample,sampleCount,sampleRate:48000,channels:1,format:'s16le',pcm};
  },async close(){if(!closed){closed=true;await handle.close();}}};
 }catch(error){await handle.close();throw error;}
}
module.exports={MAX_READ_SAMPLES,readPcmHeader,openPcmAsset};
