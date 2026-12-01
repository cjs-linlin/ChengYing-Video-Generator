import subprocess, tempfile, unittest, sys
from pathlib import Path
from PIL import Image, ImageChops
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from platform_assets import cover
from runtime_tools import tool_path

class CoverFontTests(unittest.TestCase):
    def test_actual_rendered_glyphs_change_with_font(self):
        with tempfile.TemporaryDirectory(prefix='cover-font-test-') as tmp:
            root = Path(tmp)
            video = root / 'input.mp4'
            subprocess.run([tool_path('ffmpeg'),'-nostdin','-v','error','-f','lavfi','-i','color=c=gray:s=320x180:r=1:d=1','-c:v','libx264','-pix_fmt','yuv420p',str(video)],check=True)
            fang, hei, repeat = (root / x for x in ['fang.jpg','hei.jpg','repeat.jpg'])
            kwargs = dict(video=video,title='芙蓉王千分请安尺去取',timestamp=0,dimensions=(1080,1440),mask_opacity=45,title_color='#000000',title_size=124,title_weight='bold',title_outline=True)
            cover(output=fang,title_font='FangSong',**kwargs)
            cover(output=repeat,title_font='FangSong',**kwargs)
            cover(output=hei,title_font='SimHei',**kwargs)
            self.assertEqual(fang.read_bytes(),repeat.read_bytes())
            with Image.open(fang) as a, Image.open(hei) as b:
                bbox = ImageChops.difference(a.convert('RGB'),b.convert('RGB')).getbbox()
                self.assertIsNotNone(bbox)
                self.assertGreater(bbox[2]-bbox[0],100)

if __name__=='__main__': unittest.main()
