"""Measure BGM-only fade in encoded audio; narration must remain unchanged."""
import array
import contextlib
import io
import json
import math
import shutil
import sys
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import media_prototype
import multistage_media
from tts_provider import SynthesisResult
import test_stage5_media as media_fixtures


def amplitude(audio, frequency, start, end, rate=48000):
    samples = audio[round(start * rate):round(end * rate)]
    real = sum(value * math.cos(2 * math.pi * frequency * index / rate) for index, value in enumerate(samples))
    imaginary = sum(value * math.sin(2 * math.pi * frequency * index / rate) for index, value in enumerate(samples))
    return math.hypot(real, imaginary) * 2 / len(samples)


class MusicFadeRenderingTests(unittest.TestCase):
    def test_encoded_bgm_fades_at_end_but_narration_does_not(self):
        root = Path(__file__).resolve().parent / '.cache' / 'stage5-music-fade' / str(uuid.uuid4())
        root.mkdir(parents=True)
        fixture = media_fixtures.Stage5MediaTests()
        fixture.root = root
        plan = fixture.make_plan()
        music = root / 'music.wav'
        fixture.ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=1760:sample_rate=48000:duration=1', '-c:a', 'pcm_s16le', music)
        plan['settings'].update({'subtitle': False, 'music': True, 'volume': .4})
        plan['showTags'] = False
        plan['assets']['musicPath'] = str(music)
        measurements = []

        class Provider:
            async def synthesize(self, text, voice, rate, output, need_timings):
                shutil.copyfile(plan['stages'][0]['narration']['rawPath'], output)
                return SynthesisResult(Path(output), [])

        for engine in ['stage-media', 'legacy-media']:
            variants = {}
            for fade in [0, 1.5]:
                output = root / f'{engine}-fade-{fade}'
                if engine == 'stage-media':
                    plan['settings']['musicFadeOut'] = fade
                    report = multistage_media.render(plan, output)
                    end = report['voice_seconds']
                    voice_frequency = 880
                else:
                    script = root / 'legacy-script.txt'
                    script.write_text(plan['stages'][0]['text'], encoding='utf-8')
                    argv = ['media_prototype.py', '--video', plan['stages'][0]['source']['path'], '--text', str(script), '--output', str(output),
                            '--aspect', '1:1', '--no-subtitle', '--bgm', str(music), '--bgm-volume', '.4', '--music-fade-out', str(fade)]
                    with patch.object(sys, 'argv', argv), patch.object(media_prototype, 'get_provider', return_value=Provider()), contextlib.redirect_stdout(io.StringIO()):
                        media_prototype.main()
                    report = json.loads((output / 'report.json').read_text(encoding='utf-8'))
                    # The legacy MP3 container includes padding; measure inside
                    # the audible decoded source, not beyond its final samples.
                    end = plan['stages'][0]['narration']['sampleCount'] / 48000
                    voice_frequency = 440
                encoded = fixture.ffmpeg('-i', str(output / 'final.mp4'), '-map', '0:a:0', '-ar', '48000', '-ac', '1', '-f', 's16le', '-').stdout
                audio = array.array('h')
                audio.frombytes(encoded)
                if sys.byteorder != 'little':
                    audio.byteswap()
                variants[fade] = {'music': amplitude(audio, 1760, end - .18, end - .03),
                    'voice': amplitude(audio, voice_frequency, end - .18, end - .03), 'report': report}
                self.assertAlmostEqual(report['bgm_fade_out_seconds'], min(fade, report['voice_seconds']), places=8)
            ratio = variants[1.5]['music'] / variants[0]['music']
            voice_ratio = variants[1.5]['voice'] / variants[0]['voice']
            self.assertLess(ratio, .3, (engine, variants))
            self.assertGreater(voice_ratio, .85, (engine, variants))
            self.assertLess(voice_ratio, 1.15, (engine, variants))
            measurements.append({'engine': engine, 'musicTailRatio': ratio, 'narrationTailRatio': voice_ratio,
                                 'fadeSeconds': variants[1.5]['report']['bgm_fade_out_seconds']})
        (root / 'verification.json').write_text(json.dumps({'passed': True, 'root': str(root), 'measurements': measurements}, indent=2), encoding='utf-8')


if __name__ == '__main__':
    unittest.main()
