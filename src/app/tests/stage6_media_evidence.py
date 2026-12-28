"""Real offline encoding matrix; writes only its UUID directory under .cache.

python tests/stage6_media_evidence.py --matrix --transitions
The report is retained for independent inspection, never a claim of human audio.
"""
import argparse
import array
import copy
import json
import math
import subprocess
import time
import uuid
import wave
from pathlib import Path

from stage6_media_fixture import *
from PIL import Image


def decode_clock(file, fps, expected):
    data = json.loads(subprocess.run([tool_path('ffprobe'), '-v', 'error', '-select_streams', 'v:0', '-show_frames',
                '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', str(file)], capture_output=True, check=True).stdout)
    points = [float(frame['best_effort_timestamp_time']) for frame in data['frames']]
    assert len(points) == expected
    assert all(abs(actual - index / fps) < 1.1e-6 for index, actual in enumerate(points))
    return {'decoded_frames': len(points), 'first_pts': points[0], 'last_pts': points[-1],
            'max_pts_error': max(abs(actual - index / fps) for index, actual in enumerate(points))}


def inspect_markers(plan, target):
    count = plan['totalFrames']
    raw = ffmpeg('-i', target / 'final.mp4', '-an', '-vf', 'scale=64:64', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1').stdout
    assert len(raw) == count * 64 * 64 * 3
    colors = ((253, 0, 0), (0, 127, 0), (0, 0, 254), (253, 253, 0), (254, 0, 253), (0, 254, 254))
    plain_samples = []
    for chunk in media.chunks_for(plan):
        if chunk['kind'] != 'plain':
            continue
        for frame in sorted(set((chunk['startFrame'], (chunk['startFrame'] + chunk['endFrame'] - 1) // 2, chunk['endFrame'] - 1))):
            at = frame * 64 * 64 * 3 + (32 * 64 + 32) * 3
            pixel = tuple(raw[at:at + 3])
            expected = colors[chunk['stage'] % 6]
            assert max(abs(actual - want) for actual, want in zip(pixel, expected)) < 30, (frame, chunk, pixel, expected)
            plain_samples.append({'frame': frame, 'stage': chunk['stage'], 'pixel': pixel})
    pcm = target / 'aac-markers.wav'
    ffmpeg('-i', target / 'final.mp4', '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', pcm)
    with wave.open(str(pcm), 'rb') as audio:
        decoded = array.array('h', audio.readframes(audio.getnframes()))
    marks = []
    for stage in plan['stages']:
        length = stage['narration']['sampleCount']
        for local in (0, length // 2, length - 1):
            expected = stage['startSample'] + local
            begin, end = max(0, expected - 8), min(len(decoded), expected + 9)
            actual = max(range(begin, end), key=lambda index: abs(decoded[index]))
            assert abs(decoded[actual]) > 2000, ('Missing or swallowed audio pulse', expected, decoded[actual])
            assert abs(actual - expected) <= 48000 / plan['fps']
            marks.append({'expected_sample': expected, 'actual_aac_peak_sample': actual, 'error_samples': actual - expected,
                          'aac_peak_amplitude': abs(decoded[actual])})
    return {'plain_frame_color_samples': plain_samples, 'audio_markers': marks}


def inspect_label_boundaries(plan, target, label_cache_dir=None):
    width, height = plan['width'], plan['height']
    cache = Path(label_cache_dir) if label_cache_dir else media.label_cache_dir()
    # Only label glyph coordinates are decoded; source motion outside the black
    # tag cannot create a false match. Label numbers distinguish adjacent stages.
    masks, label_ids = [], []
    for index, stage in enumerate(plan['stages']):
        facts = media.video_facts(stage['source']['path'])
        key = media.label_key(stage['label'], width, height, (facts['displayWidth'], facts['displayHeight']))
        label_file = cache / f'{key}.png'
        if not label_file.exists():
            continue
        with Image.open(label_file) as label:
            # Locate the actual new centered cream badge, then compare its
            # dark glyphs. No old top-left ROI or white-on-black assumption.
            label = label.convert('RGBA')
            bounds = label.getchannel('A').getbbox()
            assert bounds, 'Missing stage label raster'
            masks.append({(x, y) for y in range(bounds[1], bounds[3])
                          for x in range(bounds[0], bounds[2])
                          if label.getpixel((x, y))[3] > 200 and max(label.getpixel((x, y))[:3]) < 120})
            label_ids.append(index)
    union = set.union(*masks)
    x0, y0 = min(x for x, _ in union), min(y for _, y in union)
    x1, y1 = max(x for x, _ in union) + 1, max(y for _, y in union) + 1
    crop_width, crop_height = x1 - x0, y1 - y0
    # RGB output supports odd crop dimensions (YUV input crop is rounded even).
    x0, y0 = x0 // 2 * 2, y0 // 2 * 2
    crop_width, crop_height = (x1 - x0 + 1) // 2 * 2, (y1 - y0 + 1) // 2 * 2
    start = plan.get('window', {}).get('startFrame', 0)
    end = plan.get('window', {}).get('endFrame', plan['totalFrames'])
    frames = sorted({start, end - 1, *(frame for row in plan['transitions'] for frame in (row['boundaryFrame'] - 1, row['boundaryFrame']) if start <= frame < end)})
    select = '+'.join(f'eq(n,{frame - start})' for frame in frames)
    raw = ffmpeg('-i', target / 'final.mp4', '-an', '-vf', f"select='{select}',crop={crop_width}:{crop_height}:{x0}:{y0}",
                 '-fps_mode', 'vfr', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1').stdout
    size = crop_width * crop_height * 3
    assert len(raw) == size * len(frames)
    rows = []
    for position, frame in enumerate(frames):
        block = raw[position * size:(position + 1) * size]
        actual = {(x, y) for x, y in union if max(block[((y - y0) * crop_width + x - x0) * 3:((y - y0) * crop_width + x - x0) * 3 + 3]) < 130}
        errors = [len(actual ^ mask) for mask in masks]
        selected = label_ids[min(range(len(errors)), key=errors.__getitem__)]
        expected = next(index for index, stage in enumerate(plan['stages']) if stage['startFrame'] <= frame < stage['endFrame'])
        assert selected == expected, ('Stage tag drifted at global frame', frame, selected, expected, errors)
        rows.append({'frame': frame, 'expected_stage': expected, 'matched_label_stage': selected, 'glyph_errors': errors})
    return rows


def inspect_subtitle_tail(plan, target):
    stage = plan['stages'][-1]
    events = json.loads(Path(stage['narration']['eventsPath']).read_text(encoding='utf-8'))
    cue = events['cues'][-1]
    # Match the established ASS centisecond event clock, not container duration.
    start_ms = math.floor((cue['startSample'] + stage['startSample']) * 1000 / 48000 + .5)
    end_ms = math.floor((cue['endSample'] + stage['startSample']) * 1000 / 48000 + .5)
    begin_cs, end_cs = math.floor(start_ms / 10 + .5), math.floor(end_ms / 10 + .5)
    frame = min(plan['totalFrames'] - 1, math.ceil(end_cs * plan['fps'] / 100 - 1e-9) - 1)
    assert frame >= math.ceil(begin_cs * plan['fps'] / 100 - 1e-9)
    raw = ffmpeg('-i', target / 'final.mp4', '-an', '-vf', f"select='eq(n,{frame})',crop=iw:ih/2:0:ih/2,scale=320:160",
                 '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1').stdout
    white = sum(min(raw[index:index + 3]) > 200 for index in range(0, len(raw), 3))
    assert white > 5, ('Last subtitle disappeared early', frame, white)
    return {'last_cue_text': cue['text'], 'last_visible_global_frame': frame, 'measured_white_glyph_pixels': white,
            'ass_start_centiseconds': begin_cs, 'ass_end_centiseconds': end_cs}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--matrix', action='store_true')
    parser.add_argument('--transitions', action='store_true')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent / '.cache' / 'stage6' / str(uuid.uuid4())
    root.mkdir(parents=True)
    results = {'root': str(root), 'command': ' '.join(sys.argv), 'started_at': time.time(), 'cases': []}
    (root / 'source-status.txt').write_bytes(subprocess.run(['git', 'status', '--short'], capture_output=True, check=True).stdout)
    (root / 'source-commit.txt').write_bytes(subprocess.run(['git', 'rev-parse', 'HEAD'], capture_output=True, check=True).stdout)

    def save():
        (root / 'evidence.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')

    def execute(name, plan, markers=False):
        start = time.monotonic()
        cache = root / 'labels' / name
        report = media.render(plan, root / name, cache)
        evidence = {'name': name, 'elapsed_seconds': time.monotonic() - start, 'report': report,
                    'clock': decode_clock(root / name / 'final.mp4', plan['fps'], plan['totalFrames'])}
        if markers:
            evidence.update(inspect_markers(plan, root / name))
            evidence['label_boundary_matches'] = inspect_label_boundaries(plan, root / name, cache)
            evidence['last_subtitle_pixels'] = inspect_subtitle_tail(plan, root / name)
        results['cases'].append(evidence)
        save()
        print(json.dumps({'passed': name, 'frames': report['video_frame_count'], 'seconds': evidence['elapsed_seconds'], 'root': str(root)}), flush=True)
        return report

    if args.matrix:
        stages, _ = make_fixture(root / 'matrix-fixture', (7201,))
        for resolution, aspects in OUTPUT_SIZES.items():
            for aspect, dimensions in aspects.items():
                for fps in (30, 60):
                    plan = make_plan(stages, fps=fps, resolution=resolution, aspect=aspect)
                    # Include labels/subtitles/mask at actual size in every
                    # open output specification, not only a raw encoder probe.
                    execute(f'output-{resolution}-{aspect.replace(":", "-")}-{fps}', plan)
        stages, music = make_fixture(root / 'largest-fixture', (4801,) * 4)
        execute('largest-four-stages-4k60', make_plan(stages, fps=60, resolution='2160p', aspect='9:16', music=music), True)
    if args.transitions:
        stages, music = make_fixture(root / 'four-fixture', (16001, 19153, 20777, 24001))
        for fps in (30, 60):
            for mode in ('fade', 'slideleft', 'slideup', 'zoomin', 'wipeleft'):
                execute(f'four-three-{mode}-{fps}', make_plan(stages, fps=fps, modes=(mode,), music=music), True)
        long_stages, long_music = make_fixture(root / 'six-long-fixture', (34225, 43153, 49777, 41601, 48001, 60107))
        short_stages, short_music = make_fixture(root / 'six-short-fixture')
        for fps in (30, 60):
            for fixture_name, fixture_stages, fixture_music in (('long', long_stages, long_music), ('short', short_stages, short_music)):
                plan = make_plan(fixture_stages, fps=fps, music=fixture_music)
                name = f'six-five-{fixture_name}-{fps}'
                final = execute(name, plan, True)
                preview = boundary_plan(plan, 3)
                preview_name = name + '-preview'
                preview_cache = root / 'labels' / preview_name
                report = media.render_v2(preview, root / preview_name, True, preview_cache)
                assert report['mix_sha256'] == final['mix_sha256']
                window = preview['window']
                with wave.open(str(root / name / 'mix.wav'), 'rb') as full:
                    full.setpos(window['startSample'])
                    expected = full.readframes(window['endSample'] - window['startSample'])
                with wave.open(str(root / preview_name / 'audio.wav'), 'rb') as actual:
                    assert actual.readframes(actual.getnframes()) == expected
                results['cases'].append({'name': preview_name, 'report': report, 'full_mix_and_window_pcm_equal': True,
                                          'label_boundary_matches': inspect_label_boundaries(preview, root / preview_name, preview_cache),
                                          'clock': decode_clock(root / preview_name / 'final.mp4', fps, report['window_frame_count'])})
                save()
    results['finished_at'] = time.time()
    save()
    print(json.dumps({'complete': True, 'cases': len(results['cases']), 'root': str(root)}), flush=True)


if __name__ == '__main__':
    main()
