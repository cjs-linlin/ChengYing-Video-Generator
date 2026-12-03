'use strict';
const {statSync}=require('node:fs');
const {createHash}=require('node:crypto');

// Resolve only the assets consumed by this preview, never renderer-supplied paths.
async function authorizePreviewAssets({request,snapshot,getAssets,hashFile,stat=statSync}) {
  const boundary=typeof request.leftStageId==='string';
  const usesMusic=snapshot.settings.music&&(boundary||request.mode!=='voice');
  const usesSubtitle=boundary&&snapshot.settings.subtitle&&snapshot.settings.subtitleMask&&snapshot.settings.subtitleMaskStyle?.mode==='image';
  const projectAssets=()=>{
    const assets=getAssets();
    return {musicPath:usesMusic?assets.musicPath:null,subtitleMaskPath:usesSubtitle?assets.subtitleMaskPath:null,
      musicHash:usesMusic?assets.musicHash:null,subtitleMaskHash:usesSubtitle?assets.subtitleMaskHash:null};
  };
  const authorized=projectAssets(),authorization=JSON.stringify(authorized);
  const paths={musicPath:authorized.musicPath,subtitleMaskPath:authorized.subtitleMaskPath};
  const hashes={},stats={};
  for(const [key,role,hashKey]of [['musicPath','music','musicHash'],['subtitleMaskPath','subtitleMask','subtitleMaskHash']]){
    const file=paths[key];hashes[role]=file?await hashFile(file):null;
    if(file){
      const actual=stat(file);
      if(!actual.isFile()||authorized[hashKey]&&hashes[role]!==authorized[hashKey])throw Object.assign(new Error('素材已变化，请重新选择。'),{code:'ASSET_UNAVAILABLE'});
      stats[key]={size:actual.size,mtimeMs:actual.mtimeMs};
    }
  }
  const isCurrent=()=>snapshot.isCurrent()&&authorization===JSON.stringify(projectAssets())&&Object.entries(stats).every(([key,before])=>{
    try{const actual=stat(paths[key]);return actual.isFile()&&actual.size===before.size&&actual.mtimeMs===before.mtimeMs;}catch{return false;}
  });
  if(!isCurrent())throw Object.assign(new Error('制作配置已改变，请重新试听。'),{code:'STALE_PREVIEW'});
  return {...snapshot,assets:paths,assetHashes:hashes,isCurrent,snapshotKey:createHash('sha256').update(JSON.stringify({stage:snapshot.snapshotKey,hashes})).digest('hex')};
}
module.exports={authorizePreviewAssets};
