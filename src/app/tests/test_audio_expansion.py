import array
import asyncio
import math
import subprocess
import sys
import unittest
import uuid
import wave
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from audio_tempo import tempo_filter, music_preview
from runtime_tools import tool_path
from tts_provider import EdgeProvider
from narration_prepare import decode_mp3
from subtitle_timing import prepare_events


class AudioExpansionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(__file__).resolve().parent / '.cache' / 'stage7' / str(uuid.uuid4())
        cls.root.mkdir(parents=True)
        cls.wav = cls.root / 'quiet.wav'
        with wave.open(str(cls.wav), 'wb') as out:
            out.setparams((1, 2, 48000, 0, 'NONE', ''))
            out.writeframes(array.array('h', [round(1000*math.sin(2*math.pi*440*i/48000)) for i in range(48000*8)]).tobytes())
        cls.mp3 = cls.root / 'native.mp3'
        subprocess.run([tool_path('ffmpeg'), '-v', 'error', '-i', str(cls.wav), '-c:a', 'libmp3lame', str(cls.mp3)], check=True, capture_output=True)

    def test_filters_compose_to_requested_speed_without_skipping_samples(self):
        for speed in [.5,.75,1,1.5,2,3,4,5,7,8,15,16]:
            factors = [float(part.split('=')[1]) for part in tempo_filter(speed).split(',')]
            self.assertTrue(all(.5 <= n <= 2 for n in factors))
            self.assertAlmostEqual(math.prod(factors), speed)
        for speed in [True, 0, 16.01, float('nan')]:
            with self.assertRaises(ValueError): tempo_filter(speed)

    def test_real_music_16x_500_percent_is_audible_and_five_times_unity(self):
        results = []
        for gain in [1,5]:
            target = self.root / f'music-{gain}.wav'
            music_preview(self.wav, target, gain, 16, 0)
            with wave.open(str(target), 'rb') as audio:
                self.assertEqual(audio.getnframes(), 480000)
                pcm = array.array('h', audio.readframes(audio.getnframes()))
            results.append(pcm)
        self.assertGreater(max(results[1]), 4000)
        self.assertTrue(all(abs(a*5-b) <= 3 for a,b in zip(*results)))

    def test_high_speed_speech_audio_and_word_times_share_one_clock(self):
        data = self.mp3.read_bytes()
        class Stream:
            async def stream(self):
                yield {'type':'audio','data':data}
                yield {'type':'WordBoundary','text':'你好','offset':0,'duration':30_000_000}
                yield {'type':'WordBoundary','text':'成映','offset':40_000_000,'duration':30_000_000}
        counts = []
        for rate in [1.5,16]:
            target = self.root / f'voice-{rate}.mp3'
            with patch('tts_provider.edge_tts.Communicate', return_value=Stream()) as communicate:
                result = asyncio.run(EdgeProvider().synthesize('你好。成映。','zh-CN-XiaoxiaoNeural',rate,target))
            self.assertEqual(communicate.call_args.kwargs['rate'], '+50%')
            count = decode_mp3(target, self.root / f'voice-{rate}.wav')
            counts.append(count)
            events = prepare_events('你好。成映。', result.events, count)
            self.assertTrue(events['cues'])
            self.assertLessEqual(events['cues'][-1]['endSample'],count)
            self.assertAlmostEqual(result.events[1]['offset'], 40_000_000/(rate/1.5))
            self.assertFalse(target.with_suffix('.native.mp3').exists())
        self.assertAlmostEqual(counts[0]/counts[1],16/1.5,delta=.6)

    def test_16x_short_word_keeps_nonempty_audio_and_tail_events(self):
        from audio_tempo import accelerate_speech
        short = self.root / 'short.mp3'
        subprocess.run([tool_path('ffmpeg'), '-v', 'error', '-i', str(self.wav), '-t', '0.25', '-c:a', 'libmp3lame', str(short)], check=True, capture_output=True)
        target = self.root / 'short16.mp3'
        accelerate_speech(short, target, 16/1.5)
        count = decode_mp3(target, self.root / 'short16.wav')
        self.assertGreater(count, 0)
        events = prepare_events('好。', [{'type':'WordBoundary','text':'好','offset':0,'duration':2_500_000/(16/1.5)}], count)
        self.assertLessEqual(events['cues'][-1]['endSample'],count)
