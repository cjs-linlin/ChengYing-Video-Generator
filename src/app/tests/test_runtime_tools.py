import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from runtime_tools import tool_path


class RuntimeToolTests(unittest.TestCase):
    def setUp(self):
        cache = Path(__file__).resolve().parent / '.cache' / 'stage1' / 'python'
        cache.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=cache, prefix='tools-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.executable = self.root / '中文 tools' / 'ffmpeg.exe'
        self.executable.parent.mkdir()
        self.executable.write_bytes(b'test executable')

    def test_explicit_absolute_tool_wins_over_path(self):
        with patch.dict(os.environ, {'STUDIO_FFMPEG_PATH': str(self.executable)}), patch('runtime_tools.shutil.which', return_value=None):
            self.assertEqual(tool_path('ffmpeg'), str(self.executable.resolve()))

    def test_explicit_invalid_tool_does_not_fall_back(self):
        for invalid in ('', 'relative/ffmpeg.exe', str(self.root / 'missing.exe'), str(self.executable.parent)):
            with self.subTest(invalid=invalid), patch.dict(os.environ, {'STUDIO_FFMPEG_PATH': invalid}), patch('runtime_tools.shutil.which', return_value=str(self.executable)):
                with self.assertRaisesRegex((ValueError, FileNotFoundError), 'ffmpeg'):
                    tool_path('ffmpeg')

    def test_direct_cli_falls_back_to_absolute_path_tool(self):
        with patch.dict(os.environ, {}, clear=True), patch('runtime_tools.shutil.which', return_value=str(self.executable)):
            self.assertEqual(tool_path('ffmpeg'), str(self.executable.resolve()))

    def test_missing_tool_has_actionable_tool_name(self):
        with patch.dict(os.environ, {}, clear=True), patch('runtime_tools.shutil.which', return_value=None):
            with self.assertRaisesRegex(FileNotFoundError, 'ffprobe'):
                tool_path('ffprobe')

    def test_unknown_tool_is_rejected(self):
        with self.assertRaisesRegex(ValueError, 'unknown'):
            tool_path('unknown')


if __name__ == '__main__':
    unittest.main()
