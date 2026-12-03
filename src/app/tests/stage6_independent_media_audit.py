"""Independent re-decoding of final developer media evidence; no production imports."""
import argparse
import array
import hashlib
import json
import math
from pathlib import Path
import subprocess
import time
import uuid
import wave


def read_json(file):
    return json.loads(Path(file).read_text(encoding='utf-8'))


def pcm(file):
    with wave.open(str(file), 'rb') as wav:
        assert wav.getnchannels() == 1 and wav.getsampwidth() == 2 and wav.getframerate() == 48000
        return wav.readframes(wav.getnframes())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--ffmpeg', required=True)
    parser.add_argument('--ffprobe', required=True)
    args = parser.parse_args()
    cache = Path(__file__).resolve().parent / '.cache' / 'stage6'
    output = Path(__file__).resolve().parent / '.cache' / ('stage6-independent-media-' + str(uuid.uuid4()))
    output.mkdir()
    matrix = cache / '5155625d-37cf-4136-a422-0753340a8904'
    transitions = cache / '59d40d47-0a6b-4c04-8393-de2546f3fad6'
    evidence = {'role': 'independent tester; no production implementation', 'output': str(output), 'started': time.time(), 'matrix': [], 'transitions': []}

    def command(executable, *values):
        return subprocess.run([executable, *map(str, values)], check=True, capture_output=True).stdout

    def inspect(folder, markers=False):
        report, plan = read_json(folder / 'report.json'), read_json(folder / 'render-plan.json')
        probe = json.loads(command(args.ffprobe, '-v', 'error', '-show_streams', '-of', 'json', folder / 'final.mp4'))
        video = next(row for row in probe['streams'] if row['codec_type'] == 'video')
        assert [video['width'], video['height']] == [plan['width'], plan['height']]
        assert video['avg_frame_rate'] == video['r_frame_rate'] == f"{plan['fps']}/1"
        decoded = json.loads(command(args.ffprobe, '-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', folder / 'final.mp4'))
        points = [float(row['best_effort_timestamp_time']) for row in decoded['frames']]
        assert len(points) == plan['totalFrames'] == math.ceil(plan['totalSamples'] * plan['fps'] / 48000)
        assert all(abs(t - n / plan['fps']) <= 1.1e-6 for n, t in enumerate(points))
        tail = len(points) / plan['fps'] - plan['totalSamples'] / 48000
        assert -1e-7 <= tail <= 1 / plan['fps'] + 1e-7
        voice = pcm(folder / 'voice.wav')
        expected = b''.join(pcm(stage['narration']['pcmPath']) for stage in plan['stages'])
        assert voice == expected, 'voice PCM must retain every stage byte'
        mixed = pcm(folder / 'mix.wav')
        assert len(mixed) // 2 == plan['totalSamples']
        assert hashlib.sha256((folder / 'mix.wav').read_bytes()).hexdigest() == report['mix_sha256']
        row = {'folder': str(folder), 'width': video['width'], 'height': video['height'], 'fps': plan['fps'],
               'frames': len(points), 'samples': len(voice) // 2, 'tail_seconds': tail, 'pts_max_error': max(abs(t - n / plan['fps']) for n, t in enumerate(points)),
               'original_voice_pcm_exact': True, 'mix_sha256': report['mix_sha256']}
        if markers:
            audio = array.array('h')
            audio.frombytes(command(args.ffmpeg, '-v', 'error', '-i', folder / 'final.mp4', '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 's16le', 'pipe:1'))
            assert len(audio) >= plan['totalSamples']
            row['audio_impulses'] = []
            for stage in plan['stages']:
                count = stage['narration']['sampleCount']
                for position in [stage['startSample'], stage['startSample'] + count // 2, stage['endSample'] - 1]:
                    start, end = max(0, position - 16), min(len(audio), position + 17)
                    at = max(range(start, end), key=lambda p: abs(audio[p]))
                    assert abs(audio[at]) > 2000, ('swallowed impulse', position)
                    assert abs(at - position) <= 48000 / plan['fps']
                    row['audio_impulses'].append({'expected': position, 'actual': at, 'error_samples': at - position})
            frames = sorted({0, len(points) - 1, *(max(0, min(len(points) - 1, transition['boundaryFrame'] + delta)) for transition in plan['transitions'] for delta in [-1, 0, 1])})
            # Retain real first/boundary-before/at/after/final visual frames.
            filename = output / (folder.name + '-boundaries.jpg')
            select = '+'.join(f'eq(n,{frame})' for frame in frames)
            command(args.ffmpeg, '-v', 'error', '-i', folder / 'final.mp4', '-an', '-vf', f"select='{select}',scale=216:-1,tile={len(frames)}x1", '-frames:v', '1', filename)
            row['visual_frames'] = frames
            row['filmstrip'] = str(filename)
            row['transitions'] = plan['transitions']
            # Center pixels stay in their stage outside the actual transition window.
            raw = command(args.ffmpeg, '-v', 'error', '-i', folder / 'final.mp4', '-an', '-vf', 'scale=40:40', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1')
            color_samples = []
            colors = [(253, 0, 0), (0, 127, 0), (0, 0, 254), (253, 253, 0), (254, 0, 253), (0, 254, 254)]
            for index, stage in enumerate(plan['stages']):
                start, end = stage['startFrame'], stage['endFrame']
                if index: start += plan['transitions'][index - 1]['postFrames']
                if index < len(plan['transitions']): end -= plan['transitions'][index]['preFrames']
                if start < end:
                    frame = (start + end - 1) // 2
                    p = frame * 40 * 40 * 3 + (20 * 40 + 20) * 3
                    pixel = list(raw[p:p + 3])
                    assert max(abs(a-b) for a,b in zip(pixel, colors[index])) < 32, (index, frame, pixel)
                    color_samples.append({'frame': frame, 'stage': index, 'pixel': pixel})
            row['stage_center_colors'] = color_samples
        return row

    try:
        cases = [row for row in read_json(matrix / 'evidence.json')['cases'] if row['name'].startswith('output-')]
        assert len(cases) == 30
        for case in cases:
            evidence['matrix'].append(inspect(matrix / case['name']))
        expected = {(aspect, resolution, fps) for aspect in ['9:16','16:9','4:3','1:1','3:4'] for resolution in ['1080p','1440p','2160p'] for fps in [30,60]}
        actual = set()
        for case in cases:
            plan = read_json(matrix / case['name'] / 'render-plan.json')
            actual.add((plan['settings']['videoAspect'], plan['settings']['outputResolution'], plan['fps']))
        assert actual == expected
        for name in ['four-three-fade-30', 'four-three-wipeleft-60', 'six-five-long-30', 'six-five-long-60', 'six-five-short-60']:
            evidence['transitions'].append(inspect(transitions / name, True))
        for base in ['six-five-long-30', 'six-five-long-60', 'six-five-short-60']:
            full, local = transitions / base, transitions / (base + '-preview')
            plan = read_json(local / 'render-plan.json')
            window = plan['window']
            assert pcm(local / 'mix.wav') == pcm(full / 'mix.wav')
            assert pcm(local / 'audio.wav') == pcm(full / 'mix.wav')[window['startSample'] * 2:window['endSample'] * 2]
            evidence.setdefault('preview_full_phase', []).append({'name': base, 'window': window, 'full_mix_and_window_exact': True})
        evidence['passed'] = True
    finally:
        (output / 'independent-media-audit.json').write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding='utf-8')
        print(json.dumps({'output': str(output), 'passed': evidence.get('passed', False), 'matrix_count': len(evidence['matrix']), 'transition_cases': len(evidence['transitions'])}), flush=True)


if __name__ == '__main__':
    main()
