"""Pluggable TTS contract. Timings use 100 ns units; subtitles belong to media."""
import math
import re
import asyncio
import json
import urllib.error
import urllib.parse
import urllib.request
from abc import ABC, abstractmethod
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path

import edge_tts
from performance_timing import measure, timing
from audio_tempo import accelerate_speech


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

    def __init__(self, pitch=0):
        if type(pitch) is not int or not -10 <= pitch <= 10:
            raise ValueError('音调须为 -10–10 Hz 的整数')
        self.pitch = pitch

    async def list_voices(self):
        voices = await edge_tts.list_voices()
        return [{'id': voice['ShortName'], 'gender': voice['Gender'], 'locale': voice['Locale']}
                for voice in voices if voice['Locale'].lower().startswith(('zh-', 'wuu-', 'yue-'))]

    @measure('tts.synthesis', provider='edge')
    async def synthesize(self, text, voice, rate, output_path, need_timings=True):
        if isinstance(rate, bool) or not math.isfinite(rate) or not 0.75 <= rate <= 16:
            raise ValueError('语速须在 0.75–16 之间')
        native_rate = min(rate, 1.5)
        factor = rate / native_rate
        options = {'rate': f'{round((native_rate - 1) * 100):+d}%'}
        if self.pitch:
            options['pitch'] = f'{self.pitch:+d}Hz'
        if need_timings:
            options['boundary'] = 'WordBoundary'
        communicate = edge_tts.Communicate(text, voice, **options)
        audio_path = Path(output_path)
        downloaded = audio_path.with_suffix('.native.mp3') if factor > 1 else audio_path
        events = []
        try:
            with downloaded.open('wb') as audio, timing('tts.network', provider='edge', logicalRequestCount=1):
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
            if factor > 1:
                await asyncio.to_thread(accelerate_speech, downloaded, audio_path, factor)
                events = [{**event, 'offset': event['offset'] / factor, 'duration': event['duration'] / factor} for event in events]
        finally:
            if downloaded != audio_path:
                downloaded.unlink(missing_ok=True)
        return SynthesisResult(audio_path, events)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ProviderUnavailable()


class SiliconFlowProvider(TtsProvider):
    id = 'siliconflow'
    capabilities = ProviderCapabilities(timings=False)

    def __init__(self, config, credentials):
        config, credentials = config or {}, credentials or {}
        base = config.get('baseUrl', 'https://api.siliconflow.cn/v1')
        parsed = urllib.parse.urlsplit(base)
        if (parsed.scheme not in ('http', 'https') or not parsed.hostname or parsed.username or parsed.password
                or parsed.query or parsed.fragment or '?' in base or '#' in base or '\\' in base
                or parsed.path not in ('', '/', '/v1', '/v1/')
                or parsed.scheme == 'http' and parsed.hostname not in ('localhost', '127.0.0.1', '::1')):
            raise ProviderUnavailable()
        self.endpoint = urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, '/v1/audio/speech', '', ''))
        self.model = config.get('model', 'FunAudioLLM/CosyVoice2-0.5B')
        self.api_key = credentials.get('apiKey')
        if (not isinstance(self.model, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._/-]{0,199}', self.model)
                or '..' in self.model or not isinstance(self.api_key, str) or not self.api_key.strip()
                or len(self.api_key) > 4096 or re.search(r'[\x00-\x1f\x7f-\x9f]', self.api_key)):
            raise ProviderUnavailable()

    @measure('tts.synthesis', provider='siliconflow')
    async def synthesize(self, text, voice, rate, output_path, need_timings=True):
        if need_timings:
            raise ProviderCapabilityUnavailable()
        if (not isinstance(text, str) or not text.strip() or not isinstance(voice, str) or not voice.strip()
                or len(voice) > 200 or re.search(r'[\x00-\x1f\x7f-\x9f]', voice)
                or isinstance(rate, bool) or not math.isfinite(rate) or not .75 <= rate <= 16):
            raise ValueError('配音文字、音色或语速无效')
        target = Path(output_path)
        native_rate = min(rate, 1.5)
        downloaded = target.with_suffix('.native.mp3') if rate > native_rate else target
        try:
            await asyncio.to_thread(self._download, text, voice, native_rate, downloaded)
            if rate > native_rate:
                await asyncio.to_thread(accelerate_speech, downloaded, target, rate / native_rate)
        finally:
            if downloaded != target:
                downloaded.unlink(missing_ok=True)
        return SynthesisResult(Path(output_path), [])

    def _download(self, text, voice, rate, output):
        preset = ('alex', 'benjamin', 'charles', 'david', 'anna', 'bella', 'claire', 'diana')
        if voice in preset:
            voice = self.model + ':' + voice
        body = json.dumps({'model': self.model, 'input': text, 'voice': voice,
                           'speed': rate, 'response_format': 'mp3'}, ensure_ascii=False).encode('utf-8')
        request = urllib.request.Request(self.endpoint, data=body, method='POST', headers={
            'Authorization': 'Bearer ' + self.api_key, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg'})
        try:
            opener = urllib.request.build_opener(_NoRedirect())
            with timing('tts.network', provider='siliconflow', logicalRequestCount=1), opener.open(request, timeout=60) as response, output.open('wb') as stream:
                total = 0
                while block := response.read(256 * 1024):
                    total += len(block)
                    if total > 100 * 1024 * 1024:
                        raise ProviderUnavailable()
                    stream.write(block)
                if not total:
                    raise ProviderUnavailable()
        except Exception:
            output.unlink(missing_ok=True)
            # URL, response body and authentication exceptions can contain secrets.
            raise ProviderUnavailable() from None


_factories: dict[str, Callable] = {
    'edge': lambda *, config, credentials: EdgeProvider((config or {}).get('pitch', 0)),
    'siliconflow': lambda *, config, credentials: SiliconFlowProvider(config, credentials),
}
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
