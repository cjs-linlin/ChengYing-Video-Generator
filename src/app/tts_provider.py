"""Pluggable TTS contract. Timings use 100 ns units; subtitles belong to media."""
import math
import re
from abc import ABC, abstractmethod
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path

import edge_tts


PREVIEW_TEXT = '你好，这是配音试听。选择喜欢的声音，让你的短视频更有表现力。'


class ProviderUnavailable(ValueError):
    """Safe public error: never include provider configuration or credentials."""
    code = 'PROVIDER_UNAVAILABLE'

    def __init__(self):
        super().__init__('配音服务未接入或不可用（PROVIDER_UNAVAILABLE）')


class ProviderCapabilityUnavailable(ValueError):
    code = 'PROVIDER_CAPABILITY_UNAVAILABLE'

    def __init__(self):
        super().__init__('配音服务不支持所需能力（PROVIDER_CAPABILITY_UNAVAILABLE）')


@dataclass(frozen=True)
class ProviderCapabilities:
    synthesis: bool = True
    preview: bool = True
    voice_list: bool = False
    timings: bool = False


@dataclass
class SynthesisResult:
    """Audio plus optional WordBoundary/SentenceBoundary events in 100 ns units."""
    audio_path: Path
    events: list[dict]


class TtsProvider(ABC):
    """Adapters own audio, voice IDs and timing normalization, never SRT files."""
    id: str = ''
    capabilities = ProviderCapabilities()

    def require_capability(self, name):
        if name not in ProviderCapabilities.__dataclass_fields__ or not getattr(self.capabilities, name):
            raise ProviderCapabilityUnavailable()

    async def list_voices(self):
        raise ProviderCapabilityUnavailable()

    async def preview(self, voice, rate, output_path):
        self.require_capability('preview')
        self.require_capability('synthesis')
        return await self.synthesize(PREVIEW_TEXT, voice, rate, output_path, need_timings=False)

    @abstractmethod
    async def synthesize(self, text, voice, rate, output_path, need_timings=True):
        """Return audio/events; media rejects missing timings when subtitles are on."""
        raise NotImplementedError


class EdgeProvider(TtsProvider):
    id = 'edge'
    capabilities = ProviderCapabilities(voice_list=True, timings=True)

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


_factories: dict[str, Callable] = {'edge': lambda *, config, credentials: EdgeProvider()}
_reserved = frozenset(('reserved', 'connection'))


def register_provider(name, factory):
    """Register a process-local adapter factory accepting config/credentials kwargs.

    Built-ins and reserved IDs cannot be replaced. Registration is an application
    startup operation, not a CLI/plugin-loading or credential transport mechanism.
    """
    if (not isinstance(name, str) or not re.fullmatch(r'[a-z][a-z0-9_-]{0,63}', name)
            or name in _factories or name in _reserved or not callable(factory)):
        raise ValueError('配音服务注册无效或名称已占用')
    _factories[name] = factory


def get_provider(name='edge', config=None, credentials=None):
    """Resolve exactly one adapter; unknown/reserved IDs never fall back to Edge.

    Future hosts may inject configuration and credentials in memory. This module
    never loads secrets, environment credentials, argv credentials or config files.
    """
    if (not isinstance(name, str) or name not in _factories
            or config is not None and not isinstance(config, Mapping)
            or credentials is not None and not isinstance(credentials, Mapping)):
        raise ProviderUnavailable()
    try:
        provider = _factories[name](config=config, credentials=credentials)
        if (not isinstance(provider, TtsProvider) or provider.id != name
                or not isinstance(provider.capabilities, ProviderCapabilities)
                or not all(isinstance(getattr(provider.capabilities, field), bool)
                           for field in ProviderCapabilities.__dataclass_fields__)
                or not provider.capabilities.synthesis):
            raise ProviderUnavailable()
        return provider
    except Exception:
        # Factories may have received credentials: never expose their raw errors.
        raise ProviderUnavailable() from None
