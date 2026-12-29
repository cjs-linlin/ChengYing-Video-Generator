"""Stage-label shared PNG cache and CLI contract tests."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import multistage_media as media
from runtime_tools import tool_path

APP = Path(__file__).resolve().parents[1]


class LabelCacheTests(unittest.TestCase):
    def setUp(self):
        cache = Path(__file__).resolve().parent / '.cache' / 'label-cache'
        cache.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=cache)
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()

    def run_cli(self, *args):
        return subprocess.run([sys.executable, str(APP / 'multistage_media.py'), *map(str, args)],
                              cwd=APP, capture_output=True, text=True, encoding='utf-8', check=True)

    def test_canonical_hash_matches_shared_contract(self):
        # Captured from Node labelKey and renderer labelContentKey (cross-language test).
        self.assertEqual(media.label_key('阶段1', 1080, 1920, (320, 480)),
                         '89efbd2728b2a4698241951411b51f3259439b87833ea9477284a150581b0cf7')
        self.assertEqual(media.label_key('  阶段1  ', 1080, 1920, (320.0004, 479.9996)),
                         media.label_key('阶段1', 1080, 1920, (320, 480)))
        self.assertEqual(media.label_key('A\nB', 1080, 1080), media.label_key('A\nB', 1080, 1080, (None, None)))
        self.assertNotEqual(media.label_key('阶段1', 1080, 1920, (320, 480)),
                            media.label_key('阶段1', 1080, 1920, (480, 320)))

    def test_label_plan_validation_rejects_invalid_requests(self):
        base = {'version': 1, 'text': '阶段1', 'width': 1080, 'height': 1920,
                'sourceWidth': 320, 'sourceHeight': 480}
        self.assertEqual(media.validate_label_plan(base),
                         ('阶段1', 1080, 1920, 'center', (320, 480)))
        invalid = [
            {**base, 'version': 2}, {**base, 'text': ''}, {**base, 'text': '   '},
            {**base, 'text': 'x' * 31}, {**base, 'text': 12}, {**base, 'width': 1000},
            {**base, 'width': True}, {**base, 'sourceWidth': None},
            {**base, 'sourceWidth': 0}, {**base, 'sourceWidth': True},
            {**base, 'sourceHeight': float('inf')}, {**base, 'position': 'top'},
        ]
        for request in invalid:
            with self.subTest(request=request):
                with self.assertRaises(ValueError):
                    media.validate_label_plan(request)
        without_source = {key: value for key, value in base.items() if not key.startswith('source')}
        self.assertEqual(media.validate_label_plan(without_source)[4], (None, None))

    def test_cache_dir_resolution_and_shared_render_lookup(self):
        explicit = self.root / 'explicit'
        self.assertEqual(media.label_cache_dir(explicit), explicit.absolute())
        with patch.dict(os.environ, {'STUDIO_LABEL_CACHE_DIR': str(self.root / 'env-cache')}):
            self.assertEqual(media.label_cache_dir(), (self.root / 'env-cache').absolute())

    def test_cached_label_image_reuses_valid_png_and_replaces_corrupt(self):
        cache = self.root / 'labels'
        cache.mkdir()
        first = media.cached_label_image('阶段1', 1080, 1920, 'left', cache, source_size=(320, 480))
        self.assertEqual(first.parent, cache)
        self.assertEqual(first.name, media.label_key('阶段1', 1080, 1920, (320, 480)) + '.png')
        self.assertTrue(first.is_file())
        self.assertEqual(list(cache.glob('.tmp-*')), [])
        with Image.open(first) as image:
            self.assertEqual(image.size, (1080, 1920))
            bbox = image.getchannel('A').getbbox()
            self.assertLessEqual(abs((bbox[0] + bbox[2]) / 2 - 540), 1)
            self.assertGreaterEqual(bbox[1], int(1920 * .14))
        original_mtime = first.stat().st_mtime_ns
        with patch.object(media, 'label_image', side_effect=AssertionError('valid cache must be reused')):
            second = media.cached_label_image(' 阶段1 ', 1080, 1920, 'center', cache, source_size=(320, 480))
        self.assertEqual(second, first)
        self.assertEqual(second.stat().st_mtime_ns, original_mtime)
        first.write_bytes(b'not a png')
        repaired = media.cached_label_image('阶段1', 1080, 1920, 'center', cache, source_size=(320, 480))
        self.assertEqual(repaired, first)
        self.assertEqual(list(cache.glob('.tmp-*')), [])
        with Image.open(repaired) as image:
            self.assertEqual(image.size, (1080, 1920))

    def test_label_plan_cli_renders_same_keyed_png(self):
        plan = self.root / 'label.json'
        output = self.root / 'label.png'
        plan.write_text(json.dumps({'version': 1, 'text': '阶段1', 'width': 1080, 'height': 1920,
                                    'sourceWidth': 320, 'sourceHeight': 480}, ensure_ascii=False), encoding='utf-8')
        result = json.loads(self.run_cli('--label-plan', plan, '--output', output).stdout)
        self.assertEqual(result, {'version': 1, 'key': media.label_key('阶段1', 1080, 1920, (320, 480)),
                                  'width': 1080, 'height': 1920})
        self.assertEqual(output.name, 'label.png')
        with Image.open(output) as image:
            self.assertEqual(image.mode, 'RGBA')
            self.assertEqual(image.size, (1080, 1920))
            self.assertIsNotNone(image.getchannel('A').getbbox())
        bad = self.root / 'bad-label.json'
        bad.write_text(json.dumps({'version': 1, 'text': '', 'width': 1080, 'height': 1920}), encoding='utf-8')
        failed = subprocess.run([sys.executable, str(APP / 'multistage_media.py'), '--label-plan', str(bad),
                                 '--output', str(self.root / 'bad.png')], cwd=APP, capture_output=True, text=True, encoding='utf-8')
        self.assertNotEqual(failed.returncode, 0)
        self.assertFalse((self.root / 'bad.png').exists())

    def test_probe_cli_publishes_display_dimensions(self):
        base = self.root / 'base.mp4'
        source = self.root / 'rotated.mp4'
        ffmpeg = [tool_path('ffmpeg'), '-nostdin', '-v', 'error']
        subprocess.run([*ffmpeg, '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=15:d=0.2',
                        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(base)], check=True, capture_output=True)
        subprocess.run([*ffmpeg, '-display_rotation:v:0', '90', '-i', str(base), '-c', 'copy', str(source)],
                       check=True, capture_output=True)
        result = json.loads(self.run_cli('--probe', source).stdout)
        facts = media.video_facts(source)
        self.assertEqual((result['displayWidth'], result['displayHeight']),
                         (facts['displayWidth'], facts['displayHeight']))
        self.assertEqual((result['displayWidth'], result['displayHeight']), (180, 320))
        self.assertTrue({'version', 'duration', 'width', 'height', 'displayWidth', 'displayHeight'} <= result.keys())


if __name__ == '__main__':
    unittest.main()
