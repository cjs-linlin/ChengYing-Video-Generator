import { splitTimedCues, cueOpacity, graphemes } from './subtitle-presentation.mjs';
// Idle composition uses one short fragment. Pending raw-video playback can use
// its measured duration provisionally; ready narration always wins over that.
export function firstSubtitleFragment(text, limit = 14) {
  const units = graphemes(String(text || '').trim());
  let result = '';
  for (const [index, unit] of units.entries()) {
    if (index >= limit || unit === '\n' || unit === '\r\n') break;
    result += unit;
    if (/[，。！？；：、,.!?;:]/u.test(unit)) break;
  }
  return result.trim();
}

export function subtitlePresentationCues({ text, narration, fallbackSampleCount = 0, limit = 14 }) {
  const ready = narration?.status === 'ready' && narration.cues?.length;
  const raw = ready ? narration.cues : fallbackSampleCount > 0 ? [{ text, startSample: 0, endSample: fallbackSampleCount }] : [];
  return splitTimedCues(raw, limit);
}
export function subtitlePreviewFrame({ text, narration, sample = 0, started = false, fallbackSampleCount = 0, limit = 14, presentationCues }) {
  const ready = narration?.status === 'ready' && narration.cues?.length;
  const cues = presentationCues ?? subtitlePresentationCues({ text, narration, fallbackSampleCount, limit });
  if (!started) return { text: ready ? cues[0]?.text.trim() || '' : firstSubtitleFragment(text, limit), opacity: 1 };
  if (!cues.length) return { text: firstSubtitleFragment(text, limit), opacity: 1 };
  const cue = cues.find(cue => sample >= cue.startSample && sample < cue.endSample);
  return cue ? { ...cue, text: cue.text.trim(), opacity: cueOpacity(cue, sample) } : { text: '', opacity: 0 };
}
export const subtitlePreviewText = options => subtitlePreviewFrame(options).text;
