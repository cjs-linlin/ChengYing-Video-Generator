"""Offline, exact-sample stage6 fixtures. Never invokes a provider or user data."""
import array
import copy
import hashlib
import json
import math
import subprocess
import sys
import uuid
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import multistage_media as media
from narration_prepare import file_fact
from subtitle_timing import prepare_events
from runtime_tools import tool_path
from stage6_transitions import OUTPUT_SIZES, PREVIEW_SIZES


def ffmpeg(*args):
    return subprocess.run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', *map(str, args)], check=True, capture_output=True)


def make_fixture(root, counts=(34225, 43153, 49777, 1601, 48001, 60107)):
    root = Path(root).resolve()
    root.mkdir(parents=True, exist_ok=True)
    stages = []
    colors = ('red', 'green', 'blue', 'yellow', 'magenta', 'cyan')
    input_fps = ('12', '24', '25', '30000/1001', '60', '29')
    for index, count in enumerate(counts):
        folder = root / f'narration-{index}'
        folder.mkdir()
        text = f'阶段{index + 1}尾词。'
        request = {'version': 1, 'provider': 'edge', 'providerVersion': 1, 'text': text,
                   'voice': 'zh-CN-XiaoxiaoNeural', 'ratePercent': 0, 'sampleRate': 48000,
                   'channels': 1, 'sampleFormat': 's16le', 'eventVersion': 1}
        key = hashlib.sha256(json.dumps(request, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
        samples = array.array('h', (round(2200 * math.sin(2 * math.pi * (300 + index * 100) * n / 48000)) for n in range(count)))
        for position in (0, count // 2, count - 1):
            samples[position] = 24000
        with wave.open(str(folder / 'voice.wav'), 'wb') as output:
            output.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
            output.writeframes(samples.tobytes())
        ffmpeg('-i', folder / 'voice.wav', '-c:a', 'libmp3lame', folder / 'raw.mp3')
        events = prepare_events(text, [{'type': 'WordBoundary', 'text': text.rstrip('。'), 'offset': 0,
                                       'duration': int((count - 1) * 10_000_000 / 48000)}], count)
        (folder / 'events.json').write_text(json.dumps(events, ensure_ascii=False), encoding='utf-8')
        manifest = {'version': 1, 'key': key, 'request': request, 'sampleRate': 48000, 'channels': 1,
                    'sampleFormat': 's16le', 'sampleCount': count,
                    'files': {role: file_fact(folder / name) for role, name in [('raw', 'raw.mp3'), ('pcm', 'voice.wav'), ('events', 'events.json')]}}
        (folder / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False), encoding='utf-8')
        source = root / f'source-{index}.mp4'
        size = '160x120' if index % 2 == 0 else '120x160'
        # Frame numbers visibly prove the source clock; each stage also has a
        # distinct solid colour and source fps, including fractional 29.97.
        vf = f"drawtext=fontfile='C\\:/Windows/Fonts/arial.ttf':text='S{index + 1} F%{{n}}':x=8:y=8:fontsize=18:fontcolor=white"
        extra = []
        if index % 6 == 5:
            # Keep source PTS while dropping a nonuniform sequence of frames.
            # This is a true VFR source, not a changed nominal fps label.
            vf += ",select='not(mod(n,2))+not(mod(n,5))'"
            extra = ['-fps_mode', 'vfr']
        ffmpeg('-f', 'lavfi', '-i', f'color=c={colors[index % 6]}:s={size}:r={input_fps[index % 6]}:d=1.1',
               '-vf', vf, *extra, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source)
        stages.append({'id': str(uuid.uuid4()), 'label': f'阶段{index + 1}', 'text': text,
                       'source': {'path': str(source), 'inSeconds': .1, 'outSeconds': .9},
                       'narration': {'key': key, 'sampleCount': count, 'rawPath': str(folder / 'raw.mp3'),
                                     'pcmPath': str(folder / 'voice.wav'), 'eventsPath': str(folder / 'events.json'),
                                     'manifestPath': str(folder / 'manifest.json')}})
    music = root / 'music.wav'
    ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=711:sample_rate=48000:duration=0.21', '-c:a', 'pcm_s16le', music)
    return stages, music


def make_plan(stages, fps=30, modes=('fade', 'slideleft', 'slideup', 'zoomin', 'wipeleft'), resolution='1080p', aspect='1:1', music=None):
    stages = copy.deepcopy(stages)
    total = sum(stage['narration']['sampleCount'] for stage in stages)
    total_frames = (total * fps + 47999) // 48000
    cursor = frame = 0
    for index, stage in enumerate(stages):
        count = stage['narration']['sampleCount']
        end = cursor + count
        end_frame = total_frames if index == len(stages) - 1 else (end * fps * 2 + 48000) // 96000
        stage.update({'startSample': cursor, 'endSample': end, 'startFrame': frame, 'endFrame': end_frame,
                      'speed': (stage['source']['outSeconds'] - stage['source']['inSeconds']) * 48000 / count})
        cursor, frame = end, end_frame
    transitions = []
    for index in range(len(stages) - 1):
        left, right = stages[index:index + 2]
        mode, requested = modes[index % len(modes)], math.floor(.5 * fps + .5)
        duration = min(requested, min(left['endFrame'] - left['startFrame'], right['endFrame'] - right['startFrame']) // 2) if mode != 'none' else 0
        reason = None if mode == 'none' else 'TOO_SHORT' if duration < 2 else 'SHORT_STAGE_LIMIT' if duration < requested else None
        duration = duration if duration >= 2 else 0
        pre, post, boundary = duration // 2, duration - duration // 2, left['endFrame']
        transitions.append({'leftStageId': left['id'], 'rightStageId': right['id'], 'mode': mode,
                            'requestedDurationSeconds': .5, 'requestedFrames': requested,
                            'effectiveMode': mode if duration else 'none', 'effectiveFrames': duration,
                            'preFrames': pre, 'postFrames': post, 'boundaryFrame': boundary,
                            'startFrame': boundary - pre, 'endFrame': boundary + post, 'reason': reason})
    width, height = OUTPUT_SIZES[resolution][aspect]
    return {'version': 2, 'purpose': 'production', 'sampleRate': 48000, 'fps': fps,
            'width': width, 'height': height, 'totalSamples': total, 'totalFrames': total_frames,
            'showTags': True, 'tagPosition': 'left', 'settings': {'videoAspect': aspect,
            'outputResolution': resolution, 'outputFps': fps, 'voiceVolume': .5, 'subtitle': True,
            'subtitleMask': True, 'subtitleMaskStyle': {'mode': 'color', 'color': '#000000', 'opacity': 50},
            'music': bool(music), 'volume': .15, 'musicSpeed': 1.5, 'musicFadeOut': 1.5},
            'assets': {'musicPath': str(music) if music else None, 'subtitleMaskPath': None},
            'stages': stages, 'transitions': transitions}


def boundary_plan(plan, index=0):
    plan = copy.deepcopy(plan)
    plan['purpose'] = 'preview'
    plan['width'], plan['height'] = PREVIEW_SIZES[plan['settings']['videoAspect']]
    transition = plan['transitions'][index]
    start, end = max(0, transition['startFrame'] - plan['fps']), min(plan['totalFrames'], transition['endFrame'] + plan['fps'])
    plan.update({'leftStageId': transition['leftStageId'], 'mode': 'mix',
                 'window': {'startFrame': start, 'endFrame': end, 'startSample': start * 48000 // plan['fps'],
                            'endSample': min(plan['totalSamples'], end * 48000 // plan['fps'])}})
    return plan


def audio_plan(plan, mode='mix', start=0, end=None):
    return {'version': 2, 'purpose': 'preview', 'sampleRate': 48000, 'totalSamples': plan['totalSamples'],
            'mode': mode, 'durationBasis': 'project', 'window': {'startSample': start, 'endSample': plan['totalSamples'] if end is None else end},
            'settings': copy.deepcopy(plan['settings']), 'assets': copy.deepcopy(plan['assets']),
            'stages': [{key: copy.deepcopy(stage[key]) for key in ('id', 'text', 'startSample', 'endSample', 'narration')} for stage in plan['stages']]}
