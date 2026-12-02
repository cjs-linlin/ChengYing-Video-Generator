"""Build short, non-overlapping captions from Edge TTS word timings."""
import re
import math
import unicodedata

BREAKS = set('，。！？；：、,.!?;:：\n')
SENTENCE_ENDS = set('。！？!?；;\n')


def utf16_index(text, index):
    """Indexes crossing IPC are JavaScript UTF-16 code-unit indexes."""
    return len(text[:index].encode('utf-16-le')) // 2


def prepare_events(text, raw_events, sample_count, sample_rate=48000):
    """Align every source character before deriving sample-based cues/splits.

    Punctuation and unspoken symbols stay attached to their neighboring word;
    missing letters/numbers fail instead of silently disappearing. Raw Provider
    events are preserved so overlap normalization remains observable.
    """
    def ignorable(gap):
        return all(char.isspace() or unicodedata.category(char)[0] in 'PSZ' for char in gap)

    def sample(value):
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
            raise ValueError('配音时间信息必须为有限非负数字')
        return math.floor(value * sample_rate / 10_000_000 + .5)

    if not isinstance(text, str) or not text or not isinstance(raw_events, list) or type(sample_count) is not int or sample_count <= 0:
        raise ValueError('配音事件或有效样本数无效')
    words, cursor = [], 0
    for event in raw_events:
        if not isinstance(event, dict):
            raise ValueError('配音词事件无效')
        if event.get('type', 'WordBoundary') != 'WordBoundary':
            continue
        spoken = event.get('text')
        if not isinstance(spoken, str) or not spoken.strip():
            raise ValueError('配音词事件缺少文字')
        match = re.search(re.escape(spoken), text[cursor:], re.IGNORECASE)
        if not match:
            raise ValueError(f'字幕无法与原稿对齐（位置 {utf16_index(text, cursor) + 1}）')
        start, end = cursor + match.start(), cursor + match.end()
        if not ignorable(text[cursor:start]):
            raise ValueError('配音时间信息未完整覆盖口播稿')
        if words:
            words[-1]['text'] += text[cursor:start]
            words[-1]['_end'] = start
        start_sample = sample(event.get('offset'))
        duration = event.get('duration')
        if isinstance(duration, bool) or not isinstance(duration, (int, float)) or not math.isfinite(duration) or duration <= 0:
            raise ValueError('配音词事件时长无效')
        end_sample = sample(event['offset'] + duration)
        if start_sample >= sample_count or end_sample > sample_count + 1 or end_sample <= start_sample:
            raise ValueError('配音词事件超出真实解码音频范围')
        end_sample = min(end_sample, sample_count)  # At most one sample of conversion rounding.
        if words:
            previous = words[-1]
            if start_sample <= previous['startSample']:
                raise ValueError('配音词事件时间顺序无效')
            previous['endSample'] = min(previous['endSample'], start_sample)
        words.append({'text': text[(0 if not words else start):end], '_start': 0 if not words else start,
                      '_end': end, 'startSample': start_sample, 'endSample': end_sample})
        cursor = end
    if not words or not ignorable(text[cursor:]):
        raise ValueError('配音时间信息不完整，无法覆盖口播稿末尾')
    words[-1]['text'] += text[cursor:]
    words[-1]['_end'] = len(text)
    splits, cues, current = [], [], None
    for index, word in enumerate(words):
        if current and (len(current['text'] + word['text']) > 14 or word['endSample'] - current['startSample'] > 3.5 * sample_rate):
            cues.append(current)
            current = None
        if current is None:
            current = {key: word[key] for key in ('text', 'startSample', 'endSample')}
        else:
            current['text'] += word['text']
            current['endSample'] = word['endSample']
        if any(char in BREAKS for char in word['text']):
            cues.append(current)
            current = None
        if index + 1 < len(words) and re.search(r'(?:[。！？!?；;][”’\"\'）)》]*\s*|\n\s*)$', word['text']):
            next_word = words[index + 1]
            boundary = (word['endSample'] + next_word['startSample']) // 2
            if 0 < boundary < sample_count:
                splits.append({'charIndex': utf16_index(text, word['_end']), 'sample': boundary})
    if current:
        cues.append(current)
    for word in words:
        word['charStart'] = utf16_index(text, word.pop('_start'))
        word['charEnd'] = utf16_index(text, word.pop('_end'))
    return {'version': 1, 'sampleRate': sample_rate, 'sampleCount': sample_count, 'text': text,
            'rawEvents': raw_events, 'words': words, 'cues': cues, 'splitPoints': splits}


def build_cues(script, events, max_chars=14, max_seconds=3.5):
    """Preserve source text; fail explicitly if service events cannot be aligned."""
    source = script.strip()
    cursor = 0
    tokens = []
    for event in events:
        word = event['text']
        if not word.strip():
            continue
        match = re.search(re.escape(word), source[cursor:], re.IGNORECASE)
        if not match:
            raise ValueError(f'字幕无法与原稿对齐（位置 {cursor + 1}），请检查特殊字符后重试')
        start = cursor + match.start()
        gap = source[cursor:start]
        if any(not ch.isspace() and ch not in BREAKS and ch not in '“”‘’"\'（）()《》—…- ' for ch in gap):
            raise ValueError(f'字幕无法与原稿对齐（位置 {cursor + 1}），请检查特殊字符后重试')
        if tokens:
            tokens[-1]['text'] += gap
        elif gap.strip():
            word = gap + source[start:cursor + match.end()]
        else:
            word = source[start:cursor + match.end()]
        cursor += match.end()
        start_ms = max(0, round(event['offset'] / 10000))
        end_ms = max(start_ms + 1, round((event['offset'] + event['duration']) / 10000))
        tokens.append({'text': word, 'start': start_ms, 'end': end_ms})
    if not tokens:
        raise ValueError('配音服务未返回可用的词级时间信息')
    tail = source[cursor:]
    if any(not ch.isspace() and ch not in BREAKS and ch not in '“”‘’"\'（）()《》—…- ' for ch in tail):
        raise ValueError('字幕时间信息不完整，无法覆盖口播稿末尾')
    tokens[-1]['text'] += tail
    cues, current = [], None
    for token in tokens:
        text = re.sub(r'\s+', ' ', token['text']).lstrip()
        if not text.strip():
            continue
        if current and (len(current['text'] + text) > max_chars or token['end'] - current['start'] > max_seconds * 1000):
            cues.append(current)
            current = None
        if current is None:
            current = {'start': token['start'], 'end': token['end'], 'text': text}
        else:
            current['text'] += text
            current['end'] = token['end']
        if any(ch in BREAKS for ch in text):
            cues.append(current)
            current = None
    if current:
        cues.append(current)
    for cue in cues:
        cue['text'] = cue['text'].strip()
    for i in range(len(cues) - 1):
        cues[i]['end'] = min(cues[i]['end'], cues[i + 1]['start'])
        if cues[i]['end'] <= cues[i]['start']:
            raise ValueError('配音时间信息异常，字幕无法安全分段')
    return cues


def to_srt(cues):
    def timestamp(ms):
        hours, ms = divmod(ms, 3600000)
        minutes, ms = divmod(ms, 60000)
        seconds, ms = divmod(ms, 1000)
        return f'{hours:02}:{minutes:02}:{seconds:02},{ms:03}'
    return '\n\n'.join(f"{i}\n{timestamp(c['start'])} --> {timestamp(c['end'])}\n{c['text']}" for i, c in enumerate(cues, 1)) + '\n'
