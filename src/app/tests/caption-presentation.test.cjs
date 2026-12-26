const test = require('node:test'), assert = require('node:assert/strict'), { execFileSync } = require('node:child_process');
const helpers = import('../src/stages/subtitle-presentation.mjs');
const fixture = [
  '这是一段没有标点但足够长的口播文字需要按照时间自动拆开不能全部同时放在画面里面',
  '第一句讲完了。第二句继续解释，第三句再补充！',
  '金额12.5元，数量1,000个。',
  '👨‍👩‍👧‍👦'.repeat(18) + '🇨🇳e\u0301👍🏽。',
  '第一行\r\n第二行。', '结尾标点。。。。。。。。。。。。。。。。。。。。。。',
  '각'.repeat(18), 'क्ष'.repeat(18), 'க்'.repeat(18),
];
test('整句时间戳与大字号均拆成短句，保留全部字素和时段边界', async () => {
  const { splitTimedCues, graphemes, captionCharLimit } = await helpers;
  for (const size of [14, 20, 32]) for (const text of fixture) {
    const limit = captionCharLimit(9 / 16, size), cues = splitTimedCues([{ text, startSample: 4800, endSample: 772800 }], limit);
    assert.equal(cues.map(c => c.text).join(''), text);
    assert.equal(cues[0].startSample, 4800); assert.equal(cues.at(-1).endSample, 772800);
    for (const [i, cue] of cues.entries()) {
      assert.ok(graphemes(cue.text).length <= limit + 1);
      assert.ok(cue.endSample > cue.startSample);
      if (i) assert.equal(cues[i - 1].endSample, cue.startSample);
    }
  }
});
test('Python导出与JS预览的拆分、样本时刻及布局规则相同', async () => {
  const { splitTimedCues, captionCharLimit, stageTagTop, subtitleFadeMs } = await helpers;
  const runtime = require('../desktop/core/runtime-locator.cjs').createRuntimeLocator().backend('narration');
  const input = fixture.flatMap(text => [14, 20, 32].map(size => ({ text, size })));
  const code = `import json,sys\nfrom caption_layout import *\ndata=json.load(sys.stdin)\nprint(json.dumps([{'cues':split_timed_cues([{'text':x['text'],'startSample':4800,'endSample':772800}],caption_char_limit(1080,1920,x['size'])),'top':stage_tag_top(1080,1920,110,1920,1080),'fade':subtitle_fade_ms(380)} for x in data],ensure_ascii=False))`;
  const actual = JSON.parse(execFileSync(runtime.command, ['-c', code], { env: runtime.env, input: JSON.stringify(input), encoding: 'utf8', windowsHide: true }));
  assert.deepEqual(actual, input.map(({ text, size }) => ({ cues: splitTimedCues([{ text, startSample: 4800, endSample: 772800 }], captionCharLimit(9 / 16, size)), top: stageTagTop({width:1080,height:1920,boxHeight:110,sourceWidth:1920,sourceHeight:1080}), fade:subtitleFadeMs(380) })));
});
test('真实短cue保留静音空档，淡入淡出不延长句子', async () => {
  const { splitTimedCues, cueOpacity } = await helpers;
  const cues = [{ text: '真实第一句，', startSample: 4800, endSample: 52800 }, { text: '下一句。', startSample: 60000, endSample: 108000 }];
  assert.deepEqual(splitTimedCues(cues), cues);
  assert.equal(cueOpacity(cues[0], 4800), 0); assert.equal(cueOpacity(cues[0], 7680), .5);
  assert.equal(cueOpacity(cues[0], 14400), 1); assert.equal(cueOpacity(cues[0], 49920), .5); assert.equal(cueOpacity(cues[0], 52800), 0);
});
test('未配音的16秒原片预览也会随时钟换句，结束与空档不回退整段', async () => {
  const { subtitlePreviewFrame } = await import('../src/stages/subtitle-preview.mjs');
  const text = fixture[0], options = { text, narration: { status: 'stale' }, started: true, fallbackSampleCount: 16 * 48000 };
  const first = subtitlePreviewFrame({ ...options, sample: 4800 }), later = subtitlePreviewFrame({ ...options, sample: 12 * 48000 });
  assert.notEqual(first.text, later.text); assert.ok(first.text.length <= 15); assert.ok(later.text.length <= 15);
  assert.equal(subtitlePreviewFrame({ ...options, sample: 16 * 48000 }).text, '');
});
test('只淘汰旧视频预览缓存，既有音频key保持完全一致', () => {
  const { previewKey } = require('../desktop/core/preview-plan.cjs');
  const snapshot = { assetHashes:{music:null,subtitleMask:null},project:{version:2,showTags:true,tagPosition:'left',stages:[]},sources:{},narrations:{} };
  const plan = { mode:'mix',totalSamples:48000,window:{startSample:0,endSample:48000},settings:{voiceVolume:1,volume:.1,music:false,musicSpeed:1,musicFadeOut:1.5},stages:[],fps:30,width:360,height:640,transitions:[] };
  // Captured from the installed e28fb35 implementation, not calculated by the
  // implementation under test. Audio reuse survives the visual-only upgrade.
  assert.equal(previewKey(snapshot, plan, 'audio'), 'c92d700b6ecd6c294f7cd5b1faeb4b9d85ab8beee1e2b0d0d153495eb44e67d0');
  assert.notEqual(previewKey(snapshot, plan, 'video'), 'ce21d85ef86eb50c1d05e3859c0ffb97bb48ef8a64f8897c2ba068703ad42bfa');
});
