import contextlib
import io
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import media_prototype as media


class SubtitleMaskRenderingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='studio-subtitle-mask-')
        cls.root = Path(cls.temp.name)
        cls.video = cls.root / 'source.mp4'
        cls.audio = cls.root / 'voice.mp3'
        cls.text = cls.root / 'script.txt'
        cls.text.write_text('字幕测试', encoding='utf-8')
        subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i','color=c=0x1e3c96:s=360x640:r=15:d=1.5','-c:v','libx264','-pix_fmt','yuv420p',str(cls.video)], check=True)
        subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i','sine=frequency=440:duration=1.3','-c:a','libmp3lame',str(cls.audio)], check=True)
        cls.image = cls.root / 'transparent.png'
        Image.new('RGBA', (10, 10), (240, 20, 10, 128)).save(cls.image)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def make_video(self, name, extra):
        out = self.root / name
        async def fake_synthesize(text, voice, folder, rate):
            shutil.copyfile(self.audio, folder / 'voice.mp3')
            (folder / 'subtitle.srt').write_text('1\n00:00:00,000 --> 00:00:01,000\n字幕测试\n', encoding='utf8')
            return 1
        argv = ['media_prototype.py', '--video', str(self.video), '--text', str(self.text), '--output', str(out), *extra]
        with patch.object(sys, 'argv', argv), patch.object(media, 'synthesize', fake_synthesize), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            media.main()
        frame = subprocess.run(['ffmpeg','-nostdin','-v','error','-ss','0.4','-i',str(out / 'final.mp4'),'-frames:v','1','-f','image2pipe','-vcodec','png','-'], capture_output=True, check=True).stdout
        with Image.open(io.BytesIO(frame)) as im:
            return im.convert('RGB').getpixel((24, 1695)), im.convert('RGB').getpixel((24, 300))

    def assert_color_near(self, actual, expected, tolerance=14):
        for a, b in zip(actual, expected): self.assertLessEqual(abs(a-b), tolerance, (actual, expected))

    def test_closed_and_legacy_boolean_keep_background_at_band_edge(self):
        base, outside = self.make_video('closed', ['--no-subtitle-mask'])
        legacy, _ = self.make_video('legacy', [])
        self.assert_color_near(base, (30,60,150))
        self.assert_color_near(legacy, base)
        self.assert_color_near(outside, base)

    def test_solid_color_and_transparent_image_alpha_are_composited(self):
        solid, outside = self.make_video('solid', ['--subtitle-mask-mode','color','--subtitle-mask-color','#f0140a','--subtitle-mask-opacity','50'])
        image, _ = self.make_video('image', ['--subtitle-mask-mode','image','--subtitle-mask-opacity','50','--subtitle-mask-image',str(self.image)])
        zero, _ = self.make_video('zero', ['--subtitle-mask-mode','color','--subtitle-mask-color','#f0140a','--subtitle-mask-opacity','0'])
        opaque, _ = self.make_video('opaque', ['--subtitle-mask-mode','color','--subtitle-mask-color','#20d050','--subtitle-mask-opacity','100'])
        image_full, _ = self.make_video('image-full', ['--subtitle-mask-mode','image','--subtitle-mask-opacity','100','--subtitle-mask-image',str(self.image)])
        disabled, _ = self.make_video('no-subtitle', ['--no-subtitle','--subtitle-mask-mode','color','--subtitle-mask-color','#20d050','--subtitle-mask-opacity','100'])
        self.assert_color_near(outside, (30,60,150))
        self.assert_color_near(solid, (135,40,80))
        self.assert_color_near(image, (83,50,115))
        self.assert_color_near(zero, (30,60,150))
        self.assert_color_near(opaque, (32,208,80))
        self.assert_color_near(image_full, (135,40,80))
        self.assert_color_near(disabled, (30,60,150))

    def test_high_resolution_preserves_full_frame_and_pads_black(self):
        # Distinct edges reveal any crop; use both horizontal and vertical sources.
        for name, size, aspect, expected_size, points in [
            ('landscape', '320x180', '9:16', (1080, 1920), [(540, 50, (0, 0, 0)), (25, 960, (255, 0, 0)), (1055, 960, (0, 255, 0))]),
            ('portrait', '180x320', '16:9', (1920, 1080), [(50, 540, (0, 0, 0)), (960, 25, (255, 0, 0)), (960, 1055, (0, 255, 0))]),
        ]:
            with self.subTest(name=name):
                source = self.root / (name + '.mp4')
                # Colored edge bands on all sides; green is drawn last on the far edge.
                horizontal = name == 'landscape'
                filters = ('drawbox=x=0:y=0:w=30:h=ih:color=red:t=fill,drawbox=x=iw-30:y=0:w=30:h=ih:color=lime:t=fill' if horizontal else
                           'drawbox=x=0:y=0:w=iw:h=30:color=red:t=fill,drawbox=x=0:y=ih-30:w=iw:h=30:color=lime:t=fill')
                subprocess.run(['ffmpeg','-nostdin','-v','error','-f','lavfi','-i',f'color=c=blue:s={size}:r=5:d=1', '-vf', filters, '-c:v','libx264','-pix_fmt','yuv420p',str(source)],check=True)
                out = self.root / (name + '-result')
                async def fake_synthesize(text, voice, folder, rate):
                    shutil.copyfile(self.audio, folder / 'voice.mp3')
                    (folder / 'subtitle.srt').write_text('', encoding='utf8')
                    return 0
                argv = ['media_prototype.py','--video',str(source),'--text',str(self.text),'--output',str(out),'--aspect',aspect,'--no-subtitle']
                with patch.object(sys,'argv',argv), patch.object(media,'synthesize',fake_synthesize), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                    media.main()
                frame = subprocess.run(['ffmpeg','-nostdin','-v','error','-i',str(out / 'final.mp4'),'-frames:v','1','-f','image2pipe','-vcodec','png','-'],capture_output=True,check=True).stdout
                with Image.open(io.BytesIO(frame)) as image:
                    self.assertEqual(image.size, expected_size)
                    for x, y, color in points: self.assert_color_near(image.convert('RGB').getpixel((x,y)), color, 25)

    def test_geometry_tracks_subtitle_size_and_position(self):
        mask = media.render_subtitle_mask(360,640,14,'bottom','color','#ff0000',50)
        self.assertEqual(mask.getpixel((0, 100))[3], 0)
        self.assertEqual(mask.getpixel((0, 565))[3], 128)
        raised = media.render_subtitle_mask(360,640,14,'higher','color','#ff0000',50)
        self.assertEqual(raised.getpixel((0, 565))[3], 0)
        self.assertGreater(raised.getpixel((0, 500))[3], 0)


if __name__ == '__main__': unittest.main()
