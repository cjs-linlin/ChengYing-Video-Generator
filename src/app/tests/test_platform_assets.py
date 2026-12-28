"""Retired platform-cover backend: CLI actions are gone and old archives stay untouched."""
import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))


class RetiredPlatformBackendTests(unittest.TestCase):
    def test_platform_and_font_modules_are_removed(self):
        for name in ('platform_assets', 'font_service'):
            self.assertIsNone(importlib.util.find_spec(name), name)

    def test_backend_cli_rejects_retired_actions_without_touching_legacy_archive(self):
        root = Path(__file__).resolve().parent / '.cache' / 'stage1' / 'python' / ('retired-' + str(uuid.uuid4()))
        root.mkdir(parents=True)
        legacy = root / '平台素材' / '小红书'
        legacy.mkdir(parents=True)
        cover = legacy / '封面.jpg'
        record = legacy / '编辑数据.json'
        cover.write_bytes(b'previous valid cover')
        record.write_text('{"cover_text":"旧封面","extension":{"keep":true}}', encoding='utf-8')
        before = cover.read_bytes(), record.read_bytes()
        entry = APP / 'backend_entry.py'
        payload = {'platform': 'xiaohongshu', 'data': {'cover_text': '新封面', 'frame_seconds': 0}}
        for action, extra in (('platform', ['--video', str(root / 'missing.mp4'), '--folder', str(root)]),
                              ('font', ['--font', str(root / 'missing.ttf')])):
            with self.subTest(action=action):
                env = {**os.environ, 'PYTHONUTF8': '0', 'PYTHONIOENCODING': 'cp1252'}
                result = subprocess.run([sys.executable, str(entry), action, *extra],
                                        input=__import__('json').dumps(payload, ensure_ascii=False).encode('utf-8'),
                                        capture_output=True, env=env, timeout=60)
                self.assertNotEqual(result.returncode, 0)
                text = (result.stderr + result.stdout).decode('utf-8', errors='replace')
                self.assertIn('未知后台操作类型', text)
                self.assertEqual((cover.read_bytes(), record.read_bytes()), before, '旧归档字节不得被改写')
                self.assertFalse((root / '新封面.jpg').exists())

    def test_backend_entry_no_longer_imports_or_maps_cover_services(self):
        source = (APP / 'backend_entry.py').read_text(encoding='utf-8')
        for token in ('platform_assets', 'font_service', "action == 'platform'", "action == 'font'"):
            self.assertNotIn(token, source)


if __name__ == '__main__':
    unittest.main()
