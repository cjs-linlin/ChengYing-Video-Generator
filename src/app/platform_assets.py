"""Render platform covers from a video frame or image with shared styling."""
import argparse
import hashlib
import io
import json
import math
import os
import re
import subprocess
import sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageOps
from runtime_tools import tool_path
from performance_timing import measure, timed_run

PLATFORMS = {'xiaohongshu': ('小红书', (1080, 1440)), 'douyin': ('抖音', (1080, 1920)), 'shipinhao': ('视频号', (1080, 1920))}
FONTS = {'Microsoft YaHei': 'msyh.ttc', 'SimHei': 'simhei.ttf', 'SimSun': 'simsun.ttc', 'KaiTi': 'simkai.ttf', 'FangSong': 'simfang.ttf', 'LiSu': 'SIMLI.TTF', 'YouYuan': 'SIMYOU.TTF', 'STCaiyun': 'STCAIYUN.TTF', 'STHupo': 'STHUPO.TTF', 'STLiti': 'STLITI.TTF', 'STXinwei': 'STXINWEI.TTF', 'STXingkai': 'STXINGKA.TTF'}
IMAGE_REF = re.compile(r'任务素材/cover-image-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.png', re.IGNORECASE)
DEFAULT_COVER_FONT = 'builtin-smiley-sans'


def builtin_font_path(font_id):
    """Resolve exactly the same original font bytes served to the browser."""
    candidates = [Path(__file__).resolve().parent / 'desktop' / 'assets' / 'fonts',
                  Path(sys.executable).resolve().parent.parent / 'app' / 'desktop' / 'assets' / 'fonts']
    if os.environ.get('STUDIO_COVER_FONT_ROOT'):
        candidates.insert(0, Path(os.environ['STUDIO_COVER_FONT_ROOT']).absolute())
    root = next((candidate for candidate in candidates if (candidate / 'manifest.json').is_file()), None)
    if root is None:
        raise FileNotFoundError('内置字体目录缺失，请恢复应用资源')
    manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
    if manifest.get('version') != 1:
        raise ValueError('内置字体清单版本无效')
    selected = next((item for item in manifest['fonts'] if item['id'] == font_id), None)
    if selected is None or not re.fullmatch(r'[a-z0-9-]+/[A-Za-z0-9_.-]+', selected['file']):
        raise ValueError('内置标题字体无效')
    file = root / selected['file']
    if root.resolve() != root.absolute() or file.resolve() != file.absolute() or file.is_symlink() or file.parent.is_symlink():
        raise ValueError('内置字体路径异常')
    data = file.read_bytes()
    if len(data) != selected['size'] or hashlib.sha256(data).hexdigest() != selected['sha256']:
        raise ValueError('内置字体校验失败，请恢复应用资源')
    return file


def circle_logo(source, diameter):
    """Center-crop a portrait to a circle with a white border and clean alpha."""
    diameter = max(8, round(diameter))
    border = max(2, round(diameter * .035))
    inner_size = diameter - 2 * border
    crop = ImageOps.fit(ImageOps.exif_transpose(source).convert('RGBA'), (inner_size, inner_size), method=Image.Resampling.LANCZOS)
    mask = Image.new('L', (inner_size, inner_size), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, inner_size-1, inner_size-1), fill=255)
    crop.putalpha(ImageChops.multiply(crop.getchannel('A'), mask))
    badge = Image.new('RGBA', (diameter, diameter), (0, 0, 0, 0))
    ImageDraw.Draw(badge).ellipse((0, 0, diameter-1, diameter-1), fill='white')
    badge.alpha_composite(crop, (border, border))
    return badge


