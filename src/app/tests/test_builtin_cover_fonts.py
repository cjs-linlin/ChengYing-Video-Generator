"""Real bundled-font glyph and Pillow rendering checks; no system installs."""
import hashlib
import json
import struct
import sys
import unittest
import uuid
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))
import platform_assets

FONT_ROOT = APP / 'desktop' / 'assets' / 'fonts'
MANIFEST = json.loads((FONT_ROOT / 'manifest.json').read_text(encoding='utf-8'))


def tables(data):
    return {data[12+i*16:16+i*16].decode('ascii'): struct.unpack_from('>II', data, 20+i*16)
            for i in range(struct.unpack_from('>H', data, 4)[0])}


def glyph_exists(data, codepoint):
    base, _ = tables(data)['cmap']
    for index in range(struct.unpack_from('>H', data, base+2)[0]):
        platform, encoding, offset = struct.unpack_from('>HHI', data, base+4+index*8)
        if platform not in (0, 3) or platform == 3 and encoding not in (1, 10):
            continue
        pos = base+offset
        fmt = struct.unpack_from('>H', data, pos)[0]
        if fmt == 12:
            count = struct.unpack_from('>I', data, pos+12)[0]
            for group in range(count):
                start, end, glyph = struct.unpack_from('>III', data, pos+16+group*12)
                if start <= codepoint <= end and glyph+codepoint-start:
                    return True
                if start > codepoint:
                    break
        elif fmt == 4 and codepoint <= 0xffff:
            count = struct.unpack_from('>H', data, pos+6)[0]//2
            ends, starts = pos+14, pos+16+count*2
            deltas, ranges = starts+count*2, starts+count*4
            for segment in range(count):
                end = struct.unpack_from('>H', data, ends+segment*2)[0]
                if end < codepoint:
                    continue
                start = struct.unpack_from('>H', data, starts+segment*2)[0]
                if start > codepoint:
                    break
                delta = struct.unpack_from('>h', data, deltas+segment*2)[0]
                distance = struct.unpack_from('>H', data, ranges+segment*2)[0]
                glyph = ((codepoint+delta) & 0xffff) if not distance else struct.unpack_from('>H', data, ranges+segment*2+distance+(codepoint-start)*2)[0]
                if distance and glyph:
                    glyph = (glyph+delta) & 0xffff
                if glyph:
                    return True
    return False


class BuiltinCoverFontTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = APP / 'tests' / '.cache' / 'builtin-cover-fonts' / ('python-'+str(uuid.uuid4()))
        cls.root.mkdir(parents=True)

    def test_builtin_files_and_common_simplified_glyphs(self):
        common = []
        for lead in range(0xb0, 0xd8):  # GB2312 level-one: 3755 common Chinese.
            for trail in range(0xa1, 0xff):
                try:
                    common.append(bytes([lead, trail]).decode('gb2312'))
                except UnicodeDecodeError:
                    pass
        self.assertEqual(len(common), 3755)
        coverage = []
        for item in MANIFEST['fonts']:
            data = (FONT_ROOT/item['file']).read_bytes()
            self.assertEqual(hashlib.sha256(data).hexdigest(), item['sha256'])
            missing = [char for char in common if not glyph_exists(data, ord(char))]
            coverage.append({'id': item['id'], 'commonCharacters': len(common), 'missing': ''.join(missing)})
            self.assertEqual(missing, [], item['id'])
        (self.root/'coverage.json').write_text(json.dumps(coverage, ensure_ascii=False, indent=2), encoding='utf-8')

    def test_preview_and_pillow_cover_use_same_bundled_file(self):
        self.assertTrue(callable(getattr(platform_assets, 'builtin_font_path', None)))
        background = self.root/'background.png'
        Image.new('RGB', (360, 540), '#e9e7e1').save(background)
        images = []
        for item in MANIFEST['fonts']:
            selected = platform_assets.builtin_font_path(item['id'])
            self.assertEqual(selected.resolve(), (FONT_ROOT/item['file']).resolve())
            output = self.root/(item['id']+'.jpg')
            platform_assets.cover(None, output, '标题测试 AI 2026', 0, (360, 540),
                                  title_font=item['id'], title_size=72, title_color='#161616', title_outline=False,
                                  background_image=background)
            images.append(Image.open(output).copy())
        for index in range(1, len(images)):
            self.assertIsNotNone(ImageChops.difference(images[0], images[index]).getbbox())
        sheet = Image.new('RGB', (360*len(images), 580), 'white')
        for index, (item, image) in enumerate(zip(MANIFEST['fonts'], images)):
            sheet.paste(image, (index*360, 0))
            ImageDraw.Draw(sheet).text((index*360+12, 548), item['name'], fill='black',
                                      font=ImageFont.truetype(str(FONT_ROOT/item['file']), 20))
        sheet.save(self.root/'font-covers.png')
        with self.assertRaises(ValueError):
            platform_assets.builtin_font_path('../../untrusted.ttf')

    def test_logo_is_center_cropped_circle_with_white_border(self):
        self.assertTrue(callable(getattr(platform_assets, 'circle_logo', None)))
        logo = Image.new('RGB', (300, 100), 'red')
        ImageDraw.Draw(logo).rectangle((100, 0, 199, 99), fill='green')
        badge = platform_assets.circle_logo(logo, 100)
        self.assertEqual(badge.mode, 'RGBA')
        self.assertEqual(badge.size, (100, 100))
        self.assertEqual(badge.getpixel((0, 0))[3], 0)
        self.assertEqual(badge.getpixel((50, 1)), (255, 255, 255, 255))
        self.assertEqual(badge.getpixel((50, 50)), (0, 128, 0, 255))

    def test_default_contrast_safe_margins_and_real_circle_logo_cover(self):
        background = self.root/'default-background.png'
        base = Image.new('RGB', (1080, 1440), '#334255')
        base.save(background)
        text_only = self.root/'default-title.jpg'
        common = dict(video=None, title='开源标题字体搭配白字黑描边，保持封面文字完整', timestamp=0,
                      dimensions=(1080, 1440), title_size=160, mask_opacity=0,
                      background_image=background)
        platform_assets.cover(output=text_only, **common)
        with Image.open(text_only) as image:
            difference = ImageChops.difference(image.convert('RGB'), base).convert('L').point(lambda value: 255 if value > 20 else 0)
            box = difference.getbbox()
            self.assertIsNotNone(box)
            self.assertGreaterEqual(box[0], 80)
            self.assertLessEqual(box[2], 1000)
            pixels = list(image.getdata())
            self.assertGreater(sum(min(pixel) > 235 for pixel in pixels), 1000)
            self.assertGreater(sum(max(pixel) < 30 for pixel in pixels), 1000)
        logo = self.root/'wide-logo.png'
        portrait = Image.new('RGB', (300, 120), '#d14545')
        ImageDraw.Draw(portrait).ellipse((90, 10, 210, 130), fill='#587e5c')
        portrait.save(logo)
        platform_assets.cover(output=self.root/'default-title-circle-logo.jpg', logo=logo, **common)
        for position in ['top', 'bottom']:
            output = self.root/('large-title-'+position+'.jpg')
            platform_assets.cover(None, output, '短视频封面标题测试', 0, (1080, 1440),
                                  title_size=240, title_position=position, mask_opacity=0,
                                  background_image=background)
            with Image.open(output) as image:
                ink = ImageChops.difference(image.convert('RGB'), base).convert('L').point(lambda value: 255 if value > 20 else 0).getbbox()
                self.assertGreaterEqual(ink[1], 4)
                self.assertLessEqual(ink[3], 1436)


if __name__ == '__main__':
    unittest.main()
