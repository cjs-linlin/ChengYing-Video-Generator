"""Old task cover sources no longer render, and legacy archive bytes are preserved."""
import json
import subprocess
import sys
import unittest
import uuid
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))


class LegacyCoverArchiveTests(unittest.TestCase):
    def test_old_cover_source_payload_is_rejected_and_legacy_cover_bytes_unchanged(self):
        root = Path(__file__).resolve().parent / '.cache' / 'stage3' / 'python' / ('legacy-' + str(uuid.uuid4()))
        root.mkdir(parents=True)
        legacy = root / '平台素材' / '小红书'
        legacy.mkdir(parents=True)
        cover = legacy / '封面.jpg'
        record = legacy / '编辑数据.json'
        cover.write_bytes(b'legacy archived cover bytes')
        original_record = json.dumps({
            'cover_text': '旧任务封面',
            'frame_seconds': 1.25,
            'cover_source': {
                'version': 2, 'kind': 'original', 'stage_id': str(uuid.uuid4()),
                'source_id': str(uuid.uuid4()), 'original_seconds': 1.25, 'final_seconds': .25,
                'image_ref': None, 'snapshot': {'name': '旧来源'},
            },
            'extension': {'nested': '保留旧扩展'},
        }, ensure_ascii=False, indent=2)
        record.write_text(original_record, encoding='utf-8')
        before = cover.read_bytes(), record.read_text(encoding='utf-8')
        entry = APP / 'backend_entry.py'
        result = subprocess.run([sys.executable, str(entry), 'platform', '--folder', str(root),
                                 '--video', str(root / 'original.mp4')],
                                input=json.dumps({'platform': 'xiaohongshu', 'data': json.loads(original_record)},
                                                 ensure_ascii=False).encode('utf-8'),
                                capture_output=True, timeout=60,
                                env={**__import__('os').environ, 'PYTHONUTF8': '1', 'PYTHONIOENCODING': 'utf-8'})
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('未知后台操作类型', result.stderr.decode('utf-8', errors='replace'))
        self.assertEqual(cover.read_bytes(), before[0])
        self.assertEqual(record.read_text(encoding='utf-8'), before[1])
        self.assertFalse((root / '平台素材' / '抖音').exists())

    def test_cover_source_compatibility_module_remains_for_legacy_tasks(self):
        source = (APP / 'desktop' / 'core' / 'cover-source.cjs').read_text(encoding='utf-8')
        for token in ('normalizeCoverSource', 'originalSourceRelative', 'regularFile'):
            self.assertIn(token, source)
        self.assertFalse((APP / 'platform_assets.py').exists())


if __name__ == '__main__':
    unittest.main()
