import test from 'node:test';
import assert from 'node:assert/strict';
import { bottomSubtitleMaskPreset, subtitleBoxPreviewStyle, subtitleMaskPreviewStyle, SUBTITLE_BOX } from '../src/subtitle-mask.mjs';

test('字幕容器随文字收紧，padding和圆角使用同一设计坐标', () => {
  const preset = bottomSubtitleMaskPreset();
  const box = subtitleBoxPreviewStyle({ size: 14, position: preset.subtitlePosition });
  assert.equal(box.left, '50%');
  assert.equal(box.width, 'max-content');
  assert.equal(box.maxWidth, '92%');
  assert.equal(parseFloat(box.bottom), 25 / 384 * 100);
  assert.equal(box.padding, '1.5625cqh 3.125cqh');
  assert.equal(box.borderRadius, '1.5625cqh');
  assert.equal(box.whiteSpace, 'pre-wrap');
  assert.equal(box.wordBreak, 'break-all');
  assert.deepEqual(SUBTITLE_BOX, { paddingX: 12, paddingY: 6, radius: 6, lineHeight: 1.45 });
  const style = subtitleMaskPreviewStyle({ size: 14, position: preset.subtitlePosition, ...preset.subtitleMaskStyle });
  assert.equal(style.inset, '0');
  assert.equal(style.width, 'auto');
  assert.equal(style.backgroundColor, '#000000');
  assert.equal(style.opacity, .5);
  assert.equal(style.borderRadius, 'inherit');
  assert.equal(style.maskImage, undefined);
  assert.equal(style.zIndex, '-1');
});

test('图片自身透明度保留且不影响文字；旧null可读；关闭无底框', () => {
  const style = subtitleMaskPreviewStyle({ size: 20, position: 'higher', mode: 'image', imageUrl: 'studio-media://local/image', opacity: 0 });
  assert.equal(style.inset, '0');
  assert.equal(style.opacity, 0);
  assert.equal(style.backgroundImage, 'url("studio-media://local/image")');
  assert.equal(style.backgroundColor, 'transparent');
  assert.equal(subtitleMaskPreviewStyle({ legacy: true }).opacity, .5);
  assert.deepEqual(subtitleMaskPreviewStyle({ enabled: false }), { display: 'none' });
  assert.equal(subtitleMaskPreviewStyle({ mode: 'gradient', color: '#123456' }).backgroundColor, '#123456');
  assert.notStrictEqual(bottomSubtitleMaskPreset().subtitleMaskStyle, bottomSubtitleMaskPreset().subtitleMaskStyle);
});
