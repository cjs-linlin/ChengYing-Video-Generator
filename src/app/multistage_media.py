"""Execute a Node-owned sample/frame plan; this module never requests TTS."""
from audio_tempo import tempo_filter
import argparse
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import uuid
import wave
from fractions import Fraction
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from media_prototype import VIDEO_RESOLUTIONS, SUBTITLE_MARGINS, write_subtitle_assets
from narration_prepare import file_fact, read_pcm, validate_request, validate_speech_events
from runtime_tools import tool_path
from subtitle_timing import to_srt
from stage6_audio import mix as mix_audio, settings_values as audio_settings, copy_window, pcm_facts
from stage6_transitions import MODES, OUTPUT_SIZES, PREVIEW_SIZES, render_video_layers, chunks_for
from encoder_progress import encode_with_progress
from video_encoder import VideoEncoderSession
from wav_io import scan_wav
from caption_layout import caption_char_limit, split_timed_cues, stage_tag_top
from performance_timing import measure, timed_run

SAMPLE_RATE = 48000
FPS = 30
UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}', re.I)


def run(args, **kwargs):
    return timed_run(args, check=True, capture_output=True, **kwargs)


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
    try:
        sar = float(Fraction(stream.get('sample_aspect_ratio', '1:1').replace(':', '/')))
        if not math.isfinite(sar) or sar <= 0: sar = 1
    except (ValueError, ZeroDivisionError):
        sar = 1
    rotation = next((row.get('rotation', 0) for row in stream.get('side_data_list', []) if 'rotation' in row), stream.get('tags', {}).get('rotate', 0))
    try:
        rotated = round(float(rotation)) % 180 == 90
    except (ValueError, TypeError):
        rotated = False
    display_width, display_height = (height, width * sar) if rotated else (width * sar, height)
    return {'version': 1, 'duration': duration, 'width': width, 'height': height, 'displayWidth': display_width, 'displayHeight': display_height, 'streamIndex': stream['index']}


def load_artifact(narration, text):
    paths = {role: regular_path(narration.get(field)) for role, field in
             [('raw', 'rawPath'), ('pcm', 'pcmPath'), ('events', 'eventsPath'), ('manifest', 'manifestPath')]}
    if paths['manifest'].stat().st_size > 2 * 1024 * 1024 or paths['events'].stat().st_size > 8 * 1024 * 1024:
        raise ValueError('配音产物记录过大')
    manifest = json.loads(paths['manifest'].read_text(encoding='utf-8'))
    request = validate_request({'version': manifest.get('version'), 'key': manifest.get('key'), 'request': manifest.get('request')})
    if manifest['key'] != narration.get('key') or request['text'] != text:
        raise ValueError('配音产物与当前稿件或内容键不匹配')
    try:
        pcm = scan_wav(paths['pcm'])
    except ValueError:
        raise ValueError('配音WAV有效样本数无效或文件截断')
    if pcm['format'] != (1, 1, SAMPLE_RATE, 16, 2):
        raise ValueError('配音必须是48kHz单声道PCM16')
    count = pcm['count']
    if count <= 0 or count > 2**53 - 1:
        raise ValueError('配音WAV有效样本数无效或文件截断')
    if count != narration.get('sampleCount') or count != manifest.get('sampleCount') or manifest.get('sampleRate') != SAMPLE_RATE or manifest.get('channels') != 1 or manifest.get('sampleFormat') != 's16le':
        raise ValueError('配音产物样本与manifest不匹配')
    for role in ('raw', 'pcm', 'events'):
        fact = {'size': pcm['size'], 'sha256': pcm['digest']} if role == 'pcm' else file_fact(paths[role])
        if fact != manifest.get('files', {}).get(role):
            raise ValueError('配音产物摘要不匹配：' + role)
    events = json.loads(paths['events'].read_text(encoding='utf-8'))
    validate_speech_events(events, text, count, request)
    return paths, events


def validate_plan_legacy(plan):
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


LABEL_STYLE_VERSION = 'stage-label-v1'


def _label_dimension(value):
    return 'null' if value is None else str(int(math.floor(float(value) * 1000 + .5)))


