import asyncio
import hashlib
import json
import sys
import tempfile
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import narration_prepare as narration
from subtitle_timing import prepare_events


def event(text, start, end):
    return {'type': 'WordBoundary', 'text': text, 'offset': start * 10_000, 'duration': (end - start) * 10_000}


def request(text='第一句。第二句！'):
    data = {'version': 1, 'provider': 'edge', 'providerVersion': 1, 'text': text,
            'voice': 'zh-CN-XiaoxiaoNeural', 'ratePercent': 0, 'sampleRate': 48000,
            'channels': 1, 'sampleFormat': 's16le', 'eventVersion': 1}
    key = hashlib.sha256(json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    return {'version': 1, 'key': key, 'request': data}


class Stage5NarrationTests(unittest.TestCase):
    def test_utf16_spans_complete_text_and_real_sentence_boundary(self):
        text = '😀第一句。\n第二句！'
        result = prepare_events(text, [event('第一句', 100, 400), event('第二句', 600, 900)], 48000)
        self.assertEqual(''.join(word['text'] for word in result['words']), text)
        self.assertEqual(result['words'][0]['charEnd'], 7)
        self.assertEqual(result['words'][1]['charStart'], 7)
        self.assertEqual(result['splitPoints'], [{'charIndex': 7, 'sample': 24000}])
        self.assertEqual(''.join(cue['text'] for cue in result['cues']), text)

    def test_missing_word_or_audio_overrun_fails_without_dropping_text(self):
        with self.assertRaisesRegex(ValueError, '覆盖|对齐'):
            prepare_events('完整口播。', [event('完整', 0, 100)], 48000)
        with self.assertRaisesRegex(ValueError, '范围'):
            prepare_events('你好。', [event('你好', 0, 1100)], 48000)
        result = prepare_events('你好，世界。', [event('你好', 0, 600), event('世界', 500, 900)], 48000)
        self.assertEqual(result['words'][0]['endSample'], 24000)
        self.assertEqual(result['splitPoints'], [])

    def test_canonical_key_and_format_are_validated_before_provider(self):
        data = request()
        self.assertEqual(narration.validate_request(data), data['request'])
        data['request']['text'] = 'changed'
        with self.assertRaisesRegex(ValueError, '内容键'):
            narration.validate_request(data)
        for text in ['', ' leading', 'one\r\ntwo']:
            with self.assertRaises(ValueError):
                narration.validate_request(request(text))

    def test_real_mp3_decode_pcm_count_and_manifest_hashes(self):
        from runtime_tools import tool_path
        import subprocess
        cache = Path(__file__).resolve().parent / '.cache' / 'stage5-media'
        cache.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=cache) as folder:
            root = Path(folder)
            source = root / 'source.mp3'
            subprocess.run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
                            'sine=frequency=440:sample_rate=44100:duration=1.013', '-c:a', 'libmp3lame', str(source)], check=True)

            class Provider:
                async def synthesize(self, text, voice, rate, output, need_timings):
                    from tts_provider import SynthesisResult
                    Path(output).write_bytes(source.read_bytes())
                    return SynthesisResult(Path(output), [event('第一句', 50, 400), event('第二句', 500, 900)])

            with patch.object(narration, 'get_provider', return_value=Provider()):
                result = asyncio.run(narration.prepare(request(), root / 'prepared'))
            output = root / 'prepared'
            self.assertEqual(result['sampleCount'], narration.read_pcm(output / 'voice.wav'))
            self.assertGreater(result['sampleCount'], 48000)
            for role, filename in [('raw', 'raw.mp3'), ('pcm', 'voice.wav'), ('events', 'events.json')]:
                self.assertEqual(result['files'][role], narration.file_fact(output / filename))
            events = json.loads((output / 'events.json').read_text(encoding='utf-8'))
            self.assertEqual(len(events['splitPoints']), 1)
            self.assertEqual(events['cues'][-1]['text'], '第二句！')


if __name__ == '__main__':
    unittest.main()
