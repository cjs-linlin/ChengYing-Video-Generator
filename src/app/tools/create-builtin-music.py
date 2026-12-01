"""Generate the project's original, deterministic instrumental preset loops.

No samples, recordings, third-party melodies, or runtime dependencies are used.
Run from any directory with Python 3 to rebuild desktop/assets/music/*.wav.
"""
import math
import random
import struct
import wave
from pathlib import Path

RATE = 22050
OUTPUT = Path(__file__).resolve().parents[1] / 'desktop' / 'assets' / 'music'


def render(filename, bpm, chords, melody, bright=False, drums=True):
    beat = 60 / bpm
    duration = 32 * beat
    samples = [0.0] * round(duration * RATE)
    rng = random.Random(filename)

    def note(start, length, midi, gain, kind='soft'):
        frequency = 440 * 2 ** ((midi - 69) / 12)
        offset = round(start * RATE)
        for i in range(min(round(length * RATE), len(samples) - offset)):
            t = i / RATE
            envelope = min(1, t / .018) * min(1, (length - t) / .08)
            phase = 2 * math.pi * frequency * t
            tone = math.sin(phase)
            if kind == 'pluck':
                envelope *= math.exp(-4 * t / length)
                tone += .22 * math.sin(2 * phase)
            samples[offset + i] += gain * envelope * tone

    for bar in range(8):
        chord = chords[bar % len(chords)]
        start = bar * 4 * beat
        for pitch in chord:
            note(start, 3.9 * beat, pitch, .055)
        for step in range(4):
            note(start + step * beat, .65 * beat, chord[0] - 12, .13, 'pluck')
        for step, interval in enumerate(melody[bar % len(melody)]):
            if interval is not None:
                note(start + step * .5 * beat, .46 * beat, chord[0] + 12 + interval, .09 if bright else .065, 'pluck')
        if drums:
            for step in range(8):
                offset = round((start + step * .5 * beat) * RATE)
                for i in range(min(round(.07 * RATE), len(samples) - offset)):
                    t = i / RATE
                    samples[offset + i] += .025 * rng.uniform(-1, 1) * math.exp(-65 * t)
            for step in (0, 2):
                offset = round((start + step * beat) * RATE)
                for i in range(min(round(.18 * RATE), len(samples) - offset)):
                    t = i / RATE
                    samples[offset + i] += .17 * math.sin(2 * math.pi * (55 * t + 1.5 * (1 - math.exp(-30 * t)))) * math.exp(-25 * t)

    peak = max(abs(x) for x in samples) or 1
    pcm = bytearray()
    for i, value in enumerate(samples):
        fade = min(1, i / (RATE * .02), (len(samples) - 1 - i) / (RATE * .02))
        pcm.extend(struct.pack('<h', round(value / peak * .7 * fade * 32767)))
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUTPUT / filename), 'wb') as output:
        output.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        output.writeframes(pcm)
    print(f'{filename}: {duration:.1f}s')


if __name__ == '__main__':
    render('light-groove.wav', 100, [(60, 64, 67), (57, 60, 64), (53, 57, 60), (55, 59, 62)],
           [(0, None, 7, 4, None, 9, 7, None), (4, 7, None, 12, 9, None, 7, 4)], bright=True)
    render('warm-story.wav', 80, [(60, 64, 67), (55, 59, 62), (57, 60, 64), (53, 57, 60)],
           [(4, None, None, 7, None, None, 2, None), (0, None, 7, None, None, 4, None, None)], drums=False)
    render('tech-pulse.wav', 120, [(57, 60, 64), (53, 57, 60), (60, 64, 67), (55, 59, 62)],
           [(0, 7, 12, 7, 0, 3, 7, 12), (0, 12, 7, 3, 0, 7, 3, 7)], bright=True)
