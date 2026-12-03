'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {outputSpec,ASPECTS,RESOLUTIONS,FRAME_RATES}=require('../desktop/core/output-spec.cjs');
test('发布页开放组合与主进程已验证实际像素表逐项一致',async()=>{
  const {OUTPUT_SIZES,OUTPUT_RESOLUTIONS,OUTPUT_FRAME_RATES,outputDimensions}=await import('../src/stages/output-spec.mjs');
  assert.deepEqual(Object.keys(OUTPUT_SIZES),ASPECTS);
  assert.deepEqual(OUTPUT_RESOLUTIONS.map(row=>row.value),RESOLUTIONS);
  assert.deepEqual(OUTPUT_FRAME_RATES,FRAME_RATES);
  for(const videoAspect of ASPECTS)for(const outputResolution of RESOLUTIONS)for(const outputFps of FRAME_RATES){
    const spec=outputSpec({videoAspect,outputResolution,outputFps});
    assert.deepEqual(OUTPUT_SIZES[videoAspect][outputResolution],[spec.width,spec.height]);
    assert.equal(outputDimensions(videoAspect,outputResolution),`${spec.width} × ${spec.height}`);
  }
});
