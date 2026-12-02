"""Execute a Node-owned sample/frame plan; this module never requests TTS."""
import argparse
import json
import math
import os
import re
import subprocess
import sys
import wave
from fractions import Fraction
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from media_prototype import VIDEO_RESOLUTIONS, SUBTITLE_MARGINS, write_subtitle_assets
from narration_prepare import file_fact, read_pcm, validate_request, validate_speech_events
from runtime_tools import tool_path
from subtitle_timing import to_srt

SAMPLE_RATE = 48000
FPS = 30
UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}', re.I)


def run(args, **kwargs):
    return subprocess.run(args, check=True, capture_output=True, **kwargs)


def probe(file, count_frames=False):
    args = [tool_path('ffprobe'), '-v', 'error', '-show_streams', '-show_format', '-of', 'json']
    if count_frames:
        args.append('-count_frames')
    return json.loads(run([*args, str(file)], text=True, encoding='utf-8').stdout)


def regular_path(value):
    if not isinstance(value, str) or not Path(value).is_absolute():
        raise ValueError('媒体路径必须是受控绝对文件路径')
    file = Path(value)
    if file.is_symlink() or not file.is_file() or file.absolute() != file.resolve():
        raise ValueError('媒体文件缺失或包含链接')
    return file


def number(value, positive=False):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0 or positive and value <= 0:
        raise ValueError('媒体数字参数无效')
    return value


def integer(value, positive=False):
    number(value, positive)
    if type(value) is not int or value > 2**53 - 1:
        raise ValueError('媒体样本或帧号必须是安全整数')
    return value


def video_facts(file):
    info = probe(file)
    streams = [s for s in info['streams'] if s.get('codec_type') == 'video' and not s.get('disposition', {}).get('attached_pic')]
    if not streams:
        raise ValueError('文件没有有效视频流')
    stream = streams[0]
    duration = None
    try:
        duration = float(Fraction(stream['time_base']) * int(stream['duration_ts']))
    except (KeyError, ValueError, TypeError, ZeroDivisionError):
        try:
            duration = float(stream['duration'])
        except (KeyError, ValueError, TypeError):
            pass
    if duration is None or not math.isfinite(duration) or duration <= 0:
        # Matroska commonly omits stream duration; use video packets, never the
        # container duration which can be extended by a longer audio track.
        packet_info = json.loads(run([tool_path('ffprobe'), '-v', 'error', '-select_streams', str(stream['index']),
            '-show_packets', '-show_entries', 'packet=pts_time,duration_time', '-of', 'json', str(file)], text=True, encoding='utf-8').stdout)
        packets = packet_info.get('packets', [])
        starts, ends = [], []
        for packet in packets:
            try:
                start, length = float(packet['pts_time']), float(packet.get('duration_time', 0))
                if math.isfinite(start) and math.isfinite(length) and length >= 0:
                    starts.append(start)
                    ends.append(start + length)
            except (KeyError, ValueError, TypeError):
                continue
        duration = max(ends) - min(starts) if starts else 0
    width, height = stream.get('width'), stream.get('height')
    if not duration or duration <= 0 or not width or not height:
        raise ValueError('视频流有效时长或画面尺寸无效')
    return {'version': 1, 'duration': duration, 'width': width, 'height': height, 'streamIndex': stream['index']}


def load_artifact(narration, text):
    paths = {role: regular_path(narration.get(field)) for role, field in
             [('raw', 'rawPath'), ('pcm', 'pcmPath'), ('events', 'eventsPath'), ('manifest', 'manifestPath')]}
    if paths['manifest'].stat().st_size > 2 * 1024 * 1024 or paths['events'].stat().st_size > 8 * 1024 * 1024:
        raise ValueError('配音产物记录过大')
    manifest = json.loads(paths['manifest'].read_text(encoding='utf-8'))
    request = validate_request({'version': manifest.get('version'), 'key': manifest.get('key'), 'request': manifest.get('request')})
    if manifest['key'] != narration.get('key') or request['text'] != text:
        raise ValueError('配音产物与当前稿件或内容键不匹配')
    count = read_pcm(paths['pcm'])
    if count != narration.get('sampleCount') or count != manifest.get('sampleCount') or manifest.get('sampleRate') != SAMPLE_RATE or manifest.get('channels') != 1 or manifest.get('sampleFormat') != 's16le':
        raise ValueError('配音产物样本与manifest不匹配')
    for role in ('raw', 'pcm', 'events'):
        if file_fact(paths[role]) != manifest.get('files', {}).get(role):
            raise ValueError('配音产物摘要不匹配：' + role)
    events = json.loads(paths['events'].read_text(encoding='utf-8'))
    validate_speech_events(events, text, count, request)
    return paths, events


