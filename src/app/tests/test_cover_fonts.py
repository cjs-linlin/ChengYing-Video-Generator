"""Subtitle font rendering stays independent from the retired cover font service."""
import sys
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))
import media_prototype


class CoverFontTests(unittest.TestCase):
    def test_subtitle_fonts_use_media_prototype_not_deleted_font_service(self):
        self.assertEqual(set(media_prototype.SUBTITLE_FONTS),
                         {'Microsoft YaHei', 'SimHei', 'SimSun'})
        for name, filename in media_prototype.SUBTITLE_FONTS.items():
            self.assertTrue(name and filename.endswith(('.ttc', '.ttf')))
        source = (APP / 'media_prototype.py').read_text(encoding='utf-8')
        self.assertNotIn('font_service', source)
        self.assertNotIn('platform_assets', source)
        self.assertIn('ImageFont.truetype', source)

    def test_retired_cover_font_module_and_desktop_compatibility_slots_remain(self):
        self.assertFalse((APP / 'font_service.py').exists())
        for relative in ('desktop/cover-fonts.cjs', 'desktop/core/cover-mask.cjs',
                         'desktop/core/cover-source.cjs', 'src/cover-mask.mjs'):
            self.assertTrue((APP / relative).is_file(), relative)
        fonts = APP / 'desktop' / 'assets' / 'fonts' / 'manifest.json'
        self.assertTrue(fonts.is_file(), '模板/旧任务五项快照依赖的内置字体资产保留')


if __name__ == '__main__':
    unittest.main()
