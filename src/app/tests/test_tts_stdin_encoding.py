"""Electron sends UTF-8 JSON even when frozen Windows stdin uses an ANSI codec."""
import asyncio
import contextlib
import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import narration_prepare
import neutral_audio
import voice_service


class StdinEncodingTests(unittest.TestCase):
    def pipe(self, payload, encoding):
        return io.TextIOWrapper(io.BytesIO(json.dumps(payload, ensure_ascii=False).encode('utf-8')),
                                encoding=encoding, errors='surrogateescape')

    def test_narration_preserves_utf8_text_before_hash_validation(self):
        text = '这是我的声音。中文标点、🎬都应保留。'
        request = dict(version=1, provider='edge', providerVersion=1, text=text,
                       voice='zh-CN-XiaoxiaoNeural', ratePercent=0, sampleRate=48000,
                       channels=1, sampleFormat='s16le', eventVersion=1)
        key = hashlib.sha256(json.dumps(request, ensure_ascii=False, separators=(',', ':')).encode('utf-8')).hexdigest()
        payload = dict(version=1, key=key, request=request)

        async def validate(received, output):
            self.assertEqual(narration_prepare.validate_request(received), request)
            return {'ok': True}

        for encoding in ('ascii', 'cp936'):
            with self.subTest(encoding=encoding), tempfile.TemporaryDirectory() as folder:
                stream = self.pipe(payload, encoding)
                with patch('sys.stdin', stream), patch('sys.argv', ['narration', '--output', folder]), \
                     patch.object(narration_prepare, 'prepare', side_effect=validate), contextlib.redirect_stdout(io.StringIO()):
                    narration_prepare.main()

    def test_voice_preview_preserves_utf8_voice_and_provider_input(self):
        payload = dict(version=1, provider='siliconflow', voice='中文音色🎤', rate=1, pitch=0,
                       providerConfig={}, model='example/model', credentials={})
        for encoding in ('ascii', 'cp936'):
            with self.subTest(encoding=encoding), tempfile.TemporaryDirectory() as folder:
                provider = SimpleNamespace(id='siliconflow', preview=AsyncMock())
                stream = self.pipe(payload, encoding)
                with patch('sys.stdin', stream), patch('sys.argv', ['voice', 'preview', '--stdin', '--output', str(Path(folder) / 'voice.mp3')]), \
                     patch.object(voice_service, 'get_provider', return_value=provider):
                    asyncio.run(voice_service.main())
                provider.preview.assert_awaited_once_with(payload['voice'], 1, Path(folder) / 'voice.mp3')

    def test_neutral_audio_preserves_utf8_source_path(self):
        source = 'D:\\素材目录\\背景音乐🎵.mp3'
        payload = dict(version=1, source=source, speed=4)
        for encoding in ('ascii', 'cp936'):
            with self.subTest(encoding=encoding), tempfile.TemporaryDirectory() as folder:
                output = str(Path(folder) / 'music.wav')
                stream = self.pipe(payload, encoding)
                received = {}
                def prepare(source, target, speed):
                    received.update(source=source, target=target, speed=speed)
                    return {'ok': True}
                with patch('sys.stdin', stream), patch('sys.argv', ['neutral-audio', '--output', output]), \
                     patch.object(neutral_audio, 'prepare_neutral', side_effect=prepare), contextlib.redirect_stdout(io.StringIO()):
                    neutral_audio.main()
                self.assertEqual(received, dict(source=source, target=output, speed=4))


if __name__ == '__main__':
    unittest.main()