def validate_plan(plan):
    if not isinstance(plan, dict) or any(type(plan.get(key)) is not int or plan[key] != value for key, value in
                                          [('version', 1), ('sampleRate', SAMPLE_RATE), ('fps', FPS)]):
        raise ValueError('不支持该媒体计划版本或采样/帧率')
    if not isinstance(plan.get('showTags'), bool) or plan.get('tagPosition') not in ('left', 'center', 'right'):
        raise ValueError('阶段标签配置无效')
    stages = plan.get('stages')
    if not isinstance(stages, list) or not 1 <= len(stages) <= 100:
        raise ValueError('阶段数量必须在1至100之间')
    total = integer(plan.get('totalSamples'), True)
    expected_frames = (total * FPS + SAMPLE_RATE - 1) // SAMPLE_RATE
    if integer(plan.get('totalFrames'), True) != expected_frames:
        raise ValueError('计划总帧数未覆盖完整配音')
    end_sample, end_frame, identifiers, prepared = 0, 0, set(), []
    for index, stage in enumerate(stages):
        if not isinstance(stage, dict) or not UUID.fullmatch(str(stage.get('id', ''))) or stage['id'] in identifiers:
            raise ValueError('阶段标识无效或重复')
        identifiers.add(stage['id'])
        if not isinstance(stage.get('label'), str) or plan['showTags'] and not stage['label'].strip() or not isinstance(stage.get('text'), str) or not stage['text'].strip():
            raise ValueError('阶段标签或口播缺失：' + stage['id'])
        source = stage.get('source', {})
        file = regular_path(source.get('path'))
        facts = video_facts(file)
        start, end = number(source.get('inSeconds')), number(source.get('outSeconds'), True)
        if end <= start or end > facts['duration'] + 1e-6:
            raise ValueError('原片有效区间越界：' + stage['id'])
        paths, events = load_artifact(stage.get('narration', {}), stage['text'])
        count = integer(stage['narration']['sampleCount'], True)
        expected_end = end_sample + count
        expected_frame = expected_frames if index == len(stages) - 1 else (expected_end * FPS * 2 + SAMPLE_RATE) // (SAMPLE_RATE * 2)
        if any(integer(stage.get(key)) != value for key, value in [('startSample', end_sample), ('endSample', expected_end),
                ('startFrame', end_frame), ('endFrame', expected_frame)]) or expected_frame <= end_frame:
            raise ValueError('阶段累计样本/帧边界不一致：' + stage['id'])
        speed = number(stage.get('speed'), True)
        if not math.isclose(speed, (end - start) * SAMPLE_RATE / count, rel_tol=1e-10, abs_tol=1e-12):
            raise ValueError('阶段画面倍率不匹配真实配音：' + stage['id'])
        prepared.append((stage, paths, events, facts))
        end_sample, end_frame = expected_end, expected_frame
    if end_sample != total or end_frame != expected_frames:
        raise ValueError('计划累计终点不一致')
    return prepared


def concatenate_pcm(prepared, output):
    count = 0
    with wave.open(str(output), 'wb') as result:
        result.setparams((1, 2, SAMPLE_RATE, 0, 'NONE', 'not compressed'))
        for stage, paths, _events, _facts in prepared:
            with wave.open(str(paths['pcm']), 'rb') as audio:
                copied = 0
                while block := audio.readframes(262144):
                    result.writeframesraw(block)
                    copied += len(block) // 2
                if copied != stage['narration']['sampleCount']:
                    raise ValueError('配音在拼接期间发生变化')
                count += copied
    return count


