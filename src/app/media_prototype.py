"""Single-clip media proof of concept; original assets remain untouched."""
from audio_tempo import tempo_filter
import argparse
import asyncio
import json
import math
import os
import re
import struct
import subprocess
import sys
from pathlib import Path
from functools import lru_cache

from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageOps
from runtime_tools import tool_path
from subtitle_timing import build_cues, to_srt
from tts_provider import get_provider
from caption_layout import caption_char_limit, split_timed_cues, subtitle_fade_ms
from performance_timing import measure, timed_run

VIDEO_RESOLUTIONS = {'9:16': (1080, 1920), '16:9': (1920, 1080), '4:3': (1440, 1080), '1:1': (1080, 1080), '3:4': (1080, 1440)}
SUBTITLE_MARGINS = {'low': 12, 'bottom': 25, 'raised': 45, 'higher': 65}
# Same 384-high design coordinates as src/subtitle-mask.mjs. These are fixed
# padding/radius, not em values: changing the font does not inflate the frame.
SUBTITLE_BOX_PADDING_X, SUBTITLE_BOX_PADDING_Y, SUBTITLE_BOX_RADIUS = 12, 6, 6
SUBTITLE_LINE_HEIGHT = 1.45
SUBTITLE_FONTS = {'Microsoft YaHei': 'msyh.ttc', 'SimHei': 'simhei.ttf', 'SimSun': 'simsun.ttc'}
SUBTITLE_FONT_MEASURE_SCALE = 64
SUBTITLE_NO_LINE_START = set('，。！？；：、,.!?;:）)]}】》〉」』〕”’')
SUBTITLE_NO_LINE_END = set('（([{【《〈「『〔“‘')


@lru_cache(maxsize=3)
def subtitle_ass_font_scale(font_path):
    """ASS uses ascender+descender; CSS uses em, excluding the face's linegap.

    Read the existing OpenType tables with the stdlib. Pillow's rounded pixel
    metrics (and its height, which includes linegap) cannot express this ratio.
    """
    data = Path(font_path).read_bytes()
    base = struct.unpack_from('>I', data, 12)[0] if data[:4] == b'ttcf' else 0
    count = struct.unpack_from('>H', data, base + 4)[0]
    tables = {}
    for index in range(count):
        tag, _checksum, offset, _length = struct.unpack_from('>4sIII', data, base + 12 + index * 16)
        tables[tag] = offset
    em = struct.unpack_from('>H', data, tables[b'head'] + 18)[0]
    ascent, descent = struct.unpack_from('>hh', data, tables[b'hhea'] + 4)
    return (ascent - descent) / em


def subtitle_text_width(font, text):
    return font.getlength(text) / SUBTITLE_FONT_MEASURE_SCALE