def label_key(text, width, height, source_size=None):
    normalized = text.strip()
    source_width, source_height = source_size or (None, None)
    encoded = normalized.encode('utf-8')
    payload = (f'{LABEL_STYLE_VERSION}\n{int(width)}\n{int(height)}\n'
               f'{_label_dimension(source_width)}\n{_label_dimension(source_height)}\n'
               f'{len(encoded)}\n').encode('utf-8') + encoded
    return hashlib.sha256(payload).hexdigest()


def _valid_label_png(path, width, height):
    try:
        file = Path(path)
        if file.is_symlink() or not file.is_file():
            return False
        with file.open('rb') as stream:
            header = stream.read(24)
        return (len(header) == 24 and header[:8] == b'\x89PNG\r\n\x1a\n'
                and header[8:16] == b'\x00\x00\x00\rIHDR'
                and int.from_bytes(header[16:20], 'big') == width
                and int.from_bytes(header[20:24], 'big') == height)
    except OSError:
        return False


def label_cache_dir(value=None):
    root = value or os.environ.get('STUDIO_LABEL_CACHE_DIR') or (Path(tempfile.gettempdir()) / 'chengying-label-cache')
    root = Path(root).absolute()
    root.mkdir(parents=True, exist_ok=True)
    return root


def cached_label_image(text, width, height, position, cache_dir, source_size=None):
    cache_dir = Path(cache_dir)
    key = label_key(text, width, height, source_size)
    target = cache_dir / f'{key}.png'
    if _valid_label_png(target, width, height):
        return target
    temporary = cache_dir / f'.tmp-{key}-{uuid.uuid4().hex}.png'
    try:
        label_image(text, width, height, position, temporary, source_size=source_size)
        if not _valid_label_png(temporary, width, height):
            raise ValueError('阶段标签图片生成无效')
        os.replace(temporary, target)
    finally:
        try:
            temporary.unlink()
        except FileNotFoundError:
            pass
    return target


def validate_label_plan(plan):
    if not isinstance(plan, dict) or type(plan.get('version')) is not int or plan['version'] != 1:
        raise ValueError('阶段标签计划版本无效')
    text, width, height = plan.get('text'), plan.get('width'), plan.get('height')
    if not isinstance(text, str) or len(text) > 30 or not text.strip():
        raise ValueError('阶段标签内容无效')
    allowed = {tuple(size) for aspect in OUTPUT_SIZES.values() for size in aspect.values()}
    if type(width) is not int or type(height) is not int or (width, height) not in allowed:
        raise ValueError('阶段标签输出尺寸无效')
    source_width, source_height = plan.get('sourceWidth'), plan.get('sourceHeight')
    if source_width is None and source_height is None:
        source_size = (None, None)
    elif (isinstance(source_width, bool) or isinstance(source_height, bool)
          or not isinstance(source_width, (int, float)) or not isinstance(source_height, (int, float))
          or not math.isfinite(source_width) or not math.isfinite(source_height)
          or source_width <= 0 or source_height <= 0):
        raise ValueError('阶段标签原片显示尺寸无效')
    else:
        source_size = (source_width, source_height)
    position = plan.get('position', 'center')
    if position not in ('left', 'center', 'right'):
        raise ValueError('阶段标签位置参数无效')
    return text, width, height, position, source_size


@measure('assets.label')
def label_image(text, width, height, position, output, reference_size=None, source_size=None):
    canvas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    font_path = Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts' / 'msyhbd.ttc'
    scale = height / 384
    font = ImageFont.truetype(str(font_path), max(1, round(10 * scale * 4)))
    px, py, line_height = 6 * scale, 4 * scale, 14 * scale
    max_width, lines, line = width * .8 - px * 2, [], ''
    for char in text.strip():
        if char == '\n' or font.getlength(line + char) / 4 > max_width and line:
            lines.append(line)
            line = '' if char == '\n' else char
        else:
            line += char
    if line:
        lines.append(line)
    if len(lines) > 6:
        raise ValueError('阶段标签过长，请缩短标签')
    box_width = max((font.getlength(line) / 4 for line in lines), default=0) + px * 2
    box_height = len(lines) * line_height + py * 2
    # Legacy left/right values remain valid stored data, but presentation now
    # follows the confirmed globally centered safe placement for every stage.
    x = (width - box_width) / 2
    y = stage_tag_top(width, height, box_height, *(source_size or (None, None)))
    box = Image.new('RGBA', (max(1, round(box_width * 4)), max(1, round(box_height * 4))))
    draw = ImageDraw.Draw(box)
    draw.rounded_rectangle((0, 0, box.width - 1, box.height - 1), radius=6 * scale * 4, fill=(255, 249, 233, 245))
    ascent, descent = font.getmetrics()
    baseline = (line_height * 4 - ascent - descent) / 2 + ascent
    for index, line in enumerate(lines):
        draw.text(((box.width - font.getlength(line)) / 2, py * 4 + baseline + index * line_height * 4), line, font=font, fill=(37, 41, 43), anchor='ls')
    canvas.paste(box.resize((max(1, round(box_width)), max(1, round(box_height))), Image.Resampling.LANCZOS), (round(x), round(y)))
    canvas.save(output)