def label_image(text, width, height, position, output):
    canvas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    font_path = Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts' / 'msyhbd.ttc'
    font = ImageFont.truetype(str(font_path), max(18, round(height * .026)))
    max_width, lines, line = width * .8, [], ''
    for char in text.strip():
        if char == '\n' or draw.textlength(line + char, font=font) > max_width and line:
            lines.append(line)
            line = '' if char == '\n' else char
        else:
            line += char
    if line:
        lines.append(line)
    if len(lines) > 6:
        raise ValueError('阶段标签过长，请缩短标签')
    rendered = '\n'.join(lines)
    bounds = draw.multiline_textbbox((0, 0), rendered, font=font, spacing=8)
    text_width, text_height, padding = bounds[2] - bounds[0], bounds[3] - bounds[1], max(10, round(width * .016))
    box_width, box_height = text_width + padding * 2, text_height + padding * 2
    x = round(width * .06) if position == 'left' else round((width - box_width) / 2) if position == 'center' else round(width * .94 - box_width)
    y = round(height * .065)
    draw.rounded_rectangle((x, y, x + box_width, y + box_height), radius=padding, fill=(20, 20, 20, 195))
    draw.multiline_text((x + padding - bounds[0], y + padding - bounds[1]), rendered, font=font, fill='white', spacing=8)
    canvas.save(output)


def subtitle_filter(settings):
    font = settings.get('subtitleFont', 'Microsoft YaHei')
    size = settings.get('subtitleSize', 14)
    position, color = settings.get('subtitlePosition', 'bottom'), settings.get('subtitleColor', 'white')
    if font not in ('Microsoft YaHei', 'SimHei', 'SimSun') or size not in (12, 14, 17, 20, 24, 28, 32) or position not in SUBTITLE_MARGINS or color not in ('white', 'yellow'):
        raise ValueError('字幕样式参数无效')
    return 'ass=subtitle.ass'