def cover_mask_overlay(dimensions, mode, opacity=50, color='#000000', image=None):
    """Match the browser's cover masks, including the two persisted legacy modes."""
    if mode not in ('none', 'bottom-gradient', 'vignette', 'color', 'image', 'white', 'custom'):
        raise ValueError('封面蒙版类型无效')
    if not math.isfinite(opacity) or not 0 <= opacity <= 100:
        raise ValueError('蒙版不透明度必须为 0–100')
    if not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color):
        raise ValueError('封面蒙版颜色无效')
    width, height = dimensions
    if mode in ('image', 'custom'):
        if image is None:
            raise ValueError('封面蒙版背景图片缺失')
        with Image.open(image) as source:
            overlay = ImageOps.fit(ImageOps.exif_transpose(source).convert('RGBA'), dimensions, method=Image.Resampling.LANCZOS)
        overlay.putalpha(overlay.getchannel('A').point(lambda alpha: round(alpha * opacity / 100)))
        return overlay
    if mode == 'none' or opacity == 0:
        return Image.new('RGBA', dimensions, (0, 0, 0, 0))
    rgb = (255, 255, 255) if mode == 'white' else tuple(int(color[index:index + 2], 16) for index in (1, 3, 5)) if mode == 'color' else (0, 0, 0)
    overlay = Image.new('RGBA', dimensions, (*rgb, round(255 * opacity / 100)))
    if mode == 'bottom-gradient':
        # CSS: linear-gradient(to bottom, transparent 22%, #000 100%).
        rows = bytes(round(255 * opacity / 100 * max(0, (y / max(1, height - 1) - .22) / .78)) for y in range(height))
        overlay.putalpha(Image.frombytes('L', (1, height), rows).resize(dimensions))
    elif mode == 'vignette':
        # CSS ellipse radii are 70.710678% of each side, reaching the corners.
        x_squared = [((x / max(1, width - 1) - .5) / math.sqrt(.5)) ** 2 for x in range(width)]
        alpha = bytearray(width * height)
        peak = 255 * opacity / 100
        for y in range(height):
            y_squared = ((y / max(1, height - 1) - .5) / math.sqrt(.5)) ** 2
            offset = y * width
            for x, x_value in enumerate(x_squared):
                alpha[offset + x] = round(peak * max(0, min(1, (math.sqrt(x_value + y_squared) - .28) / .72)))
        overlay.putalpha(Image.frombytes('L', dimensions, bytes(alpha)))
    return overlay


def validate_cover_source(value):
    """Validate persisted v1/v2 data; paths themselves are resolved by Node."""
    if not isinstance(value, dict):
        raise ValueError('封面来源必须是有效对象')
    if isinstance(value.get('version'), bool) or value.get('version') not in (1, 2):
        raise ValueError('不支持该封面来源版本，请保留原文件并更新应用')
    if value.get('kind') not in ('original', 'final', 'image'):
        raise ValueError('封面来源类型或标识无效')
    if value['version'] == 1 and value.get('source_id') != 'single-source':
        raise ValueError('封面来源类型或标识无效')
    if value['version'] == 2:
        uuid = r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'
        if any((value['kind'] == 'original' or value.get(key) is not None) and
               (not isinstance(value.get(key), str) or not re.fullmatch(uuid, value[key], re.IGNORECASE))
               for key in ('stage_id', 'source_id')):
            raise ValueError('多阶段封面阶段或原片标识无效')
    for key in ('original_seconds', 'final_seconds'):
        seconds = value.get(key)
        try:
            valid = isinstance(seconds, (int, float)) and not isinstance(seconds, bool) and math.isfinite(seconds) and seconds >= 0
        except OverflowError:
            valid = False
        if not valid:
            raise ValueError('封面来源秒数必须为有限的非负数字')
    source = dict(value)
    if 'image_ref' not in source:
        raise ValueError('封面来源缺少图片引用字段')
    reference = source.get('image_ref')
    if reference is not None:
        if not isinstance(reference, str) or not IMAGE_REF.fullmatch(reference.replace('\\', '/')):
            raise ValueError('封面图片引用无效')
        source['image_ref'] = reference.replace('\\', '/')
    if source['kind'] == 'image' and reference is None:
        raise ValueError('封面图片来源缺少任务内引用')
    if not isinstance(source.get('snapshot'), dict):
        raise ValueError('封面来源快照无效')
    source.pop('image_token', None)
    return source


