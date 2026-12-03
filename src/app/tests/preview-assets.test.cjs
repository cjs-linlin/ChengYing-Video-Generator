'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {authorizePreviewAssets}=require('../desktop/preview-assets.cjs');
test('独立配音不读取缺失音乐，所有纯音频预览不读取字幕图；边界仍严格校验',async()=>{
  const snapshot={settings:{music:true,subtitle:true,subtitleMask:true,subtitleMaskStyle:{mode:'image'}},snapshotKey:'stage',isCurrent:()=>true};
  let assets={musicPath:'missing-music',subtitleMaskPath:'missing-mask'},reads=[];
  const run=request=>authorizePreviewAssets({request,snapshot,getAssets:()=>assets,hashFile:async file=>{reads.push(file);throw Error('missing '+file);}});
  const voice=await run({mode:'voice'});assert.deepEqual(reads,[]);assert.deepEqual(voice.assets,{musicPath:null,subtitleMaskPath:null});
  assets={...assets,musicPath:'changed-unrelated'};assert.equal(voice.isCurrent(),true);
  await assert.rejects(run({mode:'mix'}),/missing changed-unrelated/);
  assets.musicPath=null;reads=[];await run({mode:'mix'});await run({mode:'music'});assert.deepEqual(reads,[]);
  await assert.rejects(run({leftStageId:'boundary'}),/missing missing-mask/);assert.deepEqual(reads,['missing-mask']);
  snapshot.settings.subtitleMask=false;reads=[];await run({leftStageId:'boundary'});assert.deepEqual(reads,[]);
});
