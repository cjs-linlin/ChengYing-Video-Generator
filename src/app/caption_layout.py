"""Presentation only: cached speech events and PCM are never rewritten.

Keep the deterministic rules in src/stages/subtitle-presentation.mjs aligned.
Fine word cues retain their measured boundaries. A coarse cue is subdivided
inside its existing interval; this is duration-based, not forced alignment.
"""
import math
import unicodedata

BREAKS = set('，。！？；：、,.!?;:\n\r')
CLOSERS = set('，。！？；：、,.!?;:）)]}】》〉」』〕”’\"\'')
LINKERS = {0x94d,0x9cd,0xa4d,0xacd,0xb4d,0xbcd,0xc4d,0xccd,0xd3b,0xd3c,0xd4d,0xdca,0xe3a,0xeba,0xf84,0x1039,0x103a,0x1714,0x1715,0x1734,0x17d2,0x1a60,0x1b44,0x1baa,0x1bab,0x1bf2,0x1bf3,0x2d7f,0xa806,0xa82c,0xa8c4,0xa953,0xa9c0,0xaaf6,0xabed,0x10a3f,0x11046,0x11070,0x1107f,0x110b9,0x11133,0x11134,0x111c0,0x11235,0x112ea,0x1134d,0x11442,0x114c2,0x115bf,0x1163f,0x116b6,0x1172b,0x11839,0x1193d,0x1193e,0x119e0,0x11a34,0x11a47,0x11a99,0x11c3f,0x11d44,0x11d45,0x11d97,0x11f41,0x11f42}


def hangul_type(cp):
    if 0x1100 <= cp <= 0x115f or 0xa960 <= cp <= 0xa97c: return 'L'
    if 0x1160 <= cp <= 0x11a7 or 0xd7b0 <= cp <= 0xd7c6: return 'V'
    if 0x11a8 <= cp <= 0x11ff or 0xd7cb <= cp <= 0xd7fb: return 'T'
    if 0xac00 <= cp <= 0xd7a3: return 'LVT' if (cp - 0xac00) % 28 else 'LV'
    return ''


def ends_linker(cluster):
    for char in reversed(cluster):
        if ord(char) in LINKERS: return True
        if unicodedata.category(char).startswith('L'): return False
    return False


def graphemes(text):
    result = []
    for char in str(text):
        cp = ord(char)
        extender = unicodedata.category(char).startswith('M') or 0xFE00 <= cp <= 0xFE0F or 0x1F3FB <= cp <= 0x1F3FF or 0xE0020 <= cp <= 0xE007F
        previous, current = hangul_type(ord(result[-1][-1])) if result else '', hangul_type(cp)
        hangul = previous == 'L' and current in ('L', 'V', 'LV', 'LVT') or previous in ('LV', 'V') and current in ('V', 'T') or previous in ('LVT', 'T') and current == 'T'
        conjunct = result and unicodedata.category(char).startswith('L') and ends_linker(result[-1])
        if result and (extender or hangul or conjunct or char == '\u200d' or result[-1].endswith('\u200d') or char == '\n' and result[-1] == '\r'):
            result[-1] += char
        elif result and 0x1F1E6 <= cp <= 0x1F1FF and len(result[-1]) == 1 and 0x1F1E6 <= ord(result[-1]) <= 0x1F1FF:
            result[-1] += char
        else:
            result.append(char)
    return result


def caption_char_limit(width, height, size):
    # One em per grapheme is conservative for the three supported CJK fonts.
    # Reserve one cell for a closing punctuation mark attached at the limit.
    columns = max(1, math.floor((width / height * 384 * .92 - 24) / size))
    return max(1, min(14, columns * 2 - 1))


def split_caption_text(text, limit=14):
    units = graphemes(text)
    parts, current, pending = [], [], False
    for index, unit in enumerate(units):
        closing = unit in CLOSERS
        if current and (len(current) >= limit + 1 or (pending or len(current) >= limit) and not closing):
            parts.append(''.join(current))
            current = []
        current.append(unit)
        decimal = unit in ('.', ',') and index > 0 and index + 1 < len(units) and units[index - 1] in '0123456789' and units[index + 1] in '0123456789'
        drive = unit == ':' and index == 1 and units[0].isascii() and units[0].isalpha() and index + 1 < len(units) and units[index + 1] in ('\\', '/')
        pending = unit in BREAKS and not decimal and not drive
        if '\n' in unit or '\r' in unit:
            parts.append(''.join(current))
            current, pending = [], False
    if current:
        parts.append(''.join(current))
    return parts


def split_timed_cues(cues, limit=14):
    result = []
    for cue in cues:
        parts = split_caption_text(cue['text'], limit)
        total = sum(len(graphemes(part)) for part in parts)
        if not total:
            continue
        start, end = cue['startSample'], cue['endSample']
        if end - start < len(parts):
            raise ValueError('字幕时间太短，无法安全拆分')
        cursor = 0
        for part in parts:
            next_cursor = cursor + len(graphemes(part))
            begin = start + math.floor((end - start) * cursor / total + .5)
            finish = start + math.floor((end - start) * next_cursor / total + .5)
            if part.strip():
                result.append({'text': part, 'startSample': begin, 'endSample': finish})
            cursor = next_cursor
    return result


def subtitle_fade_ms(duration_ms):
    return max(0, min(120, math.floor(duration_ms / 40) * 10))


def stage_tag_top(width, height, box_height, source_width=None, source_height=None):
    content_height = min(height, width * source_height / source_width) if source_width and source_height else height
    content_top = (height - content_height) / 2
    return max(height * .14, content_top - height * .02 - box_height)
