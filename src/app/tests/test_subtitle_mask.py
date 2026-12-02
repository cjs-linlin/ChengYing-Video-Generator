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
from runtime_tools import tool_path
from tts_provider import SynthesisResult


class ControlledProvider:
    def __init__(self, audio, events):
        self.audio = audio
        self.events = events
        self.requests = []

    async def synthesize(self, text, voice, rate, output_path, need_timings=True):
        self.requests.append(need_timings)
        shutil.copyfile(self.audio, output_path)
        return SynthesisResult(Path(output_path), self.events)


class SubtitleMaskRenderingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cache = Path(__file__).resolve().parent / '.cache' / 'stage1' / 'python'
        cache.mkdir(parents=True, exist_ok=True)
        cls.temp = tempfile.TemporaryDirectory(dir=cache, prefix='subtitle-mask-')
        cls.root = Path(cls.temp.name)
        cls.video = cls.root / 'source.mp4'
        cls.audio = cls.root / 'voice.mp3'
        cls.text = cls.root / 'script.txt'
        cls.text.write_text('字幕测试', encoding='utf-8')
        subprocess.run([tool_path('ffmpeg'),'-nostdin','-v','error','-f','lavfi','-i','color=c=0x1e3c96:s=360x640:r=15:d=1.5','-c:v','libx264','-pix_fmt','yuv420p',str(cls.video)], check=True)
        subprocess.run([tool_path('ffmpeg'),'-nostdin','-v','error','-f','lavfi','-i','sine=frequency=440:duration=1.3','-c:a','libmp3lame',str(cls.audio)], check=True)
        cls.image = cls.root / 'transparent.png'
        Image.new('RGBA', (10, 10), (240, 20, 10, 128)).save(cls.image)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def run_video(self, name, extra, events=None):
        out = self.root / name
        provider = ControlledProvider(self.audio, [{'text': '字幕测试', 'offset': 0, 'duration': 10000000}] if events is None else events)
        argv = ['media_prototype.py', '--video', str(self.video), '--text', str(self.text), '--output', str(out), *extra]
        with patch.object(sys, 'argv', argv), patch.object(media, 'get_provider', return_value=provider), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            media.main()
        self.assertEqual(provider.requests, ['--no-subtitle' not in extra])
        return out

    def make_video(self, name, extra):
        out = self.run_video(name, extra)
        frame = subprocess.run([tool_path('ffmpeg'),'-nostdin','-v','error','-ss','0.4','-i',str(out / 'final.mp4'),'-frames:v','1','-f','image2pipe','-vcodec','png','-'], capture_output=True, check=True).stdout
        with Image.open(io.BytesIO(frame)) as im:
            # Sample inside the left padding (away from text and round corners).
            box = media.subtitle_box_layout(1080, 1920, 14, 'bottom', '字幕测试')
            return im.convert('RGB').getpixel((round(box['left'] + 20), round(box['top'] + box['height'] / 2))), im.convert('RGB').getpixel((24, 1918))

    def assert_color_near(self, actual, expected, tolerance=14):
        for a, b in zip(actual, expected): self.assertLessEqual(abs(a-b), tolerance, (actual, expected))

    def test_closed_and_legacy_boolean_are_readable_without_full_width_mask(self):
        base, outside = self.make_video('closed', ['--no-subtitle-mask'])
        legacy, _ = self.make_video('legacy', [])
        self.assert_color_near(base, (30,60,150))
        self.assert_color_near(legacy, (15, 30, 75))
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
                subprocess.run([tool_path('ffmpeg'),'-nostdin','-v','error','-f','lavfi','-i',f'color=c=blue:s={size}:r=5:d=1', '-vf', filters, '-c:v','libx264','-pix_fmt','yuv420p',str(source)],check=True)
                out = self.root / (name + '-result')
                provider = ControlledProvider(self.audio, [])
                argv = ['media_prototype.py','--video',str(source),'--text',str(self.text),'--output',str(out),'--aspect',aspect,'--no-subtitle']
                with patch.object(sys,'argv',argv), patch.object(media,'get_provider',return_value=provider), contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                    media.main()
                frame = subprocess.run([tool_path('ffmpeg'),'-nostdin','-v','error','-i',str(out / 'final.mp4'),'-frames:v','1','-f','image2pipe','-vcodec','png','-'],capture_output=True,check=True).stdout
                with Image.open(io.BytesIO(frame)) as image:
                    self.assertEqual(image.size, expected_size)
                    for x, y, color in points: self.assert_color_near(image.convert('RGB').getpixel((x,y)), color, 25)

    def test_subtitles_disabled_never_build_cues_and_allow_no_timings(self):
        import json
        with patch.object(media, 'build_cues', side_effect=AssertionError('字幕关闭时不应构建字幕')), patch.object(media, 'to_srt', side_effect=AssertionError('字幕关闭时不应写字幕')):
            out = self.run_video('audio-only', ['--no-subtitle'], events=[])
        report = json.loads((out / 'report.json').read_text(encoding='utf-8'))
        self.assertEqual(report['subtitle_events'], 0)
        self.assertFalse((out / 'subtitle.srt').exists())
        self.assertEqual({stream['type'] for stream in report['streams']}, {'video', 'audio'})
        self.assertGreater((out / 'final.mp4').stat().st_size, 0)

    def test_subtitles_enabled_reject_missing_or_incomplete_timings(self):
        for name, events in [('no-timings', []), ('incomplete-timings', [{'text': '字幕', 'offset': 0, 'duration': 5000000}])]:
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, '时间信息'):
                self.run_video(name, [], events=events)
            self.assertFalse((self.root / name / 'final.mp4').exists())

    def test_subtitles_enabled_build_real_srt_from_provider_events(self):
        import json
        out = self.run_video('real-srt', [])
        self.assertEqual((out / 'subtitle.srt').read_text(encoding='utf-8'), '1\n00:00:00,000 --> 00:00:01,000\n字幕测试\n')
        self.assertEqual(json.loads((out / 'report.json').read_text(encoding='utf-8'))['subtitle_events'], 1)

    def test_geometry_tracks_text_size_multiline_and_position(self):
        short = media.subtitle_box_layout(360, 640, 14, 'bottom', '短句')
        long = media.subtitle_box_layout(360, 640, 14, 'bottom', '这是较长的字幕文字')
        multiline = media.subtitle_box_layout(360, 640, 14, 'bottom', '第一行\n第二行')
        self.assertLess(short['width'], long['width'])
        self.assertGreater(multiline['height'], short['height'])
        for text in ['短句', '第一行\n第二行', '这是一条很长很长需要自动换行显示的字幕文字']:
            mask = media.render_subtitle_mask(360,640,14,'bottom','color','#ff0000',50,text=text)
            box = media.subtitle_box_layout(360,640,14,'bottom',text)
            self.assertEqual(mask.getpixel((0, 639))[3], 0)
            self.assertEqual(mask.getpixel((180, 639))[3], 0)
            self.assertEqual(mask.getpixel((180, round(box['top'] + box['height'] / 2)))[3], 128)
            self.assertLessEqual(box['width'], 360 * .92)
        raised = media.subtitle_box_layout(360,640,14,'higher','短句')
        self.assertLess(raised['top'], short['top'])


if __name__ == '__main__': unittest.main()
