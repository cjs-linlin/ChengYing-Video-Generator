"""Local measured sentence synthesis must pass the same archive media gate."""
import asyncio
import copy
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import multistage_media
import narration_prepare
from runtime_tools import tool_path
from tts_provider import SynthesisResult


class SentenceArtifactMediaTests(unittest.TestCase):
    def test_measured_sentence_pcm_is_accepted_without_invented_word_events(self):
        cache = Path(__file__).resolve().parent / '.cache' / 'stage5-sentence-media'
        cache.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=cache) as temporary:
            root = Path(temporary).resolve()
            sources = []
            for index, duration in enumerate((.237, .319)):
                file = root / f'sentence-{index}.mp3'
                subprocess.run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
                    f'sine=frequency={440 + index * 440}:sample_rate=48000:duration={duration}', '-c:a', 'libmp3lame', str(file)], check=True, capture_output=True)
                sources.append(file)

            class Provider:
                calls = 0

                async def synthesize(self, text, voice, rate, output, need_timings):
                    self_outer.assertFalse(need_timings)
                    shutil.copyfile(sources[self.calls], output)
                    self.calls += 1
                    return SynthesisResult(Path(output), [])

            self_outer = self
            request = {'version': 1, 'provider': 'siliconflow', 'providerVersion': 1, 'text': '😀第一句。第二句！',
                'voice': 'local-test', 'ratePercent': 0, 'sampleRate': 48000, 'channels': 1, 'sampleFormat': 's16le', 'eventVersion': 1,
                'connectionId': str(uuid.uuid4()), 'connectionRevision': 1, 'model': 'test/model'}
            key = hashlib.sha256(json.dumps(request, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
            provider = Provider()
            folder = root / 'prepared'
            with patch.object(narration_prepare, 'get_provider', return_value=provider):
                manifest = asyncio.run(narration_prepare.prepare({'version': 1, 'key': key, 'request': request,
                    'providerConfig': {'baseUrl': 'https://example.invalid/v1'}, 'credentials': {'apiKey': 'test-only-private'}}, folder))
            artifact = {'key': key, 'sampleCount': manifest['sampleCount'], 'rawPath': str(folder / 'raw.mp3'), 'pcmPath': str(folder / 'voice.wav'),
                'eventsPath': str(folder / 'events.json'), 'manifestPath': str(folder / 'manifest.json')}
            paths, events = multistage_media.load_artifact(artifact, request['text'])
            self.assertEqual(provider.calls, 2)
            self.assertEqual(events['words'], [])
            self.assertEqual(events['rawEvents'], [])
            self.assertEqual(events['sentences'][0]['charEnd'], 6)
            self.assertEqual(events['sentences'][-1]['endSample'], narration_prepare.read_pcm(paths['pcm']))
            self.assertNotIn('test-only-private', (folder / 'manifest.json').read_text(encoding='utf-8'))
            for field, value in [('charStart', 1), ('startSample', 1)]:
                corrupt = copy.deepcopy(events)
                corrupt['sentences'][0][field] = value
                with self.assertRaises(ValueError):
                    narration_prepare.validate_speech_events(corrupt, request['text'], manifest['sampleCount'], request)
            corrupt = copy.deepcopy(events)
            corrupt['splitPoints'][0]['sample'] += 1
            with self.assertRaises(ValueError):
                narration_prepare.validate_speech_events(corrupt, request['text'], manifest['sampleCount'], request)


if __name__ == '__main__':
    unittest.main()
