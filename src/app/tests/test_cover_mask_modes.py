"""Legacy cover mask/font modules are retained only as invisible compatibility slots."""
import sys
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))


class CoverMaskModeTests(unittest.TestCase):
    def test_five_legacy_mask_modes_remain_defined_for_old_tasks_and_templates(self):
        backend_mask = (APP / 'desktop' / 'core' / 'cover-mask.cjs').read_text(encoding='utf-8')
        frontend_mask = (APP / 'src' / 'cover-mask.mjs').read_text(encoding='utf-8')
        for mode in ('none', 'bottom-gradient', 'vignette', 'color', 'image'):
            self.assertIn(mode, backend_mask)
            self.assertIn(mode, frontend_mask)
        for legacy in ('custom', 'white'):
            self.assertIn(legacy, backend_mask)
            self.assertIn(legacy, frontend_mask)

    def test_legacy_cover_assets_are_not_rendered_by_python_backend(self):
        for removed in ('platform_assets.py', 'font_service.py'):
            self.assertFalse((APP / removed).exists(), removed)
        entry = (APP / 'backend_entry.py').read_text(encoding='utf-8')
        self.assertNotIn('platform_assets', entry)
        self.assertNotIn('font_service', entry)
        for name in ('tests/test_platform_assets.py', 'tests/test_cover_fonts.py'):
            source = (APP / name).read_text(encoding='utf-8')
            self.assertNotIn('from platform_assets', source)
            self.assertNotIn('import platform_assets', source)


if __name__ == '__main__':
    unittest.main()
