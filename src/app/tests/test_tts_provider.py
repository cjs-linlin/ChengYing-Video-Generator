import asyncio
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import tts_provider
import voice_service


class TtsProviderTests(unittest.TestCase):
    def setUp(self):
        cache = Path(__file__).resolve().parent / '.cache' / 'stage1' / 'python'
        cache.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=cache, prefix='tts-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def test_edge_stream_writes_audio_and_normalizes_100ns_events_without_srt(self):
        class Stream:
            async def stream(self):
                yield {'type': 'audio', 'data': b'first'}
                yield {'type': 'WordBoundary', 'text': '你好', 'offset': 120000, 'duration': 340000, 'service_only': 'ignored'}
                yield {'type': 'audio', 'data': b'second'}

        output = self.root / 'voice.mp3'
        with patch.object(tts_provider.edge_tts, 'Communicate', return_value=Stream()) as communicate:
            result = asyncio.run(tts_provider.get_provider().synthesize('你好', 'zh-CN-XiaoxiaoNeural', 1.25, output))
        self.assertIsInstance(result, tts_provider.SynthesisResult)
        self.assertEqual(result.audio_path, output)
        self.assertEqual(output.read_bytes(), b'firstsecond')
        self.assertEqual(result.events, [{'type': 'WordBoundary', 'text': '你好', 'offset': 120000, 'duration': 340000}])
        self.assertEqual(communicate.call_args.kwargs, {'rate': '+25%', 'boundary': 'WordBoundary'})
        self.assertEqual(list(self.root.iterdir()), [output])

    def test_audio_only_ignores_even_unusable_timing_events(self):
        class Stream:
            async def stream(self):
                yield {'type': 'SentenceBoundary', 'text': 'missing times'}
                yield {'type': 'audio', 'data': b'preview'}

        output = self.root / 'preview.mp3'
        with patch.object(tts_provider.edge_tts, 'Communicate', return_value=Stream()):
            result = asyncio.run(tts_provider.get_provider().synthesize('试听', 'zh-CN-XiaoxiaoNeural', 0.75, output, need_timings=False))
        self.assertEqual(result.events, [])
        self.assertEqual(output.read_bytes(), b'preview')

    def test_cancellation_propagates_and_closes_audio_file(self):
        class Stream:
            async def stream(self):
                yield {'type': 'audio', 'data': b'partial'}
                raise asyncio.CancelledError()

        output = self.root / 'cancelled.mp3'
        with patch.object(tts_provider.edge_tts, 'Communicate', return_value=Stream()):
            with self.assertRaises(asyncio.CancelledError):
                asyncio.run(tts_provider.get_provider().preview('zh-CN-XiaoxiaoNeural', 1.0, output))
        self.assertEqual(output.read_bytes(), b'partial')
        output.unlink()  # Windows rejects this if the cancelled stream left it open.

    def test_voice_list_preserves_desktop_shape_and_chinese_filter(self):
        voices = [{'ShortName': 'zh-CN-XiaoxiaoNeural', 'Gender': 'Female', 'Locale': 'zh-CN'},
                  {'ShortName': 'en-US-TestNeural', 'Gender': 'Male', 'Locale': 'en-US'}]
        with patch.object(tts_provider.edge_tts, 'list_voices', new=AsyncMock(return_value=voices)):
            self.assertEqual(asyncio.run(tts_provider.get_provider().list_voices()), [{'id': 'zh-CN-XiaoxiaoNeural', 'gender': 'Female', 'locale': 'zh-CN'}])

    def test_unknown_provider_is_explicitly_rejected(self):
        with self.assertRaises(tts_provider.ProviderUnavailable) as rejected:
            tts_provider.get_provider('unknown')
        self.assertEqual(rejected.exception.code, 'PROVIDER_UNAVAILABLE')

    def test_voice_cli_list_and_preview_use_default_provider(self):
        class Provider(tts_provider.TtsProvider):
            id = 'edge'
            capabilities = tts_provider.ProviderCapabilities(voice_list=True)

            async def list_voices(self):
                return [{'id': 'controlled', 'gender': 'Female', 'locale': 'zh-CN'}]

            async def synthesize(provider, text, voice, rate, output_path, need_timings=True):
                self.assertIn('配音试听', text)
                self.assertEqual((voice, rate, need_timings), ('zh-CN-XiaoxiaoNeural', 1.0, False))
                Path(output_path).write_bytes(b'controlled preview')
                return tts_provider.SynthesisResult(Path(output_path), [])

        stdout = io.StringIO()
        with patch.object(voice_service, 'get_provider', return_value=Provider()), patch.object(sys, 'argv', ['voice_service.py', 'list']), contextlib.redirect_stdout(stdout):
            asyncio.run(voice_service.main())
        self.assertEqual(json.loads(stdout.getvalue())[0]['id'], 'controlled')
        output = self.root / 'cli-preview.mp3'
        argv = ['voice_service.py', 'preview', '--voice', 'zh-CN-XiaoxiaoNeural', '--output', str(output)]
        with patch.object(voice_service, 'get_provider', return_value=Provider()), patch.object(sys, 'argv', argv):
            asyncio.run(voice_service.main())
        self.assertEqual(output.read_bytes(), b'controlled preview')


if __name__ == '__main__':
    unittest.main()