def render(plan, output):
    prepared = validate_plan(plan)
    settings, assets = plan.get('settings', {}), plan.get('assets', {})
    if not isinstance(settings, dict) or not isinstance(assets, dict) or settings.get('videoAspect', '9:16') not in VIDEO_RESOLUTIONS:
        raise ValueError('媒体设置或比例无效')
    aspect = settings.get('videoAspect', '9:16')
    width, height = VIDEO_RESOLUTIONS[aspect]
    music = regular_path(assets.get('musicPath')) if settings.get('music') else None
    music_speed, music_volume = settings.get('musicSpeed', 1), settings.get('volume', .1)
    music_fade_out = number(settings.get('musicFadeOut', 1.5))
    if music_fade_out > 5:
        raise ValueError('背景音乐淡出必须在0–5秒之间')
    if music and (not .5 <= number(music_speed, True) <= 4 or not 0 <= number(music_volume) <= .5):
        raise ValueError('背景音乐参数无效')
    output = Path(output).absolute()
    if output.exists():
        raise ValueError('输出目录已存在，请指定新的目录')
    output.mkdir(parents=True)
    (output / 'render-plan.json').write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding='utf-8')
    if concatenate_pcm(prepared, output / 'voice.wav') != plan['totalSamples']:
        raise ValueError('实际拼接配音样本数不一致')
    cues = []
    for stage, _paths, events, _facts in prepared:
        for cue in events['cues']:
            cues.append({'text': cue['text'], 'start': math.floor((cue['startSample'] + stage['startSample']) * 1000 / SAMPLE_RATE + .5),
                         'end': math.floor((cue['endSample'] + stage['startSample']) * 1000 / SAMPLE_RATE + .5)})
    subtitles = settings.get('subtitle', True)
    if subtitles:
        (output / 'subtitle.srt').write_text(to_srt(cues), encoding='utf-8')
    mask = (settings.get('subtitleMaskStyle') or {'mode': 'color', 'color': '#000000', 'opacity': 50}) if subtitles and settings.get('subtitleMask', True) else None
    if subtitles:
        subtitle_filter(settings)  # Validate before writing subtitle resources.
        image = regular_path(assets.get('subtitleMaskPath')) if mask and mask.get('mode') == 'image' else None
        write_subtitle_assets(cues, output, width, height, settings.get('subtitleSize', 14), settings.get('subtitlePosition', 'bottom'),
            settings.get('subtitleFont', 'Microsoft YaHei'), settings.get('subtitleColor', 'white'), mask, image)
    print('正在按真实样本时间线合成画面…', file=sys.stderr, flush=True)
    # Each segment is video-only and has an explicit frame count. Audio is
    # concatenated independently so concat cannot pad it at video boundaries.
    segment_files = []
    for index, (stage, _paths, _events, facts) in enumerate(prepared):
        frames = stage['endFrame'] - stage['startFrame']
        source = stage['source']
        filters = (f"setpts=PTS-STARTPTS,trim=start={source['inSeconds']:.12f}:end={source['outSeconds']:.12f},"
                   f"setpts=(PTS-STARTPTS)/{stage['speed']:.15g},"
                   f"scale=w='if(gt(dar,{width}/{height}),{width},max(2,trunc({height}*dar/2)*2))':"
                   f"h='if(gt(dar,{width}/{height}),max(2,trunc({width}/dar/2)*2),{height})',"
                   f"setsar=1,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,fps={FPS},"
                   f"tpad=stop_mode=clone:stop_duration={frames / FPS + 1:.12f},trim=end_frame={frames},setpts=N/({FPS}*TB)")
        target = output / f'segment-{index:03d}.mp4'
        segment_command = [tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-i', str(source['path'])]
        if plan['showTags']:
            filename = output / f'label-{index:03d}.png'
            label_image(stage['label'], width, height, plan['tagPosition'], filename)
            segment_command += ['-loop', '1', '-i', str(filename), '-filter_complex_threads', '1', '-filter_complex',
                f"[0:{facts['streamIndex']}]{filters}[base];[base][1:v]overlay=0:0:shortest=1[v]", '-map', '[v]']
        else:
            segment_command += ['-map', f"0:{facts['streamIndex']}", '-vf', filters]
        run([*segment_command, '-an', '-frames:v', str(frames), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
             '-pix_fmt', 'yuv420p', '-threads', '2', str(target)])
        segment_files.append(target)
    # Only generated constant filenames are put into the concat demuxer list.
    (output / 'segments.txt').write_text(''.join(f"file '{file.name}'\n" for file in segment_files), encoding='utf-8')
    command = [tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-f', 'concat', '-safe', '1', '-i', 'segments.txt', '-i', 'voice.wav']
    video_chain, chains, next_input = '[0:v]setpts=PTS-STARTPTS', [], 2
    if music:
        command += ['-stream_loop', '-1', '-i', str(music)]
        next_input += 1
    if mask:
        # Generated constant PNG names; safe=0 enables the millisecond option.
        command += ['-f', 'concat', '-safe', '0', '-i', 'subtitle-mask.ffconcat']
        video_chain += f'[base];[base][{next_input}:v]overlay=0:0:eof_action=pass'
        next_input += 1
    if subtitles:
        video_chain += ',' + subtitle_filter(settings)
    chains.append(video_chain + ',format=yuv420p[v]')
    if music:
        tempo = f'atempo={min(music_speed, 2)},atempo={max(music_speed / 2, 1)}'
        music_fade = min(music_fade_out, plan['totalSamples'] / SAMPLE_RATE)
        fade_filter = f",afade=t=out:st={max(0, plan['totalSamples'] / SAMPLE_RATE - music_fade):.12f}:d={music_fade:.12f}" if music_fade else ''
        chains.append(f'[2:a]{tempo},volume={music_volume}{fade_filter}[music];[1:a][music]amix=inputs=2:duration=first:normalize=0[a]')
    command += ['-filter_complex_threads', '1', '-filter_complex', ';'.join(chains), '-map', '[v]', '-map', '[a]' if music else '1:a:0',
                '-frames:v', str(plan['totalFrames']), '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-threads', '2',
                '-c:a', 'aac', '-ar', str(SAMPLE_RATE), '-movflags', '+faststart', 'final.mp4']
    run(command, cwd=output)
    info = probe(output / 'final.mp4', count_frames=True)
    video = next(s for s in info['streams'] if s['codec_type'] == 'video')
    audio = next(s for s in info['streams'] if s['codec_type'] == 'audio')
    actual_frames = int(video['nb_read_frames'])
    video_end = float(Fraction(video['time_base']) * int(video['duration_ts']))
    audio_end = float(Fraction(audio['time_base']) * int(audio['duration_ts'])) + float(audio.get('start_time', 0))
    pcm_end = plan['totalSamples'] / SAMPLE_RATE
    tail_error = video_end - pcm_end
    if actual_frames != plan['totalFrames'] or tail_error < -1e-7 or tail_error >= 1 / FPS + 1e-7:
        raise ValueError('实际成片帧数或口播尾差未通过核验')
    decoded = output / 'audio-check.wav'
    run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-i', str(output / 'final.mp4'), '-map', '0:a:0', '-ar', str(SAMPLE_RATE), '-ac', '1', '-c:a', 'pcm_s16le', str(decoded)])
    decoded_count = read_pcm(decoded)
    decoded.unlink()
    if audio_end + 1 / SAMPLE_RATE < pcm_end or audio_end - pcm_end > 1024 / SAMPLE_RATE + 1e-6 or decoded_count < plan['totalSamples']:
        raise ValueError('AAC呈现终点未完整覆盖口播')
    report_stages = [{'id': stage['id'], 'key': stage['narration']['key'], 'sample_count': stage['narration']['sampleCount'],
        'start_sample': stage['startSample'], 'end_sample': stage['endSample'], 'source_in_seconds': stage['source']['inSeconds'],
        'source_out_seconds': stage['source']['outSeconds'], 'speed': stage['speed'], 'start_frame': stage['startFrame'], 'end_frame': stage['endFrame']}
        for stage, _paths, _events, _facts in prepared]
    source_seconds = sum(stage['source']['outSeconds'] - stage['source']['inSeconds'] for stage, *_ in prepared)
    report = {'version': 1, 'sample_rate': SAMPLE_RATE, 'total_samples': plan['totalSamples'], 'total_frames': plan['totalFrames'], 'fps': FPS,
        'stages': report_stages, 'subtitle_end_sample': max((stage['startSample'] + cue['endSample'] for stage, _, events, _ in prepared for cue in events['cues']), default=0) if subtitles else 0,
        'video_frame_count': actual_frames, 'video_end_seconds': video_end, 'audio_presented_end_seconds': audio_end,
        'audio_decoded_sample_count': decoded_count, 'pcm_end_seconds': pcm_end, 'tail_error_seconds': tail_error,
        'source_seconds': source_seconds, 'voice_seconds': pcm_end, 'speed': source_seconds / pcm_end, 'aspect': aspect,
        'width': width, 'height': height, 'subtitle_events': len(cues) if subtitles else 0, 'bgm_speed': music_speed if music else None,
        'bgm_fade_out_seconds': music_fade if music else None,
        'output_seconds': float(info['format']['duration']), 'streams': [{'type': s['codec_type'], 'duration': s.get('duration')} for s in info['streams']]}
    (output / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    for file in segment_files:
        file.unlink()
    (output / 'segments.txt').unlink()
    return report


def main():
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--probe', type=Path)
    group.add_argument('--plan', type=Path)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.probe:
        facts = video_facts(regular_path(str(args.probe)))
        print(json.dumps({key: facts[key] for key in ('version', 'duration', 'width', 'height')}))
    else:
        if args.output is None:
            raise ValueError('缺少成片输出目录')
        plan = json.loads(regular_path(str(args.plan)).read_text(encoding='utf-8'))
        print(json.dumps(render(plan, args.output), ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'多阶段媒体处理失败：{error}', file=sys.stderr)
        sys.exit(1)