def subtitle_filter(settings):
    font = settings.get('subtitleFont', 'Microsoft YaHei')
    size = settings.get('subtitleSize', 14)
    position, color = settings.get('subtitlePosition', 'bottom'), settings.get('subtitleColor', 'white')
    if font not in ('Microsoft YaHei', 'SimHei', 'SimSun') or size not in (12, 14, 17, 20, 24, 28, 32) or position not in SUBTITLE_MARGINS or color not in ('white', 'yellow'):
        raise ValueError('字幕样式参数无效')
    return 'ass=subtitle.ass'


def render_legacy(plan, output, label_cache_dir_value=None):
    prepared = validate_plan_legacy(plan)
    settings, assets = plan.get('settings', {}), plan.get('assets', {})
    if not isinstance(settings, dict) or not isinstance(assets, dict) or settings.get('videoAspect', '9:16') not in VIDEO_RESOLUTIONS:
        raise ValueError('媒体设置或比例无效')
    aspect = settings.get('videoAspect', '9:16')
    width, height = VIDEO_RESOLUTIONS[aspect]
    label_cache = label_cache_dir(label_cache_dir_value) if plan['showTags'] else None
    music = regular_path(assets.get('musicPath')) if settings.get('music') else None
    music_speed, music_volume = settings.get('musicSpeed', 1), settings.get('volume', .1)
    music_fade_out = number(settings.get('musicFadeOut', 1.5))
    if music_fade_out > 5:
        raise ValueError('背景音乐淡出必须在0–5秒之间')
    if music and (not .5 <= number(music_speed, True) <= 16 or not 0 <= number(music_volume) <= 5):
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
        for cue in split_timed_cues(events['cues'], caption_char_limit(width, height, settings.get('subtitleSize', 14))):
            cues.append({'text': cue['text'].strip(), 'start': math.floor((cue['startSample'] + stage['startSample']) * 1000 / SAMPLE_RATE + .5),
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
            filename = cached_label_image(stage['label'], width, height, plan['tagPosition'], label_cache, source_size=(facts['displayWidth'], facts['displayHeight']))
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
        tempo = tempo_filter(music_speed)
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


def validate_plan(plan, boundary=False):
    if not isinstance(plan, dict) or type(plan.get('version')) is not int:
        raise ValueError('媒体计划版本无效')
    if plan['version'] == 1 and not boundary:
        return validate_plan_legacy(plan)
    if plan['version'] != 2 or plan.get('purpose') != ('preview' if boundary else 'production'):
        raise ValueError('不支持该媒体计划版本或用途')
    if type(plan.get('sampleRate')) is not int or plan['sampleRate'] != SAMPLE_RATE or type(plan.get('fps')) is not int or plan['fps'] not in (30, 60):
        raise ValueError('媒体采样率或帧率无效')
    fps, settings, assets = plan['fps'], plan.get('settings'), plan.get('assets')
    audio_settings(settings, assets, regular_path)
    aspect = settings.get('videoAspect', '9:16')
    resolution = settings.get('outputResolution', '1080p')
    if resolution not in OUTPUT_SIZES or aspect not in OUTPUT_SIZES[resolution] or type(settings.get('outputFps', 30)) is not int or settings.get('outputFps', 30) != fps:
        raise ValueError('输出分辨率、画幅或帧率无效')
    dimensions = PREVIEW_SIZES[aspect] if boundary else OUTPUT_SIZES[resolution][aspect]
    if any(type(plan.get(key)) is not int or plan[key] != value for key, value in zip(('width', 'height'), dimensions)):
        raise ValueError('媒体像素不符合用途与输出档位')
    if not isinstance(plan.get('showTags'), bool) or plan.get('tagPosition') not in ('left', 'center', 'right'):
        raise ValueError('阶段标签配置无效')
    stages, transitions = plan.get('stages'), plan.get('transitions')
    if not isinstance(stages, list) or not 1 <= len(stages) <= 100 or not isinstance(transitions, list) or len(transitions) != len(stages) - 1:
        raise ValueError('阶段或转场数量无效')
    total = integer(plan.get('totalSamples'), True)
    expected_frames = (total * fps + SAMPLE_RATE - 1) // SAMPLE_RATE
    if integer(plan.get('totalFrames'), True) != expected_frames or total * fps * 2 > 2**53 - 1:
        raise ValueError('计划总帧数未覆盖完整配音或超过安全范围')
    end_sample, end_frame, identifiers, prepared = 0, 0, set(), []
    facts_by_path = {}
    for index, stage in enumerate(stages):
        if not isinstance(stage, dict) or not UUID.fullmatch(str(stage.get('id', ''))) or stage['id'] in identifiers:
            raise ValueError('阶段标识无效或重复')
        identifiers.add(stage['id'])
        if not isinstance(stage.get('label'), str) or plan['showTags'] and not stage['label'].strip() or not isinstance(stage.get('text'), str) or not stage['text'].strip():
            raise ValueError('阶段标签或口播缺失：' + stage['id'])
        source = stage.get('source', {})
        file = regular_path(source.get('path'))
        facts = facts_by_path.get(str(file))
        if facts is None:
            facts = video_facts(file)
            facts_by_path[str(file)] = facts
        start, end = number(source.get('inSeconds')), number(source.get('outSeconds'), True)
        if end <= start or end > facts['duration'] + 1e-6:
            raise ValueError('原片有效区间越界：' + stage['id'])
        paths, events = load_artifact(stage.get('narration', {}), stage['text'])
        count = integer(stage['narration']['sampleCount'], True)
        expected_end = end_sample + count
        expected_frame = expected_frames if index == len(stages) - 1 else (expected_end * fps * 2 + SAMPLE_RATE) // (SAMPLE_RATE * 2)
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
    for index, row in enumerate(transitions):
        left, right = stages[index:index + 2]
        if not isinstance(row, dict) or row.get('mode') not in MODES:
            raise ValueError('转场模式无效')
        seconds = number(row.get('requestedDurationSeconds'), True)
        if not .1 <= seconds <= 2:
            raise ValueError('转场请求时长无效')
        requested = math.floor(seconds * fps + .5)
        limit = min(left['endFrame'] - left['startFrame'], right['endFrame'] - right['startFrame']) // 2
        duration = min(requested, limit) if row['mode'] != 'none' else 0
        effective = row['mode'] if duration >= 2 else 'none'
        reason = None if row['mode'] == 'none' else 'TOO_SHORT' if duration < 2 else 'SHORT_STAGE_LIMIT' if duration < requested else None
        duration = duration if duration >= 2 else 0
        pre, post, boundary_frame = duration // 2, duration - duration // 2, left['endFrame']
        expected = {'leftStageId': left['id'], 'rightStageId': right['id'], 'mode': row['mode'],
                    'requestedDurationSeconds': seconds, 'requestedFrames': requested, 'effectiveMode': effective,
                    'effectiveFrames': duration, 'preFrames': pre, 'postFrames': post, 'boundaryFrame': boundary_frame,
                    'startFrame': boundary_frame - pre, 'endFrame': boundary_frame + post, 'reason': reason}
        if set(row) != set(expected) or any(row.get(key) != value or isinstance(value, int) and type(row.get(key)) is not int for key, value in expected.items()):
            raise ValueError('转场实际窗口与累计帧预算不匹配：' + left['id'])
    chunks_for(plan)
    if boundary:
        full = plan.get('previewKind') == 'publish'
        selected = next((row for row in transitions if row['leftStageId'] == plan.get('leftStageId')), None)
        if plan.get('mode') != 'mix' or (not full and selected is None) or (full and 'leftStageId' in plan):
            raise ValueError('音画预览选择或混音模式无效')
        start = 0 if full else max(0, selected['startFrame'] - fps)
        end = expected_frames if full else min(expected_frames, selected['endFrame'] + fps)
        window = {'startFrame': start, 'endFrame': end, 'startSample': start * SAMPLE_RATE // fps,
                  'endSample': min(total, end * SAMPLE_RATE // fps)}
        if plan.get('window') != window or any(type(plan['window'].get(key)) is not int for key in window):
            raise ValueError('边界预览窗口不符合全局时间线')
    return prepared


def fresh_output(output, plan):
    output = Path(output).absolute()
    if output.exists():
        raise ValueError('输出目录已存在，请指定新的目录')
    output.mkdir(parents=True)
    (output / 'render-plan.json').write_text(json.dumps(plan, ensure_ascii=False, indent=2), encoding='utf-8')
    return output


def validate_audio_plan(plan):
    if not isinstance(plan, dict) or type(plan.get('version')) is not int or plan['version'] != 2 or plan.get('purpose') != 'preview' or type(plan.get('sampleRate')) is not int or plan['sampleRate'] != SAMPLE_RATE:
        raise ValueError('音频计划版本、用途或采样率无效')
    if plan.get('mode') not in ('voice', 'music', 'mix') or plan.get('durationBasis') not in ('project', 'track-preview'):
        raise ValueError('音频预览模式或时长来源无效')
    _voice, _volume, music_speed, _fade, music = audio_settings(plan.get('settings'), plan.get('assets'), regular_path, plan['mode'])
    total = integer(plan.get('totalSamples'), True)
    window = plan.get('window')
    if not isinstance(window, dict) or set(window) != {'startSample', 'endSample'} or not 0 <= integer(window.get('startSample')) < integer(window.get('endSample'), True) <= total:
        raise ValueError('音频预览窗口无效')
    stages, prepared, cursor, identifiers = plan.get('stages'), [], 0, set()
    if not isinstance(stages, list) or len(stages) > 100:
        raise ValueError('音频阶段数量无效')
    if plan['durationBasis'] == 'track-preview':
        if stages or plan['mode'] != 'music' or total > SAMPLE_RATE * 10 or window != {'startSample': 0, 'endSample': total}:
            raise ValueError('独立曲目预览只能是最多10秒的音乐')
        info = probe(music)
        audio = next((stream for stream in info.get('streams', []) if stream.get('codec_type') == 'audio'), None)
        if audio is None:
            raise ValueError('音乐文件没有音轨')
        duration = number(float(audio.get('duration') or info.get('format', {}).get('duration', 0)), True)
        expected = max(1, math.floor(min(10, duration / music_speed) * SAMPLE_RATE))
        if total != expected:
            raise ValueError('独立音乐预览样本预算不符合真实曲长')
        return prepared
    if not stages:
        raise ValueError('当前口播尚未全部准备完成')
    for stage in stages:
        if not isinstance(stage, dict) or not UUID.fullmatch(str(stage.get('id', ''))) or stage['id'] in identifiers:
            raise ValueError('音频阶段标识无效或重复')
        identifiers.add(stage['id'])
        if not isinstance(stage.get('text'), str) or not stage['text'].strip():
            raise ValueError('音频阶段稿件缺失')
        paths, events = load_artifact(stage.get('narration', {}), stage['text'])
        count = integer(stage['narration']['sampleCount'], True)
        if integer(stage.get('startSample')) != cursor or integer(stage.get('endSample'), True) != cursor + count:
            raise ValueError('音频阶段累计样本边界无效')
        prepared.append((stage, paths, events, None))
        cursor += count
    if cursor != total:
        raise ValueError('音频全稿总样本无效')
    return prepared


@measure('media.render_audio')
def render_audio(plan, output):
    prepared = validate_audio_plan(plan)
    output = fresh_output(output, plan)
    print('正在准备全稿混音…', file=sys.stderr, flush=True)
    facts = mix_audio(prepared, plan['settings'], plan['assets'], output, plan['totalSamples'], regular_path, plan['mode'])
    window = plan['window']
    copy_window(output / 'mix.wav', output / 'audio.wav', window['startSample'], window['endSample'])
    report = {'version': 2, 'sample_rate': SAMPLE_RATE, 'total_samples': plan['totalSamples'],
              'sample_count': window['endSample'] - window['startSample'], 'global_start_sample': window['startSample'],
              'duration_basis': plan['durationBasis'], **facts}
    (output / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    return report


@measure('media.render_video')
def render_v2(plan, output, boundary=False, label_cache_dir_value=None):
    prepared = validate_plan(plan, boundary)
    output = fresh_output(output, plan)
    label_cache = label_cache_dir(label_cache_dir_value) if plan['showTags'] else None
    label_listing = None
    fps, width, height, settings = plan['fps'], plan['width'], plan['height'], plan['settings']
    window = plan['window'] if boundary else {'startFrame': 0, 'endFrame': plan['totalFrames'], 'startSample': 0, 'endSample': plan['totalSamples']}
    frame_count = window['endFrame'] - window['startFrame']
    sample_count = window['endSample'] - window['startSample']
    print('正在准备全稿混音…', file=sys.stderr, flush=True)
    mix_facts = mix_audio(prepared, settings, plan['assets'], output, plan['totalSamples'], regular_path)
    audio_file = 'audio.wav' if boundary else 'mix.wav'
    if boundary:
        copy_window(output / 'mix.wav', output / audio_file, window['startSample'], window['endSample'])
    global_cues = [{'text': cue['text'].strip(), 'start': math.floor((cue['startSample'] + stage['startSample']) * 1000 / SAMPLE_RATE + .5),
                    'end': math.floor((cue['endSample'] + stage['startSample']) * 1000 / SAMPLE_RATE + .5)}
                   for stage, _, events, _ in prepared for cue in split_timed_cues(events['cues'], caption_char_limit(width, height, settings.get('subtitleSize', 14)))]
    subtitles = settings.get('subtitle', True)
    mask = (settings.get('subtitleMaskStyle') or {'mode': 'color', 'color': '#000000', 'opacity': 50}) if subtitles and settings.get('subtitleMask', True) else None
    # Keep the global centisecond subtitle phase: render global assets and shift
    # only their presentation timestamps, instead of rounding local cues again.
    if subtitles:
        subtitle_filter(settings)
        (output / 'subtitle.srt').write_text(to_srt(global_cues), encoding='utf-8')
        image = regular_path(plan['assets'].get('subtitleMaskPath')) if mask and mask.get('mode') == 'image' else None
        write_subtitle_assets(global_cues, output, width, height, settings.get('subtitleSize', 14), settings.get('subtitlePosition', 'bottom'),
                              settings.get('subtitleFont', 'Microsoft YaHei'), settings.get('subtitleColor', 'white'), mask, image)
    print('正在逐边界合成画面…', file=sys.stderr, flush=True)
    session = VideoEncoderSession()
    layers = render_video_layers(plan, prepared, output, encode_with_progress, probe, session, window['startFrame'], window['endFrame'])
    files, cores, chunk_evidence = layers.get('files', []), layers['cores'], layers['evidence']
    command = [tool_path('ffmpeg'), '-nostdin', '-v', 'error']
    if layers['mode'] == 'direct':
        command += ['-i', audio_file]
        for core in layers['core_inputs']:
            command += ['-i', core.name]
        next_input, chains = 1 + len(layers['core_inputs']), list(layers['chains'])
        # MP4 concat durations are expressed in microseconds. Even a sub-frame
        # timestamp remainder can make framesync choose the previous tag at B.
        # Rebuild the one integer frame clock before every final overlay.
        video_chain = f'[base]settb=1/{fps},setpts=N'
    else:
        (output / 'segments.txt').write_text(''.join(f"file '{file.name}'\n" for file in files), encoding='utf-8')
        command += ['-f', 'concat', '-safe', '1', '-i', 'segments.txt', '-i', audio_file]
        next_input, chains = 2, []
        video_chain = f'[0:v]settb=1/{fps},setpts=N'
    try:
        if plan['showTags']:
            labels = []
            for index, (stage, _paths, _events, source_facts) in enumerate(prepared):
                start, end = max(stage['startFrame'], window['startFrame']), min(stage['endFrame'], window['endFrame'])
                if end <= start:
                    continue
                filename = cached_label_image(stage['label'], width, height, plan['tagPosition'], label_cache, source_size=(source_facts['displayWidth'], source_facts['displayHeight']))
                labels.append((filename.name, end - start))
            listing = 'ffconcat version 1.0\n' + ''.join(f"file '{name}'\noption framerate {fps}\nduration {frames / fps:.12f}\n" for name, frames in labels)
            listing += f"file '{labels[-1][0]}'\noption framerate {fps}\n"
            label_listing = label_cache / f'.render-{uuid.uuid4().hex}.ffconcat'
            label_listing.write_text(listing, encoding='utf-8')
            command += ['-f', 'concat', '-safe', '0', '-i', str(label_listing)]
            chains.append(f'[{next_input}:v]fps={fps},trim=end_frame={frame_count},setpts=N/({fps}*TB)[tags]')
            video_chain += '[base0];[base0][tags]overlay=0:0:eof_action=pass'
            next_input += 1
        # Give final overlays global PTS so ASS and the existing mask retain exactly
        # the same phase as production, then return the muxed stream to local PTS.
        video_chain += f",settb=1/{fps},setpts=N+{window['startFrame']}"
        if mask:
            command += ['-f', 'concat', '-safe', '0', '-i', 'subtitle-mask.ffconcat']
            video_chain += f'[base1];[base1][{next_input}:v]overlay=0:0:eof_action=pass'
            next_input += 1
        if subtitles:
            video_chain += ',' + subtitle_filter(settings)
        chains.append(video_chain + f',settb=1/{fps},setpts=N,fps={fps},format=yuv420p[v]')
        audio_input = 0 if layers['mode'] == 'direct' else 1
        final_arguments = [*command[4:], '-filter_complex_threads', '1', '-filter_complex', ';'.join(chains),
                           '-map', '[v]', '-map', f'{audio_input}:a:0']
        print('正在编码完整音画…', file=sys.stderr, flush=True)
        session.encode(encode_with_progress, final_arguments, output / 'final.mp4', frame_count,
                       tail=['-c:a', 'aac', '-ar', str(SAMPLE_RATE), '-movflags', '+faststart'],
                       video_only=False, cwd=output)
    finally:
        if label_listing is not None:
            try:
                label_listing.unlink()
            except FileNotFoundError:
                pass
    print('正在核验音轨、帧数与完整时长…', file=sys.stderr, flush=True)
    info = probe(output / 'final.mp4', count_frames=True)
    video = next(stream for stream in info['streams'] if stream['codec_type'] == 'video')
    audio = next(stream for stream in info['streams'] if stream['codec_type'] == 'audio')
    actual_frames = int(video['nb_read_frames'])
    video_end = float(Fraction(video['time_base']) * int(video['duration_ts']))
    audio_end = float(Fraction(audio['time_base']) * int(audio['duration_ts'])) + float(audio.get('start_time', 0))
    pcm_end = sample_count / SAMPLE_RATE
    tail_error = video_end - pcm_end
    if actual_frames != frame_count or video['width'] != width or video['height'] != height or video.get('pix_fmt') != 'yuv420p' or Fraction(video['avg_frame_rate']) != fps or Fraction(video['r_frame_rate']) != fps or tail_error < -1e-7 or tail_error >= 1 / fps + 1e-7:
        raise ValueError('实际成片尺寸、帧率、帧数、像素格式或口播尾差未通过核验')
    decoded = output / 'audio-check.wav'
    run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-i', str(output / 'final.mp4'), '-map', '0:a:0', '-ar', str(SAMPLE_RATE), '-ac', '1', '-c:a', 'pcm_s16le', str(decoded)])
    decoded_count = read_pcm(decoded)
    decoded.unlink()
    if audio_end + 1 / SAMPLE_RATE < pcm_end or audio_end - pcm_end > 1024 / SAMPLE_RATE + 1e-6 or decoded_count < sample_count:
        raise ValueError('AAC呈现终点未完整覆盖口播')
    report_stages = [{'id': stage['id'], 'key': stage['narration']['key'], 'sample_count': stage['narration']['sampleCount'],
                     'start_sample': stage['startSample'], 'end_sample': stage['endSample'], 'source_in_seconds': stage['source']['inSeconds'],
                     'source_out_seconds': stage['source']['outSeconds'], 'speed': stage['speed'],
                     'start_frame': stage['startFrame'], 'end_frame': stage['endFrame']} for stage, *_ in prepared]
    source_seconds = sum(stage['source']['outSeconds'] - stage['source']['inSeconds'] for stage, *_ in prepared)
    report = {'version': 2, 'sample_rate': SAMPLE_RATE, 'total_samples': plan['totalSamples'], 'total_frames': plan['totalFrames'], 'fps': fps,
              'stages': report_stages, 'transitions': plan['transitions'], 'chunks': chunk_evidence,
              'subtitle_end_sample': max((stage['startSample'] + cue['endSample'] for stage, _, events, _ in prepared for cue in events['cues']), default=0) if subtitles else 0,
              'video_frame_count': actual_frames, 'video_end_seconds': video_end, 'audio_presented_end_seconds': audio_end,
              'audio_decoded_sample_count': decoded_count, 'pcm_end_seconds': pcm_end, 'tail_error_seconds': tail_error,
              'source_seconds': source_seconds, 'voice_seconds': plan['totalSamples'] / SAMPLE_RATE,
              'speed': source_seconds * SAMPLE_RATE / plan['totalSamples'], 'aspect': settings.get('videoAspect', '9:16'),
              'width': video['width'], 'height': video['height'], 'r_frame_rate': video['r_frame_rate'],
              'avg_frame_rate': video['avg_frame_rate'], 'time_base': video['time_base'],
              'subtitle_events': len(global_cues) if subtitles else 0, **mix_facts,
              'video_encoder': session.selected, 'video_encoder_attempts': list(session.attempts),
              'video_pixel_format': video.get('pix_fmt'), 'composition_mode': layers['mode'],
              'output_seconds': float(info['format']['duration']), 'streams': [{'type': stream['codec_type'], 'duration': stream.get('duration')} for stream in info['streams']]}
    if boundary:
        selected = next((row for row in plan['transitions'] if row['leftStageId'] == plan.get('leftStageId')), None)
        report.update({'global_start_frame': window['startFrame'], 'global_start_sample': window['startSample'],
                       'local_boundary_frame': selected['boundaryFrame'] - window['startFrame'] if selected else None,
                       'window_frame_count': frame_count, 'sample_count': sample_count, 'duration_basis': 'project'})
    (output / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    for file in list(files) + list(cores.values()):
        file.unlink()
    if layers['mode'] == 'chunked':
        (output / 'segments.txt').unlink()
    return report


def render(plan, output, label_cache_dir_value=None):
    if isinstance(plan, dict) and type(plan.get('version')) is int and plan['version'] == 1:
        return render_legacy(plan, output, label_cache_dir_value)
    return render_v2(plan, output, False, label_cache_dir_value)


def main():
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--probe', type=Path)
    group.add_argument('--plan', type=Path)
    group.add_argument('--audio-plan', type=Path)
    group.add_argument('--boundary-plan', type=Path)
    group.add_argument('--publish-plan', type=Path)
    group.add_argument('--label-plan', type=Path)
    parser.add_argument('--output', type=Path)
    parser.add_argument('--label-cache', type=Path)
    args = parser.parse_args()
    if args.probe:
        facts = video_facts(regular_path(str(args.probe)))
        print(json.dumps({key: facts[key] for key in ('version', 'duration', 'width', 'height', 'displayWidth', 'displayHeight')}))
    else:
        if args.output is None:
            raise ValueError('缺少成片输出目录')
        if args.label_plan:
            plan = json.loads(regular_path(str(args.label_plan)).read_text(encoding='utf-8'))
            text, width, height, position, source_size = validate_label_plan(plan)
            label_image(text, width, height, position, args.output, source_size=source_size)
            print(json.dumps({'version': 1, 'key': label_key(text, width, height, source_size), 'width': width, 'height': height}))
            return
        plan_path = args.audio_plan or args.boundary_plan or args.publish_plan or args.plan
        plan = json.loads(regular_path(str(plan_path)).read_text(encoding='utf-8'))
        if args.publish_plan and plan.get('previewKind') != 'publish':
            raise ValueError('发布预览用途无效')
        cache_dir = args.label_cache
        result = (render_audio(plan, args.output) if args.audio_plan
                  else render_v2(plan, args.output, True, cache_dir) if args.boundary_plan or args.publish_plan
                  else render(plan, args.output, cache_dir))
        print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'多阶段媒体处理失败：{error}', file=sys.stderr)
        sys.exit(1)
