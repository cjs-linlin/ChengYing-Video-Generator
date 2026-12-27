import array
import json
import math
import tempfile
import unittest
import wave
from pathlib import Path

from neutral_audio import prepare_neutral


class NeutralAudioTest(unittest.TestCase):
    def test_short_loop_preserves_pitch_and_sample_budget_at_half_and_sixteen(self):
        root_base = Path(__file__).parent / '.cache' / 'a2-neutral-python'
        root_base.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=root_base) as directory:
            root = Path(directory)
            source = root / 'tone.wav'
            samples = array.array('h', (round(6000 * math.sin(2 * math.pi * 440 * i / 48000)) for i in range(12000)))
            with wave.open(str(source), 'wb') as output:
                output.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
                output.writeframes(samples.tobytes())
            evidence = []
            for speed in (.5, 16):
                target = root / f'neutral-{speed}.wav'
                report = prepare_neutral(source, target, speed)
                with wave.open(str(target), 'rb') as output:
                    self.assertEqual(output.getparams()[:3], (1, 2, 48000))
                    data = array.array('h', output.readframes(output.getnframes()))
                cycle_count = round(12000 / speed)
                normalized_count = cycle_count * max(1, math.ceil(96000 / cycle_count))
                self.assertEqual(len(data), normalized_count - min(240, normalized_count // 4))
                self.assertEqual(report['sampleCount'], len(data))
                self.assertGreater(max(map(abs, data)), 1000)
                # Repeated cached loops must not add silence. Counting positive
                # crossings excludes a DC offset and detects playbackRate pitch shifts.
                repeated = data * max(3, math.ceil(48000 / len(data)))
                crossings = sum(a <= 0 < b for a, b in zip(repeated, repeated[1:]))
                hz = crossings * 48000 / len(repeated)
                self.assertLess(abs(hz - 440), 2)
                self.assertLess(abs(data[-1] - data[0]), 800)
                block = min(240, len(data))
                for start in range(0, len(data) - block + 1, block):
                    self.assertGreater(sum(x * x for x in data[start:start + block]) / block, 10000)
                evidence.append({'speed': speed, 'sampleCount': len(data), 'measuredHz': hz,
                                 'loopSeamJump': abs(data[-1] - data[0]), 'peak': max(map(abs, data)) / 32768})
            (root_base / 'last-proof.json').write_text(json.dumps(evidence, indent=2), encoding='utf-8')

    def test_rejects_invalid_speed_before_processing(self):
        for speed in (0, 17, float('nan'), True):
            with self.assertRaises(ValueError):
                prepare_neutral('missing', 'missing', speed)


if __name__ == '__main__':
    unittest.main()
