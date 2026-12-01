import os
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from platform_assets import cover


class PlatformCoverTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix='studio-cover-')
        cls.root = Path(cls.tmp.name)
        cls.video = cls.root / 'source.mp4'
        subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i','color=c=0x203060:s=320x480:r=10:d=1','-c:v','libx264','-pix_fmt','yuv420p',str(cls.video)], check=True)
        cls.font = Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts' / 'AGENCYR.TTF'
        cls.logo = cls.root / 'logo.png'; Image.new('RGBA', (40,40), (0,255,0,255)).save(cls.logo)
        cls.mask = cls.root / 'mask.png'; Image.new('RGBA', (30,30), (240,20,10,128)).save(cls.mask)

    @classmethod
    def tearDownClass(cls): cls.tmp.cleanup()

    def render(self, name, **kwargs):
        output = self.root / f'{name}.jpg'
        cover(self.video, output, 'Test', 0, (320,480), title_font='custom', custom_font=self.font, title_size=48, title_position='top', **kwargs)
        with Image.open(output) as image: return image.convert('RGB').copy()

    def test_image_alpha_and_opacity_multiply(self):
        base = self.render('base', mask_opacity=0)
        mixed = self.render('mixed', mask=self.mask, mask_opacity=50)
        original = base.getpixel((10,100)); actual = mixed.getpixel((10,100))
        expected = tuple(round(original[i]*.75 + (240,20,10)[i]*.25) for i in range(3))
        for a,b in zip(actual, expected): self.assertLessEqual(abs(a-b), 12, (actual, expected))

    def test_ip_location_and_size_change_real_image(self):
        left = self.render('left', logo=self.logo, logo_position='left', logo_size=25, mask_opacity=0)
        right = self.render('right', logo=self.logo, logo_position='right', logo_size=25, mask_opacity=0)
        self.assertGreater(left.getpixel((54,423))[1], 220)
        self.assertLess(right.getpixel((54,423))[1], 100)
        self.assertGreater(right.getpixel((266,423))[1], 220)
        self.assertLess(left.getpixel((266,423))[1], 100)

    def test_title_effects_produce_distinct_output(self):
        plain = self.render('plain', title_effect='plain', title_color='#ff6600', mask_opacity=0)
        double = self.render('double', title_effect='double', title_color='#ff6600', mask_opacity=0)
        self.assertNotEqual(plain.tobytes(), double.tobytes())

    def test_utf8_pipe_input_and_output_with_legacy_stdio_encoding(self):
        folder = self.root / '中文输出目录'
        payload = {'platform': 'xiaohongshu', 'data': {'cover_text': '中文封面测试', 'frame_seconds': 0}}
        env = {**os.environ, 'PYTHONUTF8': '0', 'PYTHONIOENCODING': 'cp1252'}
        entry = Path(__file__).resolve().parents[1] / 'backend_entry.py'
        result = subprocess.run([sys.executable, str(entry), 'platform', '--video', str(self.video), '--folder', str(folder)],
                                input=json.dumps(payload, ensure_ascii=False).encode('utf-8'), capture_output=True, env=env, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8', errors='replace'))
        self.assertEqual(json.loads(result.stdout.decode('utf-8'))['platform'], 'xiaohongshu')
        cover_dir = folder / '平台素材' / '小红书'
        self.assertTrue((cover_dir / '封面.jpg').is_file())
        self.assertEqual(json.loads((cover_dir / '编辑数据.json').read_text(encoding='utf-8'))['cover_text'], '中文封面测试')


if __name__ == '__main__': unittest.main()
