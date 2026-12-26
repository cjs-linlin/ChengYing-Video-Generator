// Same deterministic presentation contract as caption_layout.py. Speech caches
// keep their original timings; coarse cues are only split within their bounds.
// Explicit shared cluster rules avoid the ICU/Unicode version difference
// between Chromium and Python. Keep combining marks, emoji/flags, Hangul Jamo
// and virama-linked consonants together, without normalizing source text.
const linkers = new Set([0x94d,0x9cd,0xa4d,0xacd,0xb4d,0xbcd,0xc4d,0xccd,0xd3b,0xd3c,0xd4d,0xdca,0xe3a,0xeba,0xf84,0x1039,0x103a,0x1714,0x1715,0x1734,0x17d2,0x1a60,0x1b44,0x1baa,0x1bab,0x1bf2,0x1bf3,0x2d7f,0xa806,0xa82c,0xa8c4,0xa953,0xa9c0,0xaaf6,0xabed,0x10a3f,0x11046,0x11070,0x1107f,0x110b9,0x11133,0x11134,0x111c0,0x11235,0x112ea,0x1134d,0x11442,0x114c2,0x115bf,0x1163f,0x116b6,0x1172b,0x11839,0x1193d,0x1193e,0x119e0,0x11a34,0x11a47,0x11a99,0x11c3f,0x11d44,0x11d45,0x11d97,0x11f41,0x11f42]);
function hangulType(cp) {
  if (cp >= 0x1100 && cp <= 0x115f || cp >= 0xa960 && cp <= 0xa97c) return 'L';
  if (cp >= 0x1160 && cp <= 0x11a7 || cp >= 0xd7b0 && cp <= 0xd7c6) return 'V';
  if (cp >= 0x11a8 && cp <= 0x11ff || cp >= 0xd7cb && cp <= 0xd7fb) return 'T';
  if (cp >= 0xac00 && cp <= 0xd7a3) return (cp - 0xac00) % 28 ? 'LVT' : 'LV';
  return '';
}
function endsLinker(cluster) {
  for (const char of Array.from(cluster).reverse()) { if (linkers.has(char.codePointAt(0))) return true; if (/\p{L}/u.test(char)) return false; }
  return false;
}
export function graphemes(text) {
  const result = [];
  for (const char of String(text ?? '')) {
    const cp = char.codePointAt(0), last = result.at(-1) || '', previous = hangulType(Array.from(last).at(-1)?.codePointAt(0)), current = hangulType(cp);
    const extender = /\p{M}/u.test(char) || cp >= 0xfe00 && cp <= 0xfe0f || cp >= 0x1f3fb && cp <= 0x1f3ff || cp >= 0xe0020 && cp <= 0xe007f;
    const hangul = previous === 'L' && ['L', 'V', 'LV', 'LVT'].includes(current) || ['LV', 'V'].includes(previous) && ['V', 'T'].includes(current) || ['LVT', 'T'].includes(previous) && current === 'T';
    if (last && (extender || hangul || /\p{L}/u.test(char) && endsLinker(last) || char === '\u200d' || last.endsWith('\u200d') || char === '\n' && last === '\r')) result[result.length - 1] += char;
    else if (last && cp >= 0x1f1e6 && cp <= 0x1f1ff && Array.from(last).length === 1 && last.codePointAt(0) >= 0x1f1e6 && last.codePointAt(0) <= 0x1f1ff) result[result.length - 1] += char;
    else result.push(char);
  }
  return result;
}
const breaks = new Set(Array.from('，。！？；：、,.!?;:\n\r'));
const closers = new Set(Array.from('，。！？；：、,.!?;:）)]}】》〉」』〕”’"\''));

export function captionCharLimit(aspect = 9 / 16, size = 14) {
  const columns = Math.max(1, Math.floor((aspect * 384 * .92 - 24) / size));
  return Math.max(1, Math.min(14, columns * 2 - 1));
}

export function splitCaptionText(text, limit = 14) {
  const units = graphemes(text), parts = []; let current = [], pending = false;
  for (const [index, unit] of units.entries()) {
    if (current.length && (current.length >= limit + 1 || (pending || current.length >= limit) && !closers.has(unit))) {
      parts.push(current.join('')); current = [];
    }
    current.push(unit);
    const decimal = ['.', ','].includes(unit) && /^\d$/u.test(units[index - 1] || '') && /^\d$/u.test(units[index + 1] || '');
    const drive = unit === ':' && index === 1 && /^[a-z]$/iu.test(units[0]) && ['\\', '/'].includes(units[index + 1]);
    pending = breaks.has(unit) && !decimal && !drive;
    if (/[\r\n]/u.test(unit)) { parts.push(current.join('')); current = []; pending = false; }
  }
  if (current.length) parts.push(current.join(''));
  return parts;
}

export function splitTimedCues(cues, limit = 14) {
  return cues.flatMap(cue => {
    const parts = splitCaptionText(cue.text, limit), total = parts.reduce((sum, part) => sum + graphemes(part).length, 0);
    if (!total) return [];
    if (cue.endSample - cue.startSample < parts.length) return [];
    let cursor = 0;
    return parts.map(text => {
      const next = cursor + graphemes(text).length, duration = cue.endSample - cue.startSample;
      const result = { text, startSample: cue.startSample + Math.round(duration * cursor / total), endSample: cue.startSample + Math.round(duration * next / total) };
      cursor = next; return result;
    }).filter(cue => cue.text.trim());
  });
}

export const subtitleFadeMs = duration => Math.max(0, Math.min(120, Math.floor(duration / 40) * 10));
export function cueOpacity(cue, sample, rate = 48000) {
  const startMs = Math.round(Math.round(cue.startSample * 1000 / rate) / 10) * 10;
  const endMs = Math.round(Math.round(cue.endSample * 1000 / rate) / 10) * 10;
  const fade = subtitleFadeMs(endMs - startMs), now = sample * 1000 / rate;
  return fade ? Math.max(0, Math.min(1, (now - startMs) / fade, (endMs - now) / fade)) : 1;
}

export function stageTagTop({ width, height, boxHeight, sourceWidth, sourceHeight }) {
  const contentHeight = sourceWidth > 0 && sourceHeight > 0 ? Math.min(height, width * sourceHeight / sourceWidth) : height;
  return Math.max(height * .14, (height - contentHeight) / 2 - height * .02 - boxHeight);
}
