"""Offline provider plug-in tests using real local PCM audio and media outputs."""
import asyncio
import contextlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
import traceback
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import media_prototype as media
import tts_provider as tts
import voice_service
from runtime_tools import tool_path


class LocalProvider(tts.TtsProvider):
    id = 'fixture'
    capabilities = tts.ProviderCapabilities(voice_list=True, timings=True)

    def __init__(self, audio):
        self.audio = audio
        self.calls = []

    async def list_voices(self):
        return [{'id': 'local-voice', 'gender': 'Female', 'locale': 'zh-CN'}]

    async def synthesize(self, text, voice, rate, output_path, need_timings=True):
        self.calls.append((text, voice, rate, need_timings))
        shutil.copyfile(self.audio, output_path)
        events = [{'type': 'WordBoundary', 'text': text, 'offset': 0, 'duration': 3_000_000}]
        return tts.SynthesisResult(Path(output_path), events if need_timings and self.capabilities.timings else [])


class ProviderContractTests(unittest.TestCase):
    def setUp(self):
        cache = Path(__file__).resolve().parent / '.cache' / 'stage3' / 'provider'
        cache.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=cache, prefix='contract-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.audio = self.root / 'fixture.wav'
        with wave.open(str(self.audio), 'wb') as audio:
            audio.setparams((1, 2, 16000, 0, 'NONE', 'not compressed'))
            audio.writeframes(b'\0\0' * 4800)
        registry = patch.dict(tts._factories)
        registry.start()
        self.addCleanup(registry.stop)
        no_edge = patch.object(tts.edge_tts, 'Communicate', side_effect=AssertionError('Edge must not run'))
        no_edge.start()
        self.addCleanup(no_edge.stop)

    def register_local(self, provider=None):
        provider = provider or LocalProvider(self.audio)
        received = []

        def factory(*, config, credentials):
            received.append((config, credentials))
            return provider

        tts.register_provider(provider.id, factory)
        return provider, received

    def test_factory_injects_config_and_credentials_only_in_memory(self):
        provider, received = self.register_local()
        config, credentials = {'base_url': 'https://example.invalid'}, {'token': object()}
        self.assertIs(tts.get_provider('fixture', config, credentials), provider)
        self.assertIs(received[0][0], config)
        self.assertIs(received[0][1], credentials)
        self.assertEqual(provider.id, 'fixture')
        self.assertTrue(provider.capabilities.timings)

    def test_registered_synthesis_and_shared_preview_write_audio_without_srt(self):
        provider, _ = self.register_local()
        selected = tts.get_provider('fixture')
        output = self.root / 'synthesis.wav'
        result = asyncio.run(selected.synthesize('你好。', 'local-voice', 1.25, output))
        self.assertEqual(result.audio_path, output)
        self.assertEqual(output.read_bytes(), self.audio.read_bytes())
        self.assertEqual(result.events[0]['duration'], 3_000_000)
        preview = asyncio.run(selected.preview('local-voice', 0.75, self.root / 'preview.wav'))
        self.assertEqual(provider.calls[-1], (tts.PREVIEW_TEXT, 'local-voice', 0.75, False))
        self.assertEqual(preview.events, [])
        self.assertEqual(list(self.root.glob('*.srt')), [])
        with wave.open(str(preview.audio_path), 'rb') as audio:
            self.assertEqual(audio.getnframes(), 4800)

    def test_voice_cli_uses_explicit_provider_for_list_and_shared_preview(self):
        provider, _ = self.register_local()
        stdout = io.StringIO()
        with patch.object(sys, 'argv', ['voice_service.py', 'list', '--provider', 'fixture']), contextlib.redirect_stdout(stdout):
            asyncio.run(voice_service.main())
        self.assertEqual(json.loads(stdout.getvalue())[0]['id'], 'local-voice')
        output = self.root / 'cli.wav'
        argv = ['voice_service.py', 'preview', '--provider', 'fixture', '--voice', 'local-voice', '--rate', '1.5', '--output', str(output)]
        with patch.object(sys, 'argv', argv):
            asyncio.run(voice_service.main())
        self.assertEqual(output.read_bytes(), self.audio.read_bytes())
        self.assertEqual(provider.calls, [(tts.PREVIEW_TEXT, 'local-voice', 1.5, False)])

    def test_unknown_reserved_and_invalid_names_never_fall_back_or_echo_input(self):
        marker = 'credential-' + 'value-must-not-appear'
        for name in ('unknown', 'reserved', 'connection', marker, None, [], {}):
            with self.subTest(name=type(name).__name__):
                with self.assertRaises(tts.ProviderUnavailable) as rejected:
                    tts.get_provider(name, {'secret': marker}, {'apiKey': marker})
                self.assertEqual(rejected.exception.code, 'PROVIDER_UNAVAILABLE')
                self.assertNotIn(marker, str(rejected.exception))
        self.assertIsInstance(tts.get_provider(), tts.EdgeProvider)

    def test_factory_errors_and_invalid_contract_do_not_expose_credentials(self):
        marker = 'credential-' + 'value-must-not-appear'

        def broken(*, config, credentials):
            raise RuntimeError(str(config) + str(credentials))

        tts.register_provider('broken', broken)
        try:
            tts.get_provider('broken', {'password': marker}, {'apiKey': marker})
        except tts.ProviderUnavailable:
            self.assertNotIn(marker, traceback.format_exc())
        else:
            self.fail('Factory failure was not rejected')
        tts.register_provider('invalid', lambda **kwargs: object())
        with self.assertRaises(tts.ProviderUnavailable):
            tts.get_provider('invalid')
        with self.assertRaises(tts.ProviderUnavailable):
            tts.get_provider('edge', credentials=marker)

    def test_registration_protects_builtin_reserved_ids_and_existing_factories(self):
        self.register_local()
        for name in ('edge', 'reserved', 'connection', 'fixture', '', '../unsafe', '大模型'):
            with self.subTest(name=name), self.assertRaises(ValueError):
                tts.register_provider(name, lambda **kwargs: object())
        with self.assertRaises(ValueError):
            tts.register_provider('not-callable', None)

    def test_optional_capabilities_fail_explicitly_without_fake_success(self):
        class AudioOnly(LocalProvider):
            id = 'audio-only'
            capabilities = tts.ProviderCapabilities(preview=False)
            list_voices = tts.TtsProvider.list_voices

        provider, _ = self.register_local(AudioOnly(self.audio))
        with self.assertRaises(tts.ProviderCapabilityUnavailable):
            asyncio.run(provider.list_voices())
        output = self.root / 'unavailable.wav'
        with self.assertRaises(tts.ProviderCapabilityUnavailable):
            asyncio.run(provider.preview('local-voice', 1.0, output))
        self.assertFalse(output.exists())
        self.assertEqual(provider.calls, [])
        with patch.object(sys, 'argv', ['voice_service.py', 'list', '--provider', 'audio-only']):
            with self.assertRaises(tts.ProviderCapabilityUnavailable):
                asyncio.run(voice_service.main())

    def media_args(self, output, *extra):
        video = self.root / 'source.mp4'
        if not video.exists():
            subprocess.run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
                            'color=c=blue:s=160x120:r=8:d=0.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(video)], check=True)
        script = self.root / 'script.txt'
        script.write_text('你好。', encoding='utf-8')
        return ['media_prototype.py', '--video', str(video), '--text', str(script), '--output', str(output),
                '--provider', 'fixture', '--voice', 'local-voice', '--aspect', '1:1', *extra]

    def run_media(self, argv):
        with patch.object(sys, 'argv', argv), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            media.main()

    def test_media_resolves_registered_provider_and_builds_subtitles_itself(self):
        provider, _ = self.register_local()
        output = self.root / 'render'
        self.run_media(self.media_args(output))
        self.assertTrue((output / 'final.mp4').is_file())
        self.assertIn('你好。', (output / 'subtitle.srt').read_text(encoding='utf-8'))
        report = json.loads((output / 'report.json').read_text(encoding='utf-8'))
        self.assertEqual(report['subtitle_events'], 1)
        self.assertEqual(provider.calls, [('你好。', 'local-voice', 1.0, True)])
        self.assertEqual(media.probe(output / 'final.mp4')['streams'][0]['codec_type'], 'video')

    def test_media_without_timings_rejects_subtitles_but_allows_audio_only(self):
        provider = LocalProvider(self.audio)
        provider.capabilities = tts.ProviderCapabilities(voice_list=True)
        self.register_local(provider)
        rejected = self.root / 'missing-timings'
        with self.assertRaisesRegex(ValueError, '时间信息'):
            self.run_media(self.media_args(rejected))
        self.assertFalse((rejected / 'final.mp4').exists())
        self.assertFalse((rejected / 'subtitle.srt').exists())
        accepted = self.root / 'audio-only'
        self.run_media(self.media_args(accepted, '--no-subtitle'))
        self.assertTrue((accepted / 'final.mp4').is_file())
        self.assertFalse((accepted / 'subtitle.srt').exists())
        self.assertFalse(provider.calls[-1][-1])

    def test_unavailable_cli_provider_fails_before_any_output_or_media_probe(self):
        for name in ('unknown', 'reserved', 'connection'):
            with self.subTest(provider=name):
                output = self.root / f'{name}-preview.wav'
                argv = ['voice_service.py', 'preview', '--provider', name, '--voice', 'local', '--output', str(output)]
                with patch.object(sys, 'argv', argv), self.assertRaises(tts.ProviderUnavailable):
                    asyncio.run(voice_service.main())
                self.assertFalse(output.exists())
                render = self.root / f'{name}-render'
                argv = ['media_prototype.py', '--provider', name, '--video', 'missing.mp4', '--text', 'missing.txt', '--output', str(render)]
                with patch.object(sys, 'argv', argv), patch.object(media, 'probe') as probe, self.assertRaises(tts.ProviderUnavailable):
                    media.main()
                self.assertFalse(render.exists())
                probe.assert_not_called()


if __name__ == '__main__':
    unittest.main()
