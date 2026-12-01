"""Single-clip media proof of concept; original assets remain untouched."""
import argparse
import asyncio
import json
import math
import re
import subprocess
import sys
from pathlib import Path

import edge_tts
from PIL import Image, ImageOps
from subtitle_timing import build_cues, to_srt

VIDEO_RESOLUTIONS = {'9:16': (1080, 1920), '16:9': (1920, 1080), '4:3': (1440, 1080), '1:1': (1080, 1080), '3:4': (1080, 1440)}
SUBTITLE_MARGINS = {'low': 12, 'bottom': 25, 'raised': 45, 'higher': 65}


def render_subtitle_mask(width, height, size, position, mode, color, opacity, image_path=None):
    """Full-width strip behind subtitles. Image alpha is multiplied by opacity."""
    if mode not in ('color', 'image') or not re.fullmatch(r'#[0-9a-fA-F]{6}', color) or not math.isfinite(opacity) or not 0 <= opacity <= 100:
        raise ValueError('字幕蒙版设置无效')
    band_height = max(1, round((size * 2.2 + 8) * height / 384))
    margin = round(SUBTITLE_MARGINS[position] * height / 384)
    y = max(0, height - margin - band_height)
    if mode == 'image':
        if not image_path:
            raise ValueError('请先选择字幕蒙版图片')
        with Image.open(image_path) as source:
            band = ImageOps.fit(ImageOps.exif_transpose(source).convert('RGBA'), (width, band_height), method=Image.Resampling.LANCZOS)
        band.putalpha(band.getchannel('A').point(lambda a: round(a * opacity / 100)))
    else:
        rgb = tuple(int(color[i:i+2], 16) for i in (1, 3, 5))
        band = Image.new('RGBA', (width, band_height), (*rgb, round(255 * opacity / 100)))
    canvas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    canvas.paste(band, (0, y))
    return canvas


def run(cmd, **kwargs):
    return subprocess.run(cmd, check=True, **kwargs)


def probe(path):
    p = run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(path)], capture_output=True, text=True, encoding='utf-8')
    return json.loads(p.stdout)


def duration(path):
    value = float(probe(path)['format']['duration'])
    if not math.isfinite(value) or value <= 0:
        raise ValueError('媒体时长无效')
    return value


def speed_for(video, audio, padding=0.1):
    if not all(math.isfinite(x) and x > 0 for x in (video, audio)):
        raise ValueError('媒体时长必须是正数')
    return video / (audio + padding)