@measure('assets.cover')
def cover(video, output, title, timestamp, dimensions, logo=None, mask=None,
          mask_opacity=50, logo_position='right', title_position='middle', title_color='#FFFFFF', title_align='center',
          title_font=DEFAULT_COVER_FONT, title_size=84, title_weight='bold', title_outline=True, logo_size=22,
          title_effect='plain', custom_font=None, background_image=None, mask_mode=None, mask_color='#000000'):
    if not math.isfinite(timestamp) or timestamp < 0:
        raise ValueError('封面时间无效')
    if background_image is not None:
        with Image.open(background_image) as source:
            background = ImageOps.exif_transpose(source).convert('RGB')
    else:
        probe = timed_run([tool_path('ffprobe'), '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', str(video)], check=True, capture_output=True, timeout=60)
        try:
            duration = float(probe.stdout)
        except ValueError:
            raise ValueError('无法核对封面视频时长') from None
        if not math.isfinite(duration) or duration <= 0:
            raise ValueError('封面视频时长无效')
        if timestamp >= duration:
            raise ValueError('封面时间超出视频时长，请选择更早的时间')
        result = timed_run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-ss', str(timestamp), '-i', str(video), '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], check=True, capture_output=True, timeout=60)
        if not result.stdout:
            raise ValueError('无法在该时间取得画面，请选择更早的时间')
        with Image.open(io.BytesIO(result.stdout)) as source:
            background = source.convert('RGB')
    im = ImageOps.fit(background, dimensions, method=Image.Resampling.LANCZOS).convert('RGBA')
    width, height = dimensions
    if not math.isfinite(mask_opacity) or not 0 <= mask_opacity <= 100:
        raise ValueError('蒙版不透明度必须为 0–100')
    title_color = {'black': '#161616', 'white': '#ffffff'}.get(title_color, title_color)
    if logo_position not in ('left', 'center', 'right') or title_position not in ('top', 'middle', 'bottom') or not isinstance(title_color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', title_color) or title_align not in ('left', 'center', 'right'):
        raise ValueError('封面位置或颜色无效')
    if not isinstance(title_font, str) or title_font not in (*FONTS, 'custom') and not title_font.startswith('builtin-') or (title_font == 'custom' and not custom_font) or not isinstance(title_size, int) or not 48 <= title_size <= 240 or title_weight not in ('normal', 'bold') or not isinstance(title_outline, bool) or title_effect not in ('plain', 'shadow', 'stereo', 'double', 'gradient'):
        raise ValueError('标题字体或样式无效')
    if not isinstance(logo_size, int) or not 5 <= logo_size <= 50:
        raise ValueError('IP 图片大小必须为 5%–50%')
    # Direct callers from before mask modes existed retain their white/image look.
    overlay = cover_mask_overlay(dimensions, mask_mode if mask_mode is not None else 'custom' if mask else 'white', mask_opacity, mask_color, mask)
    im = Image.alpha_composite(im, overlay)
    draw = ImageDraw.Draw(im)
    font_name = 'msyhbd.ttc' if title_font == 'Microsoft YaHei' and title_weight == 'bold' else FONTS.get(title_font, '')
    fontfile = builtin_font_path(title_font) if title_font.startswith('builtin-') else Path(custom_font) if title_font == 'custom' else Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts' / font_name
    if not fontfile.is_file():
        raise FileNotFoundError('找不到所选字体，请更换字体后重试')
    lines = []
    for font_size in range(title_size, 43, -2):
        font = ImageFont.truetype(str(fontfile), font_size)
        lines, line = [], ''
        for char in title.strip():
            if char == '\n':
                if line: lines.append(line); line = ''
                continue
            candidate = line + char
            bbox = draw.textbbox((0, 0), candidate, font=font, stroke_width=4 if title_outline else 2)
            if max(draw.textlength(candidate, font=font), bbox[2]-bbox[0]) > width * .84 and line:
                lines.append(line); line = char
            else:
                line += char
        if line: lines.append(line)
        if len(lines) <= 3: break
    if not lines: raise ValueError('封面文字不能为空')
    if len(lines) > 3: raise ValueError('封面文字太长，请缩短到三行以内')
    if len(lines) > 1 and len(lines[-1]) == 1 and len(lines[-2]) > 2:
        lines[-1] = lines[-2][-1] + lines[-1]
        lines[-2] = lines[-2][:-1]
    spacing = round(font_size * 1.3)
    top = int(height * {'top': .2, 'middle': .5, 'bottom': .7}[title_position]) - (len(lines) - 1) * spacing // 2
    title_stroke = (2 if title_weight == 'bold' and title_font != 'Microsoft YaHei' else 0) + (2 if title_outline else 0)
    edge_margin = max(8, round(font_size * .07) + title_stroke + 2)
    bounds = [draw.textbbox((0, top + i * spacing), line, font=font, anchor='lm', stroke_width=title_stroke)
              for i, line in enumerate(lines)]
    top += max(0, edge_margin - min(box[1] for box in bounds)) - max(0, max(box[3] for box in bounds) - (height-edge_margin))
    for i, text in enumerate(lines):
        rgb = tuple(int(title_color[i:i+2], 16) for i in (1, 3, 5))
        fill = (*rgb, 255)
        stroke = (255, 255, 255, 255) if sum(rgb) < 384 else (0, 0, 0, 255)
        x, anchor = {'left': (int(width * .08), 'lm'), 'center': (width // 2, 'mm'), 'right': (int(width * .92), 'rm')}[title_align]
        synthetic_bold = 2 if title_weight == 'bold' and title_font != 'Microsoft YaHei' else 0
        point = (x, top + i * spacing)
        ink = draw.textbbox(point, text, font=font, anchor=anchor, stroke_width=synthetic_bold + (2 if title_outline else 0))
        point = (point[0] + max(0, width*.08-ink[0]) - max(0, ink[2]-width*.92), point[1])
        x = point[0]
        offset = max(3, round(font_size * .07), synthetic_bold + (2 if title_outline else 0) + 2)
        if title_effect in ('shadow', 'stereo', 'double'):
            layer = Image.new('RGBA', dimensions, (0, 0, 0, 0))
            effect_draw = ImageDraw.Draw(layer)
            if title_effect == 'shadow':
                effect_draw.text((x + offset, point[1] + offset), text, font=font, fill=(0, 0, 0, 155), anchor=anchor)
            elif title_effect == 'stereo':
                for d in range(offset, 0, -1):
                    effect_draw.text((x + d, point[1] + d), text, font=font, fill=(30, 35, 38, 255), anchor=anchor)
            elif title_effect == 'double':
                effect_draw.text((x - offset, point[1]), text, font=font, fill=(0, 183, 202, 220), anchor=anchor)
                effect_draw.text((x + offset, point[1]), text, font=font, fill=(239, 74, 106, 220), anchor=anchor)
            im = Image.alpha_composite(im, layer)
            draw = ImageDraw.Draw(im)
        if title_outline:
            draw.text(point, text, font=font, fill=fill, stroke_width=synthetic_bold + 2, stroke_fill=stroke, anchor=anchor)
        if title_effect == 'gradient':
            glyphs = Image.new('L', dimensions, 0)
            ImageDraw.Draw(glyphs).text(point, text, font=font, fill=255, stroke_width=synthetic_bold, stroke_fill=255, anchor=anchor)
            gradient = Image.new('RGBA', dimensions, (0, 0, 0, 0))
            grad_draw = ImageDraw.Draw(gradient)
            light = tuple(round(c * .45 + 255 * .55) for c in rgb)
            for gx in range(width):
                t = min(1, max(0, (gx / width - .08) / .84))
                color = tuple(round(rgb[j] * (1 - t) + light[j] * t) for j in range(3))
                grad_draw.line((gx, 0, gx, height), fill=(*color, 255))
            gradient.putalpha(glyphs)
            im = Image.alpha_composite(im, gradient)
            draw = ImageDraw.Draw(im)
        else:
            draw.text(point, text, font=font, fill=fill, stroke_width=synthetic_bold, stroke_fill=fill, anchor=anchor)
    if logo:
        with Image.open(logo) as source:
            badge = circle_logo(source, min(width * logo_size / 100, height * .35))
            x = {'left': int(width * .045), 'center': (width - badge.width) // 2, 'right': width - badge.width - int(width * .045)}[logo_position]
            im.alpha_composite(badge, (x, height - badge.height - int(height * .035)))
    result_image = im.convert('RGB')
    tmp = output.with_suffix('.tmp.jpg')
    result_image.save(tmp, format='JPEG', quality=92)
    os.replace(tmp, output)


def main():
    p = argparse.ArgumentParser()
    source_args = p.add_mutually_exclusive_group(required=True)
    source_args.add_argument('--video', type=Path)
    source_args.add_argument('--image', type=Path)
    p.add_argument('--folder', type=Path, required=True)
    p.add_argument('--logo', type=Path)
    p.add_argument('--mask', type=Path)
    p.add_argument('--font-file', type=Path)
    args = p.parse_args()
    # Electron writes UTF-8 bytes; frozen Windows builds may otherwise decode
    # redirected stdin using the system code page despite PYTHONUTF8.
    payload = json.loads(sys.stdin.buffer.read().decode('utf-8'))
    key, row = payload['platform'], payload['data']
    if not isinstance(row, dict):
        raise ValueError('平台编辑数据必须是 JSON 对象')
    if key not in PLATFORMS:
        raise ValueError('平台无效')
    if not isinstance(row.get('cover_text'), str) or len(row['cover_text']) > 40:
        raise ValueError('封面文字无效或过长')
    if not row['cover_text'].strip(): raise ValueError('封面文字不能为空')
    name, size = PLATFORMS[key]
    target = args.folder / '平台素材' / name
    record_path = target / '编辑数据.json'
    try:
        previous = json.loads(record_path.read_text(encoding='utf-8'))
    except FileNotFoundError:
        previous = {}
    except json.JSONDecodeError:
        raise ValueError('旧平台编辑数据损坏，请检查后重试') from None
    if not isinstance(previous, dict):
        raise ValueError('旧平台编辑数据必须是 JSON 对象')
    # Check the disk version before merging so a valid incoming row cannot
    # silently replace a future or damaged source record.
    if 'cover_source' in previous:
        validate_cover_source(previous['cover_source'])
    row = {**previous, **row}
    if 'cover_source' in row:
        source = validate_cover_source(row['cover_source'])
        if (source['kind'] == 'image') != (args.image is not None):
            raise ValueError('封面来源与后台输入不一致')
        row['cover_source'] = source
        row['frame_seconds'] = source['original_seconds']
        timestamp = source['final_seconds'] if source['kind'] == 'final' else source['original_seconds']
    else:
        if args.image is not None:
            raise ValueError('图片封面必须提供有效的封面来源')
        legacy_seconds = row.get('frame_seconds')
        timestamp = float(0 if legacy_seconds is None else legacy_seconds)
    target.mkdir(parents=True, exist_ok=True)
    cover(args.video, target / '封面.jpg', row['cover_text'], timestamp, size, args.logo, args.mask,
          float(row.get('mask_opacity', 50)), row.get('logo_position', 'right'), row.get('title_position', 'middle'), row.get('title_color', '#161616'), row.get('title_align', 'center'),
          row.get('title_font', 'Microsoft YaHei'), row.get('title_size', 84), row.get('title_weight', 'normal'), row.get('title_outline', True), row.get('logo_size', 22), row.get('title_effect', 'plain'), args.font_file, args.image,
          row.get('mask_mode', 'custom' if args.mask else 'white'), row.get('mask_color', '#000000'))
    temp = target / '编辑数据.json.tmp'
    temp.write_text(json.dumps(row, ensure_ascii=False, indent=2), encoding='utf-8')
    os.replace(temp, record_path)
    print(json.dumps({'platform': key, 'folder': str(target)}, ensure_ascii=False))


if __name__ == '__main__':
    try: main()
    except (ValueError, OSError, subprocess.SubprocessError, KeyError) as exc:
        print(f'平台素材生成失败：{exc}', file=sys.stderr)
        sys.exit(1)
