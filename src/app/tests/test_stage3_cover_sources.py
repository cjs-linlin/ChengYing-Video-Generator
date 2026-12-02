import copy
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from platform_assets import PLATFORMS, cover
from runtime_tools import tool_path


class CoverSourceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cache = Path(__file__).resolve().parent / '.cache' / 'stage3' / 'python'
        cache.mkdir(parents=True, exist_ok=True)
        cls.tmp = tempfile.TemporaryDirectory(dir=cache, prefix='cover-source-')
        cls.root = Path(cls.tmp.name)
        cls.original = cls.root / 'original.mp4'
        cls.final = cls.root / 'final.mp4'
        for path, first, second in ((cls.original, 'red', 'blue'), (cls.final, 'yellow', 'green')):
            subprocess.run([
                tool_path('ffmpeg'), '-nostdin', '-v', 'error',
                '-f', 'lavfi', '-i', f'color=c={first}:s=160x240:r=8:d=1',
                '-f', 'lavfi', '-i', f'color=c={second}:s=160x240:r=8:d=1',
                '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0',
                '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(path),
            ], check=True, capture_output=True, timeout=60)
        cls.font = cls.root / 'font.ttf'
        shutil.copyfile(Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts' / 'arial.ttf', cls.font)
        cls.image = cls.root / 'uploaded.png'
        Image.new('RGB', (400, 200), (190, 25, 180)).save(cls.image)
        cls.logo = cls.root / 'ip.png'
        Image.new('RGBA', (60, 60), (0, 255, 0, 255)).save(cls.logo)
        cls.mask = cls.root / 'mask.png'
        Image.new('RGBA', (40, 40), (255, 255, 255, 128)).save(cls.mask)
        cls.entry = Path(__file__).resolve().parents[1] / 'platform_assets.py'

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def setUp(self):
        self.case_tmp = tempfile.TemporaryDirectory(dir=self.root, prefix='case-')
        self.addCleanup(self.case_tmp.cleanup)
        self.folder = Path(self.case_tmp.name)

    def source(self, kind='original', original=1.25, final=.25):
        return {
            'version': 1, 'kind': kind, 'source_id': 'single-source',
            'original_seconds': original, 'final_seconds': final,
            'image_ref': '任务素材/cover-image-12345678-1234-4123-8123-123456789abc.png' if kind == 'image' else None,
            'snapshot': {'name': '合成来源', 'size': 1, 'mtimeMs': 0},
        }

    def invoke(self, source=None, *, media=None, image=None, platform='xiaohongshu', row=None, extra_args=()):
        data = {'cover_text': 'Source test', 'frame_seconds': .5, 'mask_opacity': 0,
                'title_font': 'custom', 'title_size': 48, 'title_position': 'middle', 'title_color': '#ffffff'}
        if source is not None:
            data['cover_source'] = source
        data.update(row or {})
        args = [sys.executable, str(self.entry), '--folder', str(self.folder), '--font-file', str(self.font)]
        args += ['--image', str(image)] if image is not None else ['--video', str(media or self.original)]
        args += list(extra_args)
        result = subprocess.run(args, input=json.dumps({'platform': platform, 'data': data}, ensure_ascii=False).encode('utf-8'),
                                capture_output=True, timeout=60, env={**os.environ, 'PYTHONUTF8': '1', 'PYTHONIOENCODING': 'utf-8'})
        return result

    def output_paths(self, platform='xiaohongshu'):
        target = self.folder / '平台素材' / PLATFORMS[platform][0]
        return target / '封面.jpg', target / '编辑数据.json'

    def assert_color(self, path, color, point=(20, 40)):
        with Image.open(path) as image:
            pixel = image.convert('RGB').getpixel(point)
        for actual, expected in zip(pixel, color):
            self.assertLessEqual(abs(actual - expected), 12, (pixel, color))

    def assert_ok(self, result):
        self.assertEqual(result.returncode, 0, result.stderr.decode('utf-8', errors='replace'))

    def seed_existing(self, source=None):
        self.assert_ok(self.invoke())
        cover_path, record_path = self.output_paths()
        data = json.loads(record_path.read_text(encoding='utf-8'))
        data['extension'] = {'nested': '保留旧扩展'}
        data['asset_snapshot'] = {'keep': True}
        if source is not None:
            data['cover_source'] = source
        record_path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        return cover_path.read_bytes(), record_path.read_bytes()

    def assert_existing_unchanged(self, expected):
        paths = self.output_paths()
        self.assertEqual(tuple(path.read_bytes() for path in paths), expected)

    def test_original_uses_its_nonzero_seconds_and_keeps_extensions(self):
        self.seed_existing()
        self.assert_ok(self.invoke(self.source()))
        image_path, record_path = self.output_paths()
        self.assert_color(image_path, (0, 0, 255))
        stored = json.loads(record_path.read_text(encoding='utf-8'))
        self.assertEqual(stored['frame_seconds'], 1.25)
        self.assertEqual(stored['cover_source']['final_seconds'], .25)
        self.assertEqual(stored['extension'], {'nested': '保留旧扩展'})
        self.assertEqual(stored['asset_snapshot'], {'keep': True})

    def test_final_uses_final_video_and_its_own_nonzero_seconds(self):
        source = self.source('final', original=.25, final=1.25)
        self.assert_ok(self.invoke(source, media=self.final))
        image_path, record_path = self.output_paths()
        self.assert_color(image_path, (0, 128, 0))
        stored = json.loads(record_path.read_text(encoding='utf-8'))
        self.assertEqual(stored['frame_seconds'], .25)
        self.assertEqual(stored['cover_source'], source)

    def test_legacy_frame_seconds_and_direct_cover_call_still_render(self):
        self.assert_ok(self.invoke(row={'frame_seconds': 1.25}))
        self.assert_color(self.output_paths()[0], (0, 0, 255))
        self.assert_ok(self.invoke(row={'frame_seconds': None}))
        self.assert_color(self.output_paths()[0], (255, 0, 0))
        image_path = self.folder / 'direct.jpg'
        cover(self.original, image_path, 'Legacy', 1.25, (160, 240), mask_opacity=0,
              title_font='custom', custom_font=self.font, title_size=48)
        self.assert_color(image_path, (0, 0, 255))

    def test_image_is_composited_with_title_mask_ip_at_all_platform_sizes(self):
        for platform, (_, size) in PLATFORMS.items():
            with self.subTest(platform=platform):
                self.assert_ok(self.invoke(self.source('image'), image=self.image, platform=platform,
                                           row={'mask_opacity': 50, 'logo_position': 'left', 'logo_size': 20},
                                           extra_args=('--logo', str(self.logo), '--mask', str(self.mask))))
                image_path, record_path = self.output_paths(platform)
                with Image.open(image_path) as output:
                    self.assertEqual(output.size, size)
                    self.assertEqual(output.format, 'JPEG')
                    self.assert_color(image_path, (206, 83, 199))
                    self.assertGreater(output.getpixel((round(size[0] * .10), round(size[1] * .90)))[1], 220)
                    title_region = output.crop((size[0] * .2, size[1] * .47, size[0] * .8, size[1] * .53))
                    self.assertGreater(max(min(pixel) for pixel in title_region.getdata()), 230, '标题必须画在底图上')
                self.assertEqual(json.loads(record_path.read_text(encoding='utf-8'))['frame_seconds'], 1.25)

    def test_uploaded_jpeg_exif_orientation_applies_before_fit(self):
        source = Image.new('RGB', (240, 120), 'red')
        ImageDraw.Draw(source).rectangle((120, 0, 239, 119), fill='blue')
        exif = source.getexif()
        exif[274] = 6
        path = self.folder / 'rotated.jpg'
        source.save(path, exif=exif)
        output = self.folder / 'oriented.jpg'
        cover(None, output, 'Exif', 0, (120, 240), mask_opacity=0,
              title_font='custom', custom_font=self.font, title_size=48, background_image=path)
        self.assert_color(output, (255, 0, 0), (20, 20))
        self.assert_color(output, (0, 0, 255), (20, 220))

    def test_future_or_malformed_existing_source_cannot_be_overwritten(self):
        malformed = [None, [], {'version': 2}, {**self.source(), 'original_seconds': True},
                     {**self.source(), 'kind': 'other'}, {**self.source(), 'source_id': 'other'}]
        malformed += [{key: value for key, value in self.source().items() if key != field}
                      for field in ('image_ref', 'snapshot')]
        for bad_source in malformed:
            with self.subTest(source=bad_source):
                self.seed_existing()
                cover_path, record_path = self.output_paths()
                stored = json.loads(record_path.read_text(encoding='utf-8'))
                stored['cover_source'] = bad_source
                record_path.write_text(json.dumps(stored, ensure_ascii=False), encoding='utf-8')
                before = cover_path.read_bytes(), record_path.read_bytes()
                result = self.invoke(self.source())
                self.assertNotEqual(result.returncode, 0)
                self.assert_existing_unchanged(before)
                record_path.unlink()

    def test_invalid_incoming_source_preserves_valid_jpg_and_json(self):
        before = self.seed_existing(self.source())
        bad_sources = [None, [], {'version': 7}]
        for field, value in (('version', True), ('original_seconds', -1), ('final_seconds', '1.25'),
                             ('final_seconds', float('inf')), ('original_seconds', float('nan')),
                             ('image_ref', '../uncontrolled.png'), ('snapshot', None)):
            source = copy.deepcopy(self.source('image'))
            source[field] = value
            bad_sources.append(source)
        for source in bad_sources:
            with self.subTest(source=source):
                result = self.invoke(row={'cover_source': source})
                self.assertNotEqual(result.returncode, 0)
                self.assert_existing_unchanged(before)

    def test_corrupt_image_and_out_of_range_frame_keep_previous_outputs(self):
        before = self.seed_existing()
        broken = self.folder / 'broken.png'
        broken.write_bytes(b'not an image')
        self.assertNotEqual(self.invoke(self.source('image'), image=broken).returncode, 0)
        self.assert_existing_unchanged(before)
        for timestamp in (2, 2.00001, 50):
            with self.subTest(timestamp=timestamp):
                result = self.invoke(self.source(original=timestamp))
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('超出视频时长', result.stderr.decode('utf-8'))
                self.assert_existing_unchanged(before)

    def test_cli_source_kind_mismatch_or_both_inputs_is_rejected(self):
        before = self.seed_existing()
        for source, image, extra in ((None, self.image, ()), (self.source('image'), None, ()),
                                     (self.source(), self.image, ()),
                                     (self.source(), None, ('--image', str(self.image)))):
            with self.subTest(source=source, image=image, extra=extra):
                self.assertNotEqual(self.invoke(source, image=image, extra_args=extra).returncode, 0)
                self.assert_existing_unchanged(before)


if __name__ == '__main__':
    unittest.main()
