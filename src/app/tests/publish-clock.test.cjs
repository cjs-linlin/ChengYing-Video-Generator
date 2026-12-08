const test=require('node:test'),assert=require('node:assert/strict');
const {originalFrameAt,previewSecondsAt}=require('../src/cover/publish-clock.mjs');
const project={stages:[{id:'one',source:{token:'a',inSeconds:2,outSeconds:6}},{id:'two',source:{token:'b',inSeconds:10,outSeconds:20}}]};
const timeline={totalSamples:48000*7,stages:[{id:'one',startSample:0,endSample:48000*2,speed:2},{id:'two',startSample:48000*2,endSample:48000*7,speed:2}]};
test('预览成片时间映射回对应阶段原片，含边界/结束/区间起点',()=>{
 assert.deepEqual(originalFrameAt(project,timeline,1),{stageId:'one',sourceId:'a',seconds:4});
 assert.deepEqual(originalFrameAt(project,timeline,2),{stageId:'two',sourceId:'b',seconds:10});
 assert.deepEqual(originalFrameAt(project,timeline,4),{stageId:'two',sourceId:'b',seconds:14});
 assert.equal(originalFrameAt(project,timeline,100).seconds,20);assert.equal(originalFrameAt(project,timeline,-1).seconds,2);
 assert.equal(originalFrameAt(project,null,0),null);assert.equal(originalFrameAt(project,timeline,NaN),null);
});
test('选原片帧定位成片，不以低清预览时间覆盖原片时间',()=>{
 assert.equal(previewSecondsAt(project,timeline,'two',14),4);assert.equal(previewSecondsAt(project,timeline,'one',4),1);
 assert.equal(previewSecondsAt(project,timeline,'two',0),2);assert.equal(previewSecondsAt(project,timeline,'two',100),7);
 assert.equal(previewSecondsAt(project,timeline,'gone',3),0);
});
