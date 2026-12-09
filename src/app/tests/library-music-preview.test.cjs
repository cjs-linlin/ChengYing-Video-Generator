const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {createLibraryMusicPreview}=require('../desktop/core/library-music-preview.cjs');
test('音乐试听替换/取消/退出回收文件和令牌，迟到释放不能伤及新请求',async()=>{
 const root=path.join(__dirname,'.cache/stage7',randomUUID()),urls=new Map();let next=0;
 const service=createLibraryMusicPreview({root,runtime:{backend:(_kind,args)=>({args})},resolveUrl:url=>url==='known'?'known.wav':null,
  runner:async spec=>fs.writeFile(spec.args.at(-1),'PCM'),mediaUrl:file=>{const url='media-'+next++;urls.set(url,file);return url;},revokeUrl:url=>urls.delete(url)});
 const request=()=>({id:randomUUID(),url:'known',volume:5,speed:16,fadeOut:0});
 const first=request(),one=await service.prepare(first,1),oldFile=urls.get(one.url);
 const second=request(),two=await service.prepare(second,1);assert.equal(urls.size,1);await assert.rejects(fs.stat(oldFile));
 await service.release(1,first.id);assert.equal(urls.has(two.url),true);
 await service.release(2,second.id);assert.equal(urls.has(two.url),true);
 await service.close();assert.equal(urls.size,0);assert.deepEqual(await fs.readdir(root),[]);
 await assert.rejects(service.prepare(request(),1),{code:'ABORT_ERR'});
});
test('取消进行中的音乐试听等待后台退出，不保留部分文件',async()=>{
 const root=path.join(__dirname,'.cache/stage7',randomUUID());let started;const ready=new Promise(r=>started=r);
 const service=createLibraryMusicPreview({root,runtime:{backend:(_kind,args)=>({args})},resolveUrl:()=> 'source.wav',
  runner:async(spec,{signal})=>{await fs.writeFile(spec.args.at(-1),'partial');started();await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(new Error('cancel'),{code:'ABORT_ERR'})),{once:true}));},
  mediaUrl:()=>assert.fail('canceled must never publish'),revokeUrl:()=>{}});
 const request={id:randomUUID(),url:'known',volume:5,speed:16};const result=service.prepare(request,1);const rejected=assert.rejects(result,{code:'ABORT_ERR'});
 await ready;await service.release(1,request.id);await rejected;assert.deepEqual(await fs.readdir(root),[]);await service.close();
});
