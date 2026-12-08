// Before TTS there are no measured timings. Show one short static fragment;
// never manufacture timings from character counts or put a paragraph on screen.
export function firstSubtitleFragment(text, limit = 14) {
  const units = Array.from(new Intl.Segmenter('zh-CN', { granularity: 'grapheme' }).segment(String(text || '').trim()), row => row.segment);
  let result = '';
  for (const [index, unit] of units.entries()) {
    if (index >= limit || unit === '\n' || unit === '\r\n') break;
    result += unit;
    if (/[，。！？；：、,.!?;:]/u.test(unit)) break;
  }
  return result.trim();
}

export function subtitlePreviewText({ text, narration, sample = 0, started = false }) {
  if (narration?.status !== 'ready' || !narration.cues?.length) return firstSubtitleFragment(text);
  if (!started) return narration.cues[0].text;
  // Respect the real half-open cue boundaries, including silence and the end.
  return narration.cues.find(cue => sample >= cue.startSample && sample < cue.endSample)?.text || '';
}