async def synthesize(text, voice, folder, rate):
    communicate = edge_tts.Communicate(text, voice, rate=f'{round((rate - 1) * 100):+d}%', boundary='WordBoundary')
    events = []
    with (folder / 'voice.mp3').open('wb') as audio:
        async for chunk in communicate.stream():
            if chunk['type'] == 'audio':
                audio.write(chunk['data'])
            elif chunk['type'] in ('WordBoundary', 'SentenceBoundary'):
                events.append(chunk)
    cues = build_cues(text, events)
    (folder / 'subtitle.srt').write_text(to_srt(cues), encoding='utf-8')
    return len(cues)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--video', required=True, type=Path)
    p.add_argument('--text', required=True, type=Path)
    p.add_argument('--output', required=True, type=Path)
    p.add_argument('--voice', default='zh-CN-XiaoxiaoNeural')
    p.add_argument('--rate', type=float, default=1.0)
    p.add_argument('--aspect', choices=VIDEO_RESOLUTIONS, default='9:16')
    p.add_argument('--no-subtitle', action='store_true')
    p.add_argument('--subtitle-font', choices=['Microsoft YaHei', 'SimHei', 'SimSun'], default='Microsoft YaHei')
    p.add_argument('--subtitle-size', type=int, choices=[12, 14, 17, 20, 24, 28, 32], default=14)
    p.add_argument('--subtitle-color', choices=['white', 'yellow'], default='white')
    p.add_argument('--subtitle-position', choices=['low', 'bottom', 'raised', 'higher'], default='bottom')
    p.add_argument('--no-subtitle-mask', action='store_true')
    p.add_argument('--subtitle-mask-mode', choices=['color', 'image'])
    p.add_argument('--subtitle-mask-color', default='#000000')
    p.add_argument('--subtitle-mask-opacity', type=float, default=50)
    p.add_argument('--subtitle-mask-image', type=Path)
    p.add_argument('--bgm', type=Path, help='可选背景音乐；不足时循环')
    p.add_argument('--bgm-volume', type=float, default=0.1)
    p.add_argument('--bgm-speed', type=float, default=1.0)
    a = p.parse_args()
    video, source, out = a.video.resolve(strict=True), a.text.resolve(strict=True), a.output.resolve()
    text = source.read_text(encoding='utf-8-sig').strip()
    bgm = a.bgm.resolve(strict=True) if a.bgm else None
    if not math.isfinite(a.bgm_volume) or not 0 <= a.bgm_volume <= 1:
        raise ValueError('背景音乐音量必须在 0–1 之间')
    if not math.isfinite(a.bgm_speed) or not 0.5 <= a.bgm_speed <= 4:
        raise ValueError('背景音乐速度必须在 0.5–4 倍之间')
    if not text:
        raise ValueError('口播稿为空')
    if not math.isfinite(a.rate) or not 0.75 <= a.rate <= 1.5:
        raise ValueError('语速须在 0.75–1.5 之间')
    if out.exists():
        raise ValueError('输出目录已存在，请指定新的目录')
    if a.subtitle_mask_mode and (not re.fullmatch(r'#[0-9a-fA-F]{6}', a.subtitle_mask_color) or not math.isfinite(a.subtitle_mask_opacity) or not 0 <= a.subtitle_mask_opacity <= 100):
        raise ValueError('字幕蒙版颜色或不透明度无效')
    if a.subtitle_mask_mode == 'image' and not a.no_subtitle and not a.no_subtitle_mask:
        if not a.subtitle_mask_image or not a.subtitle_mask_image.is_file(): raise ValueError('字幕蒙版图片缺失，请重新选择')
    video_duration = duration(video)
    out.mkdir(parents=True)
    print('正在生成配音和字幕，需连接 Edge TTS…', file=sys.stderr, flush=True)
    events = asyncio.run(synthesize(text, a.voice, out, a.rate))
    audio_duration = duration(out / 'voice.mp3')
    speed = speed_for(video_duration, audio_duration)
    # Relative subtitle name avoids Windows drive-letter escaping in FFmpeg filters.
    width, height = VIDEO_RESOLUTIONS[a.aspect]
    base_filters = (f'setpts=PTS/{speed:.12f},'
                    f"scale=w='if(gt(dar,{width}/{height}),{width},max(2,trunc({height}*dar/2)*2))':"
                    f"h='if(gt(dar,{width}/{height}),max(2,trunc({width}/dar/2)*2),{height})',"
                    f'setsar=1,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black')
    custom_mask = not a.no_subtitle and not a.no_subtitle_mask and a.subtitle_mask_mode is not None
    subtitle_filter = ''
    if not a.no_subtitle:
        color = '&H00FFFFFF' if a.subtitle_color == 'white' else '&H0000FFFF'
        margin = SUBTITLE_MARGINS[a.subtitle_position]
        legacy_box = not a.no_subtitle_mask and not a.subtitle_mask_mode
        box_style = 'BorderStyle=3,OutlineColour=&H80000000,BackColour=&H80000000,Outline=3,Shadow=0' if legacy_box else 'BorderStyle=1,OutlineColour=&H00000000,Outline=1,Shadow=0'
        subtitle_filter = ("subtitles=subtitle.srt:force_style='"
                    f"FontName={a.subtitle_font},FontSize={a.subtitle_size},PrimaryColour={color},"
                    f"Alignment=2,MarginV={margin},{box_style}'")
    print(f'正在合成视频，画面速度 {speed:.3f} 倍…', file=sys.stderr, flush=True)
    command = ['ffmpeg', '-nostdin', '-v', 'error', '-i', str(video), '-i', str(out / 'voice.mp3')]
    if bgm:
        # Chaining avoids atempo > 2 skipping samples while reaching up to 4x.
        tempo = f'atempo={min(a.bgm_speed, 2.0)},atempo={max(a.bgm_speed / 2.0, 1.0)}'
        command += ['-stream_loop', '-1', '-i', str(bgm)]
    if custom_mask:
        mask_file = out / 'subtitle-mask.png'
        render_subtitle_mask(width, height, a.subtitle_size, a.subtitle_position, a.subtitle_mask_mode, a.subtitle_mask_color, a.subtitle_mask_opacity, a.subtitle_mask_image).save(mask_file)
        command += ['-loop', '1', '-i', str(mask_file)]
    video_chain = f'[0:v]{base_filters}'
    if custom_mask:
        mask_index = 3 if bgm else 2
        video_chain += f'[base];[base][{mask_index}:v]overlay=0:0:shortest=1'
    if subtitle_filter: video_chain += ',' + subtitle_filter
    video_chain += ',format=yuv420p[v]'
    chains = [video_chain]
    if bgm: chains.append(f'[2:a]{tempo},volume={a.bgm_volume}[music];[1:a][music]amix=inputs=2:duration=first:normalize=0[a]')
    command += ['-filter_complex', ';'.join(chains), '-map', '[v]', '-map', '[a]' if bgm else '1:a:0']
    run(command + ['-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-c:a', 'aac',
                   '-movflags', '+faststart', str(out / 'final.mp4')], cwd=out)
    info = probe(out / 'final.mp4')
    report = {'source_seconds': video_duration, 'voice_seconds': audio_duration, 'speed': speed, 'aspect': a.aspect, 'width': width, 'height': height,
              'subtitle_events': events, 'bgm_speed': a.bgm_speed if bgm else None, 'output_seconds': float(info['format']['duration']),
              'streams': [{'type': s['codec_type'], 'duration': s.get('duration')} for s in info['streams']]}
    (out / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f'验证失败：{exc}', file=sys.stderr)
        sys.exit(1)
