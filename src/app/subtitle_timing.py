"""Build short, non-overlapping captions from Edge TTS word timings."""
import re

BREAKS = set('，。！？；：、,.!?;:：\n')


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