def subtitle_box_layout(width, height, size, position, text, font_name='Microsoft YaHei'):
    if type(width) is not int or width < 1 or type(height) is not int or height < 1 or not isinstance(size, (int, float)) or isinstance(size, bool) or not math.isfinite(size) or size <= 0 or position not in SUBTITLE_MARGINS or font_name not in SUBTITLE_FONTS or not isinstance(text, str):
        raise ValueError('字幕底框尺寸、文字或位置无效')
    scale = height / 384
    # Pillow releases differ in fractional pixel support. Measure at 64x so a
    # 14px design font is also accurate at heights such as 640 and 1080.
    font = ImageFont.truetype(str(Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts' / SUBTITLE_FONTS[font_name]), round(size * scale * SUBTITLE_FONT_MEASURE_SCALE))
    px, py = SUBTITLE_BOX_PADDING_X * scale, SUBTITLE_BOX_PADDING_Y * scale
    max_text_width = max(1, width * .92 - px * 2)
    paragraphs = text.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    lines = []
    for paragraph in paragraphs:
        line = ''
        for char in paragraph:
            if line and subtitle_text_width(font, line + char) > max_text_width:
                # Match the preview's Chinese line breaking: keep closing
                # punctuation with the preceding character, opening marks with
                # the following text. Timings and source characters stay intact.
                split = len(line)
                if char in SUBTITLE_NO_LINE_START:
                    split -= 1
                    while split > 0 and line[split] in SUBTITLE_NO_LINE_START:
                        split -= 1
                while split > 0 and line[split - 1] in SUBTITLE_NO_LINE_END:
                    split -= 1
                if split:
                    lines.append(line[:split])
                    line = line[split:]
            line += char
        lines.append(line)
    line_height = size * scale * SUBTITLE_LINE_HEIGHT
    # CSS max-content clamps the entire box to max-width when wrapping starts;
    # it does not shrink it again to the widest line after that wrap.
    box_width = width * .92 if any(subtitle_text_width(font, line) > max_text_width for line in paragraphs) else max(subtitle_text_width(font, line) for line in lines) + px * 2
    box_height = len(lines) * line_height + py * 2
    left, top = (width - box_width) / 2, height - SUBTITLE_MARGINS[position] * scale - box_height
    return {'left': left, 'top': top, 'width': box_width, 'height': box_height, 'paddingX': px, 'paddingY': py,
            'radius': SUBTITLE_BOX_RADIUS * scale, 'lineHeight': line_height, 'lines': lines, 'font': font}


def render_subtitle_mask(width, height, size, position, mode, color, opacity, image_path=None, text='', font_name='Microsoft YaHei'):
    """A content-sized rounded frame; transparent everywhere outside this cue."""
    if mode not in ('color', 'gradient', 'image') or not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color) or not isinstance(opacity, (int, float)) or isinstance(opacity, bool) or not math.isfinite(opacity) or not 0 <= opacity <= 100 or type(width) is not int or width < 1:
        raise ValueError('字幕蒙版设置无效')
    layout = subtitle_box_layout(width, height, size, position, text, font_name)
    canvas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    if not text or opacity == 0:
        return canvas
    x, y = round(layout['left']), round(layout['top'])
    box_size = (max(1, round(layout['width'])), max(1, round(layout['height'])))
    # Supersample only the small box, retaining smooth corners at preview sizes.
    clip = Image.new('L', (box_size[0] * 4, box_size[1] * 4))
    ImageDraw.Draw(clip).rounded_rectangle((0, 0, clip.width - 1, clip.height - 1), radius=layout['radius'] * 4, fill=round(255 * opacity / 100))
    clip = clip.resize(box_size, Image.Resampling.LANCZOS)
    if mode == 'image':
        if not image_path:
            raise ValueError('请先选择字幕蒙版图片')
        with Image.open(image_path) as source:
            band = ImageOps.fit(ImageOps.exif_transpose(source).convert('RGBA'), box_size, method=Image.Resampling.LANCZOS)
        band.putalpha(ImageChops.multiply(band.getchannel('A'), clip))
    else:
        rgb = tuple(int(color[i:i+2], 16) for i in (1, 3, 5))
        band = Image.new('RGBA', box_size, (*rgb, 0))
        band.putalpha(clip)
    canvas.paste(band, (x, y))
    return canvas


def display_subtitle_cues(cues, width, height, size):
    return [{'text': cue['text'].strip(), 'start': cue['startSample'], 'end': cue['endSample']}
            for cue in split_timed_cues([{'text': c['text'], 'startSample': c['start'], 'endSample': c['end']} for c in cues], caption_char_limit(width, height, size))]


@measure('assets.subtitle')
def write_subtitle_assets(cues, output, width, height, size, position, font_name, color, mask_style=None, image_path=None):
    """Share cue layout between local masks and explicit ASS text positioning.

    SRT remains available for export. No voice samples, cue boundaries, source
    durations or frame counts are changed by this visual-only rendering path.
    """
    output = Path(output)
    cues = display_subtitle_cues(cues, width, height, size)
    header = f'''[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 2
ScaledBorderAndShadow: yes
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{font_name},14,{'&H00FFFFFF' if color == 'white' else '&H0000FFFF'},&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,{height / 384 * .25:.6f},0,7,0,0,0,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
'''
    def time(ms):
        cs = math.floor(ms / 10 + .5)
        return f'{cs // 360000}:{cs // 6000 % 60:02}:{cs // 100 % 60:02}.{cs % 100:02}'

    events, frames, cursor = [], [], 0
    if mask_style:
        Image.new('RGBA', (width, height)).save(output / 'subtitle-mask-empty.png')
    for index, cue in enumerate(cues):
        layout = subtitle_box_layout(width, height, size, position, cue['text'], font_name)
        font = layout['font']
        # libass measures FontSize using the face's height; CSS/Pillow use em.
        # Converting here avoids the old 25% width/height mismatch in previews.
        ass_size = font.size / SUBTITLE_FONT_MEASURE_SCALE * subtitle_ass_font_scale(font.path)
        leading = (layout['lineHeight'] - ass_size) / 2
        start, end = time(cue['start']), time(cue['end'])
        begin_ms, finish_ms = math.floor(cue['start'] / 10 + .5) * 10, math.floor(cue['end'] / 10 + .5) * 10
        fade = subtitle_fade_ms(finish_ms - begin_ms)
        transition = f'\\fad({fade},{fade})' if fade else ''
        for line_index, line in enumerate(layout['lines']):
            x = (width - subtitle_text_width(font, line)) / 2
            y = layout['top'] + layout['paddingY'] + leading + line_index * layout['lineHeight']
            # A lone literal slash/brace in its own event cannot become an ASS
            # escape or override block. Keep source text intact (including \N
            # paths) instead of substituting lookalike Unicode characters.
            prefix = ''
            for fragment in re.split(r'([\\{}])', line):
                if fragment:
                    fragment_x = x + subtitle_text_width(font, prefix)
                    events.append(f'Dialogue: 0,{start},{end},Default,,0,0,0,,{{\\an7\\q2\\fs{ass_size:.6f}\\pos({fragment_x:.4f},{y:.4f}){transition}}}{fragment}\n')
                prefix += fragment
        if mask_style:
            begin, finish = math.floor(cue['start'] / 10 + .5) * 10, math.floor(cue['end'] / 10 + .5) * 10
            if begin > cursor:
                frames.append(('subtitle-mask-empty.png', begin - cursor))
            filename = f'subtitle-mask-{index:05d}.png'
            render_subtitle_mask(width, height, size, position, mask_style.get('mode', 'color'), mask_style.get('color', '#000000'),
                mask_style.get('opacity', 50), image_path, cue['text'], font_name).save(output / filename)
            if finish > begin:
                frames.append((filename, finish - begin))
            cursor = finish
    (output / 'subtitle.ass').write_text(header + ''.join(events), encoding='utf-8')
    if mask_style:
        # A transparent final image prevents the previous cue persisting in a
        # pause or after speech. VFR concat only reads one PNG per cue boundary.
        frames.append(('subtitle-mask-empty.png', 1000))
        listing = 'ffconcat version 1.0\n' + ''.join(f"file '{name}'\noption framerate 1000\nduration {duration / 1000:.3f}\n" for name, duration in frames)
        listing += "file 'subtitle-mask-empty.png'\noption framerate 1000\n"
        (output / 'subtitle-mask.ffconcat').write_text(listing, encoding='utf-8')


def run(cmd, **kwargs):
    return timed_run(cmd, check=True, **kwargs)


def probe(path):
    p = run([tool_path('ffprobe'), '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(path)], capture_output=True, text=True, encoding='utf-8')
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


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--video', required=True, type=Path)
    p.add_argument('--text', required=True, type=Path)
    p.add_argument('--output', required=True, type=Path)
    p.add_argument('--provider', default='edge')
    p.add_argument('--voice', default='zh-CN-XiaoxiaoNeural')
    p.add_argument('--rate', type=float, default=1.0)
    p.add_argument('--aspect', choices=VIDEO_RESOLUTIONS, default='9:16')
    p.add_argument('--no-subtitle', action='store_true')
    p.add_argument('--subtitle-font', choices=['Microsoft YaHei', 'SimHei', 'SimSun'], default='Microsoft YaHei')
    p.add_argument('--subtitle-size', type=int, choices=[12, 14, 17, 20, 24, 28, 32], default=14)
    p.add_argument('--subtitle-color', choices=['white', 'yellow'], default='white')
    p.add_argument('--subtitle-position', choices=['low', 'bottom', 'raised', 'higher'], default='bottom')
    p.add_argument('--no-subtitle-mask', action='store_true')
    p.add_argument('--subtitle-mask-mode', choices=['color', 'gradient', 'image'])
    p.add_argument('--subtitle-mask-color', default='#000000')
    p.add_argument('--subtitle-mask-opacity', type=float, default=50)
    p.add_argument('--subtitle-mask-image', type=Path)
    p.add_argument('--bgm', type=Path, help='可选背景音乐；不足时循环')
    p.add_argument('--bgm-volume', type=float, default=0.1)
    p.add_argument('--bgm-speed', type=float, default=1.0)
    p.add_argument('--music-fade-out', type=float, default=1.5, help='背景音乐末尾淡出秒数；0关闭，最多5秒')
    a = p.parse_args()
    provider = get_provider(a.provider)
    video, source, out = a.video.resolve(strict=True), a.text.resolve(strict=True), a.output.resolve()
    text = source.read_text(encoding='utf-8-sig').strip()
    bgm = a.bgm.resolve(strict=True) if a.bgm else None
    if not math.isfinite(a.bgm_volume) or not 0 <= a.bgm_volume <= 5:
        raise ValueError('背景音乐音量必须在 0–5 之间')
    if not math.isfinite(a.bgm_speed) or not 0.5 <= a.bgm_speed <= 16:
        raise ValueError('背景音乐速度必须在 0.5–16 倍之间')
    if not math.isfinite(a.music_fade_out) or not 0 <= a.music_fade_out <= 5:
        raise ValueError('背景音乐淡出必须在0–5秒之间')
    if not text:
        raise ValueError('口播稿为空')
    if not math.isfinite(a.rate) or not 0.75 <= a.rate <= 16:
        raise ValueError('语速须在 0.75–16 之间')
    if out.exists():
        raise ValueError('输出目录已存在，请指定新的目录')
    if a.subtitle_mask_mode and (not re.fullmatch(r'#[0-9a-fA-F]{6}', a.subtitle_mask_color) or not math.isfinite(a.subtitle_mask_opacity) or not 0 <= a.subtitle_mask_opacity <= 100):
        raise ValueError('字幕蒙版颜色或不透明度无效')
    if a.subtitle_mask_mode == 'image' and not a.no_subtitle and not a.no_subtitle_mask:
        if not a.subtitle_mask_image or not a.subtitle_mask_image.is_file(): raise ValueError('字幕蒙版图片缺失，请重新选择')
    video_duration = duration(video)
    out.mkdir(parents=True)
    print('正在生成配音…', file=sys.stderr, flush=True)
    synthesis = asyncio.run(provider.synthesize(text, a.voice, a.rate, out / 'voice.mp3', need_timings=not a.no_subtitle))
    events = 0
    if not a.no_subtitle:
        cues = display_subtitle_cues(build_cues(text, synthesis.events), *VIDEO_RESOLUTIONS[a.aspect], a.subtitle_size)
        (out / 'subtitle.srt').write_text(to_srt(cues), encoding='utf-8')
        events = len(cues)
    audio_duration = duration(synthesis.audio_path)
    speed = speed_for(video_duration, audio_duration)
    # Relative subtitle name avoids Windows drive-letter escaping in FFmpeg filters.
    width, height = VIDEO_RESOLUTIONS[a.aspect]
    base_filters = (f'setpts=PTS/{speed:.12f},'
                    f"scale=w='if(gt(dar,{width}/{height}),{width},max(2,trunc({height}*dar/2)*2))':"
                    f"h='if(gt(dar,{width}/{height}),max(2,trunc({width}/dar/2)*2),{height})',"
                    f'setsar=1,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black')
    custom_mask = not a.no_subtitle and not a.no_subtitle_mask
    subtitle_filter = ''
    if not a.no_subtitle:
        mask_style = {'mode': a.subtitle_mask_mode or 'color', 'color': a.subtitle_mask_color, 'opacity': a.subtitle_mask_opacity} if custom_mask else None
        write_subtitle_assets(cues, out, width, height, a.subtitle_size, a.subtitle_position, a.subtitle_font, a.subtitle_color, mask_style, a.subtitle_mask_image)
        subtitle_filter = 'ass=subtitle.ass'
    print(f'正在合成视频，画面速度 {speed:.3f} 倍…', file=sys.stderr, flush=True)
    command = [tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-i', str(video), '-i', str(synthesis.audio_path)]
    if bgm:
        # Chaining avoids atempo > 2 skipping samples while reaching up to 4x.
        tempo = tempo_filter(a.bgm_speed)
        command += ['-stream_loop', '-1', '-i', str(bgm)]
    if custom_mask:
        # This generated list only contains constant local PNG names. safe=0
        # permits its per-image millisecond timebase option, never user paths.
        command += ['-f', 'concat', '-safe', '0', '-i', str(out / 'subtitle-mask.ffconcat')]
    video_chain = f'[0:v]{base_filters}'
    if custom_mask:
        mask_index = 3 if bgm else 2
        video_chain += f'[base];[base][{mask_index}:v]overlay=0:0:eof_action=pass'
    if subtitle_filter: video_chain += ',' + subtitle_filter
    video_chain += ',format=yuv420p[v]'
    chains = [video_chain]
    music_fade = min(a.music_fade_out, audio_duration) if bgm else None
    if bgm:
        fade_filter = f',afade=t=out:st={max(0, audio_duration - music_fade):.12f}:d={music_fade:.12f}' if music_fade else ''
        chains.append(f'[2:a]{tempo},volume={a.bgm_volume}{fade_filter}[music];[1:a][music]amix=inputs=2:duration=first:normalize=0[a]')
    command += ['-filter_complex', ';'.join(chains), '-map', '[v]', '-map', '[a]' if bgm else '1:a:0']
    run(command + ['-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-c:a', 'aac',
                   '-movflags', '+faststart', str(out / 'final.mp4')], cwd=out)
    info = probe(out / 'final.mp4')
    report = {'source_seconds': video_duration, 'voice_seconds': audio_duration, 'speed': speed, 'aspect': a.aspect, 'width': width, 'height': height,
              'subtitle_events': events, 'bgm_speed': a.bgm_speed if bgm else None, 'bgm_fade_out_seconds': music_fade, 'output_seconds': float(info['format']['duration']),
              'streams': [{'type': s['codec_type'], 'duration': s.get('duration')} for s in info['streams']]}
    (out / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f'验证失败：{exc}', file=sys.stderr)
        sys.exit(1)
