const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {exportName,createUniqueExportDirectory}=require('../desktop/export-name.cjs');
test('导出目录采用标题并处理 Windows 禁用名称和空名称',()=>{
 assert.equal(exportName({settings:{coverTitle:'短视频标题'}}),'短视频标题');
 assert.equal(exportName({settings:{coverTitle:' 标题:/?*  . '}}),'标题');
 assert.equal(exportName({settings:{coverTitle:'CON.txt'}}),'_CON.txt');
 assert.equal(exportName({settings:{coverTitle:'...'},name:'备选'}),'短视频成品');
 assert.equal(exportName({name:'无封面的视频'}),'无封面的视频');
 assert.ok(Array.from(exportName({settings:{coverTitle:'字'.repeat(100)}})).length<=60);
});
test('同名导出不覆盖',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'studio-export-name-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const a=await createUniqueExportDirectory(fs,path,root,'标题');await fs.writeFile(path.join(a,'keep.txt'),'保留');
 const [b,c]=await Promise.all([createUniqueExportDirectory(fs,path,root,'标题'),createUniqueExportDirectory(fs,path,root,'标题')]);
 assert.equal(path.basename(a),'标题');assert.deepEqual([path.basename(b),path.basename(c)].sort(),['标题 (2)','标题 (3)']);assert.equal(await fs.readFile(path.join(a,'keep.txt'),'utf8'),'保留');
});
