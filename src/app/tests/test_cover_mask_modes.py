"""Verify actual cover pixels and legacy looks for all supported cover masks."""
import json
import os
import subprocess
import sys
import unittest
import uuid
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from platform_assets import cover, cover_mask_overlay


class CoverMaskModeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(__file__).resolve().parent / '.cache' / 'cover-mask-modes' / str(uuid.uuid4())
        cls.root.mkdir(parents=True)
        cls.background = cls.root / 'background.png'
        cls.image = cls.root / 'mask.png'
        cls.font = Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts' / 'arial.ttf'
        Image.new('RGB', (320, 480), (192, 192, 192)).save(cls.background)
        Image.new('RGBA', (40, 40), (240, 20, 10, 128)).save(cls.image)

    def render(self, mode, opacity=60, color='#000000', filename=None):
        output = self.root / (filename or f'{mode}-{opacity}.jpg')
        cover(None, output, 'Cover', 0, (320, 480), mask=self.image if mode in ('image', 'custom') else None,
              mask_opacity=opacity, mask_mode=mode, mask_color=color, title_font='custom', custom_font=self.font,
              title_position='top', title_size=48, background_image=self.background)
        with Image.open(output) as im:
            return im.convert('RGB').copy()

    def test_profiles_and_legacy_modes_preserve_opacity_and_image_alpha(self):
        size = (101, 201)
        none = cover_mask_overlay(size, 'none', 100)
        self.assertEqual(none.getchannel('A').getextrema(), (0, 0))
        gradient = cover_mask_overlay(size, 'bottom-gradient', 60)
        alpha = [gradient.getpixel((50, y))[3] for y in range(size[1])]
        self.assertEqual(alpha[:45], [0] * 45)
        self.assertEqual(alpha[-1], 153)
        self.assertTrue(all(left <= right for left, right in zip(alpha, alpha[1:])))
        self.assertLessEqual(max(right - left for left, right in zip(alpha, alpha[1:])), 2)
        vignette = cover_mask_overlay(size, 'vignette', 60)
        self.assertEqual(vignette.getpixel((50, 100))[3], 0)
        self.assertEqual(vignette.getpixel((0, 0))[3], 153)
        self.assertGreater(vignette.getpixel((0, 100))[3], 80)
        self.assertEqual(vignette.getpixel((0, 100)), vignette.getpixel((100, 100)))
        self.assertEqual(vignette.getpixel((50, 0)), vignette.getpixel((50, 200)))
        self.assertEqual(cover_mask_overlay(size, 'color', 60, '#123456').getpixel((20, 20)), (18, 52, 86, 153))
        self.assertEqual(cover_mask_overlay(size, 'white', 50).getpixel((20, 20)), (255, 255, 255, 128))
        image = cover_mask_overlay(size, 'image', 50, image=self.image)
        self.assertEqual(image.getpixel((20, 20))[3], 64)
        # Pillow resamples RGBA in premultiplied form, allowing one RGB level.
        for actual, expected in zip(image.getpixel((20, 20))[:3], (240, 20, 10)):
            self.assertLessEqual(abs(actual - expected), 1)
        self.assertEqual(image.tobytes(), cover_mask_overlay(size, 'custom', 50, image=self.image).tobytes())

    def test_actual_jpgs_show_five_distinct_modes_and_live_opacity(self):
        base = self.render('none', 100)
        rendered = {mode: self.render(mode) for mode in ('none', 'bottom-gradient', 'vignette', 'color', 'image')}
        self.assertEqual(len({image.tobytes() for image in rendered.values()}), 5)
        gradient = rendered['bottom-gradient']
        self.assertLessEqual(abs(gradient.getpixel((20, 30))[0] - base.getpixel((20, 30))[0]), 2)
        self.assertGreater(gradient.getpixel((20, 240))[0], gradient.getpixel((20, 470))[0])
        self.assertLessEqual(abs(gradient.getpixel((20, 479))[0] - 192 * .4), 3)
        vignette = rendered['vignette']
        self.assertLessEqual(abs(vignette.getpixel((160, 240))[0] - 192), 2)
        self.assertLess(vignette.getpixel((0, 240))[0], vignette.getpixel((160, 240))[0] - 50)
        low = self.render('color', opacity=20, color='#000000')
        high = self.render('color', opacity=80, color='#000000')
        self.assertGreater(low.getpixel((10, 240))[0], high.getpixel((10, 240))[0] + 100)
        tinted = self.render('color', opacity=50, color='#2040E0', filename='color-selected.jpg')
        for actual, expected in zip(tinted.getpixel((10, 240)), (112, 128, 208)):
            self.assertLessEqual(abs(actual - expected), 3)
        self.assertEqual(self.render('white', 50).tobytes(), self.render('color', 50, '#FFFFFF', 'legacy-white-as-color.jpg').tobytes())
        self.assertEqual(self.render('custom', 50).tobytes(), self.render('image', 50).tobytes())
        (self.root / 'verification.json').write_text(json.dumps({'passed': True, 'modes': list(rendered),
            'files': [str(file) for file in self.root.glob('*.jpg')], 'gradientBottom': gradient.getpixel((20, 479)),
            'vignetteCenter': vignette.getpixel((160, 240)), 'vignetteEdge': vignette.getpixel((0, 240))}, indent=2), encoding='utf-8')

    def test_invalid_mode_color_opacity_and_missing_image_fail(self):
        for kwargs in ({'mode': 'future'}, {'mode': 'color', 'color': '#fff'}, {'mode': 'color', 'opacity': 101},
                       {'mode': 'image'}, {'mode': 'custom'}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                cover_mask_overlay((10, 10), **kwargs)

    def test_real_backend_cli_roundtrips_modes_color_and_image_alpha(self):
        entry = Path(__file__).resolve().parents[1] / 'backend_entry.py'
        source = {'version': 1, 'kind': 'image', 'source_id': 'single-source', 'original_seconds': 0,
                  'final_seconds': 0, 'image_ref': f'任务素材/cover-image-{uuid.uuid4()}.png', 'snapshot': {}}
        for mode in ('none', 'bottom-gradient', 'vignette', 'color', 'image'):
            with self.subTest(mode=mode):
                folder = self.root / 'cli' / mode
                row = {'cover_text': 'Cover', 'cover_source': source, 'mask_mode': mode,
                       'mask_color': '#2040E0', 'mask_opacity': 50, 'title_position': 'top'}
                args = [sys.executable, '-B', str(entry), 'platform', '--image', str(self.background), '--folder', str(folder)]
                if mode == 'image':
                    args.extend(['--mask', str(self.image)])
                result = subprocess.run(args, input=json.dumps({'platform': 'xiaohongshu', 'data': row}).encode('utf-8'), capture_output=True, timeout=60)
                self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8', errors='replace'))
                base = folder / '平台素材' / '小红书'
                stored = json.loads((base / '编辑数据.json').read_text(encoding='utf-8'))
                self.assertEqual(stored['mask_mode'], mode)
                self.assertEqual(stored['mask_color'], '#2040E0')
                self.assertEqual(stored['mask_opacity'], 50)
                with Image.open(base / '封面.jpg') as image:
                    self.assertEqual(image.size, (1080, 1440))
                    pixel = image.convert('RGB').getpixel((10, 720))
                expected = {'none': (192, 192, 192), 'color': (112, 128, 208), 'image': (204, 149, 146)}.get(mode)
                if expected:
                    for actual, value in zip(pixel, expected):
                        self.assertLessEqual(abs(actual - value), 5)


if __name__ == '__main__':
    unittest.main()
