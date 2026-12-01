"""Shared voice listing and audio synthesis; subtitle files belong to the renderer."""
import math
from dataclasses import dataclass
from pathlib import Path

import edge_tts


@dataclass
class SynthesisResult:
    audio_path: Path
    events: list[dict]


class EdgeProvider:
    async def list_voices(self):
        voices = await edge_tts.list_voices()
        return [{'id': voice['ShortName'], 'gender': voice['Gender'], 'locale': voice['Locale']}
                for voice in voices if voice['Locale'].startswith('zh-')]

    async def synthesize(self, text, voice, rate, output_path, need_timings=True):
        if not math.isfinite(rate) or not 0.75 <= rate <= 1.5:
            raise ValueError('语速须在 0.75–1.5 之间')
        options = {'rate': f'{round((rate - 1) * 100):+d}%'}
        if need_timings:
            options['boundary'] = 'WordBoundary'
        communicate = edge_tts.Communicate(text, voice, **options)
        audio_path = Path(output_path)
        events = []
        with audio_path.open('wb') as audio:
            async for chunk in communicate.stream():
                if chunk['type'] == 'audio':
                    audio.write(chunk['data'])
                elif need_timings and chunk['type'] in ('WordBoundary', 'SentenceBoundary'):
                    try:
                        offset, duration = chunk['offset'], chunk['duration']
                        if not isinstance(chunk['text'], str) or not all(isinstance(value, (int, float)) and math.isfinite(value) for value in (offset, duration)) or offset < 0 or duration <= 0:
                            raise ValueError
                    except (KeyError, TypeError, ValueError):
                        raise ValueError('配音服务返回的字幕时间信息无效') from None
                    events.append({'type': chunk['type'], 'text': chunk['text'],
                                   'offset': offset, 'duration': duration})
        return SynthesisResult(audio_path, events)


def get_provider(name='edge'):
    if name != 'edge':
        raise ValueError(f'不支持的配音服务：{name}')
    return EdgeProvider()
