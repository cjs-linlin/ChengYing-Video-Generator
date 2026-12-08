const test=require('node:test'),assert=require('node:assert/strict');
const helpers=import('../src/stages/subtitle-preview.mjs');

test('未配音的长段只预览首个短句，逗号/破折号和无标点都不铺满屏幕',async()=>{
 const {firstSubtitleFragment}=await helpers;
 assert.equal(firstSubtitleFragment('这个节奏走得非常稳，而且终于彻底落地了——没有空洞的大口号，也没有硬逼自己。'),'这个节奏走得非常稳，');
 assert.equal(firstSubtitleFragment('这是没有任何标点但足够长的中文口播不能整段铺满画面'),'这是没有任何标点但足够长的中');
 assert.equal(firstSubtitleFragment('第一行\n第二行'),'第一行');
});
test('静态短句保留组合字符和emoji，不能切坏Unicode',async()=>{
 const {firstSubtitleFragment}=await helpers;
 const text='👨‍👩‍👧‍👦'.repeat(20),actual=firstSubtitleFragment(text);
 assert.equal(actual,'👨‍👩‍👧‍👦'.repeat(14));
 assert.equal(firstSubtitleFragment('  你好，世界。  '),'你好，');
});
test('配音完成后只使用真实cue时段，静音和尾部不再回退首句',async()=>{
 const {subtitlePreviewText}=await helpers;
 const narration={status:'ready',cues:[{text:'第一小句，',startSample:100,endSample:200},{text:'第二小句。',startSample:250,endSample:500}]};
 const get=sample=>subtitlePreviewText({text:'整段不应显示。',narration,sample,started:true});
 assert.equal(get(0),'');assert.equal(get(100),'第一小句，');assert.equal(get(199),'第一小句，');
 assert.equal(get(200),'');assert.equal(get(250),'第二小句。');assert.equal(get(500),'');assert.equal(get(900),'');
 assert.equal(subtitlePreviewText({narration,started:false}),'第一小句，');
});
test('改稿后不沿用旧cue或旧播放位置，也不伪造短句的时长',async()=>{
 const {subtitlePreviewText}=await helpers;
 assert.equal(subtitlePreviewText({text:'新口播，后半句。',narration:{status:'stale',cues:[{text:'旧口播。',startSample:0,endSample:999999}]},sample:400,started:true}),'新口播，');
 assert.equal(subtitlePreviewText({text:'',narration:{status:'empty'}}),'');
});
