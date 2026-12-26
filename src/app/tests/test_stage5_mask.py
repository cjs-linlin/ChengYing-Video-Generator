"""Content-sized subtitle frame regression, including actual encoded MP4s."""
import asyncio
import hashlib
import io
import json
import math
import subprocess
import sys
import unittest
import uuid
import wave
from pathlib import Path
from unittest.mock import patch

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import media_prototype
import multistage_media
import narration_prepare
from runtime_tools import tool_path
from tts_provider import SynthesisResult


class TightSubtitleMaskTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(__file__).resolve().parent / '.cache' / 'stage5-mask' / str(uuid.uuid4())
        cls.root.mkdir(parents=True)

    def run_ffmpeg(self, *args, **kwargs):
        return subprocess.run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', *map(str, args)], check=True, capture_output=True, **kwargs)

    def test_wrapping_does_not_leave_chinese_punctuation_alone(self):
        text = '字幕应该跟着声音逐句出现，'
        box = media_prototype.subtitle_box_layout(1080, 1920, 14, 'bottom', text)
        self.assertEqual(''.join(box['lines']), text)
        self.assertEqual(box['lines'], ['字幕应该跟着声音逐句出', '现，'])
        for text in ['不能把整段文案堆在屏幕里。', '这是前一行（引号内的文字继续）', '请看这个标题“文字内容和标点”']:
            lines = media_prototype.subtitle_box_layout(1080, 1920, 14, 'bottom', text)['lines']
            self.assertEqual(''.join(lines), text)
            self.assertTrue(all(line[0] not in '，。！？；：、）】》”’' for line in lines))
            self.assertTrue(all(line[-1] not in '（【《“‘' for line in lines))

    def test_raster_follows_text_with_uniform_padding_and_rounded_corners(self):
        for size, position in [(14, 'bottom'), (32, 'higher'), (12, 'low')]:
            for text in ['短句', '第一行\n第二行', '这是一句较长的字幕需要自动换行保持画面左右留白']:
                mask = media_prototype.render_subtitle_mask(360, 640, size, position, 'color', '#000000', 60, text=text)
                box = media_prototype.subtitle_box_layout(360, 640, size, position, text)
                x, y = round(box['left']), round(box['top'])
                self.assertEqual(mask.getpixel((180, 639))[3], 0)
                self.assertEqual(mask.getpixel((0, y))[3], 0)
                self.assertLess(mask.getpixel((x, y))[3], 5)
                self.assertEqual(mask.getpixel((180, round(y + box['height'] / 2)))[3], 153)
                self.assertEqual(box['paddingX'], 12 * 640 / 384)
                self.assertEqual(box['paddingY'], 6 * 640 / 384)
                self.assertLessEqual(box['width'], 360 * .92)
        alias = media_prototype.render_subtitle_mask(360, 640, 14, 'bottom', 'gradient', '#000000', 60, text='兼容旧值')
        color = media_prototype.render_subtitle_mask(360, 640, 14, 'bottom', 'color', '#000000', 60, text='兼容旧值')
        self.assertEqual(alias.tobytes(), color.tobytes())

    def test_actual_multistage_tight_frames_follow_cues_without_audio_changes(self):
        root = self.root / 'actual-media'
        root.mkdir()
        source, raw = root / 'source.mp4', root / 'source.mp3'
        self.run_ffmpeg('-f', 'lavfi', '-i', 'color=c=0xc0c0c0:s=320x320:r=15:d=1.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source)
        self.run_ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.237', '-c:a', 'libmp3lame', raw)
        text = '字幕测试。底框随字幕宽度。'
        request = {'version': 1, 'provider': 'edge', 'providerVersion': 1, 'text': text,
            'voice': 'zh-CN-XiaoxiaoNeural', 'ratePercent': 0, 'sampleRate': 48000, 'channels': 1, 'sampleFormat': 's16le', 'eventVersion': 1}
        key = hashlib.sha256(json.dumps(request, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()

        class Provider:
            calls = 0

            async def synthesize(self, text, voice, rate, output, need_timings):
                self.calls += 1
                Path(output).write_bytes(raw.read_bytes())
                return SynthesisResult(Path(output), [
                    {'type': 'WordBoundary', 'text': '字幕测试', 'offset': 500_000, 'duration': 4_000_000},
                    {'type': 'WordBoundary', 'text': '底框随字幕宽度', 'offset': 6_000_000, 'duration': 5_000_000}])

        provider = Provider()
        prepared = root / 'prepared'
        with patch.object(narration_prepare, 'get_provider', return_value=provider):
            manifest = asyncio.run(narration_prepare.prepare({'version': 1, 'key': key, 'request': request}, prepared))
        samples = manifest['sampleCount']
        frames = math.ceil(samples * 30 / 48000)
        plan = {'version': 1, 'sampleRate': 48000, 'fps': 30, 'totalSamples': samples, 'totalFrames': frames,
            'showTags': False, 'tagPosition': 'left', 'settings': {
                'videoAspect': '1:1', 'subtitle': True, 'subtitleFont': 'Microsoft YaHei', 'subtitleSize': 14,
                'subtitleColor': 'white', 'subtitlePosition': 'bottom', 'subtitleMask': True,
                'subtitleMaskStyle': {'mode': 'color', 'color': '#000000', 'opacity': 60}, 'music': False},
            'assets': {'musicPath': None, 'subtitleMaskPath': None}, 'stages': [{
                'id': str(uuid.uuid4()), 'label': '', 'text': text, 'source': {'path': str(source), 'inSeconds': 0, 'outSeconds': 1.5},
                'narration': {'key': key, 'sampleCount': samples, 'rawPath': str(prepared / 'raw.mp3'), 'pcmPath': str(prepared / 'voice.wav'),
                    'eventsPath': str(prepared / 'events.json'), 'manifestPath': str(prepared / 'manifest.json')},
                'startSample': 0, 'endSample': samples, 'startFrame': 0, 'endFrame': frames, 'speed': 1.5 * 48000 / samples}]}
        image_file = root / 'half-transparent.png'
        Image.new('RGBA', (16, 16), (240, 20, 10, 128)).save(image_file)
        results = []
        for mode in ['color', 'image']:
            if mode == 'image':
                plan['settings']['subtitleMaskStyle'] = {'mode': 'image', 'color': '#000000', 'opacity': 50}
                plan['assets']['subtitleMaskPath'] = str(image_file)
            output = root / mode
            with patch.object(narration_prepare, 'get_provider', side_effect=AssertionError('mask must not change TTS')):
                report = multistage_media.render(plan, output)
            png = self.run_ffmpeg('-ss', '0.4', '-i', output / 'final.mp4', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-').stdout
            (output / 'pixel-check.png').write_bytes(png)
            with Image.open(io.BytesIO(png)) as frame:
                frame = frame.convert('RGB')
                box = media_prototype.subtitle_box_layout(frame.width, frame.height, 14, 'bottom', '字幕测试。')
                left, top = round(box['left']), round(box['top'])
                points = {label: frame.getpixel((x, y)) for label, x, y in [
                    ('outside', 24, top + 20), ('bottom', frame.width // 2, frame.height - 2),
                    ('padding', left + 18, round(top + box['height'] / 2)), ('corner', left, top)]}
                for value in points['outside'] + points['bottom'] + points['corner']:
                    self.assertLessEqual(abs(value - 192), 5)
                if mode == 'color':
                    self.assertLessEqual(abs(points['padding'][0] - 192 * .4), 6)
                else:
                    for actual, expected in zip(points['padding'], (204, 149, 146)):
                        self.assertLessEqual(abs(actual - expected), 8)
            # No permanent band during the pause between two actual cue events.
            pause = self.run_ffmpeg('-ss', '0.533', '-i', output / 'final.mp4', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-').stdout
            with Image.open(io.BytesIO(pause)) as frame:
                self.assertTrue(all(abs(value - 192) <= 5 for value in frame.convert('RGB').getpixel((left + 18, round(top + box['height'] / 2)))))
            long_box = media_prototype.subtitle_box_layout(1080,1080,14,'bottom','底框随字幕宽度。')
            self.assertGreater(long_box['width'], box['width'])
            self.assertTrue((output / 'subtitle.ass').exists())
            self.assertTrue((output / 'subtitle-mask.ffconcat').exists())
            self.assertEqual(report['total_samples'], samples)
            self.assertEqual(report['video_frame_count'], frames)
            self.assertGreaterEqual(report['tail_error_seconds'], -1e-7)
            self.assertLess(report['tail_error_seconds'], 1 / 30)
            with wave.open(str(prepared / 'voice.wav'), 'rb') as before, wave.open(str(output / 'voice.wav'), 'rb') as after:
                self.assertEqual(before.readframes(samples), after.readframes(samples))
            results.append({'mode': mode, 'points': points, 'box': {k:v for k,v in box.items() if k != 'font'}, 'samples': samples, 'frames': frames, 'tail': report['tail_error_seconds'],
                            'frame': str(output / 'pixel-check.png')})
        self.assertEqual(provider.calls, 1)
        (self.root / 'verification.json').write_text(json.dumps({'passed': True, 'providerCalls': provider.calls,
            'results': results, 'root': str(self.root)}, ensure_ascii=False, indent=2), encoding='utf-8')

    def test_actual_ass_short_long_and_multiline_glyphs_stay_inside_tight_frame(self):
        results = []
        for index, (text, size, font_name) in enumerate([
            ('短句', 14, 'Microsoft YaHei'), ('第一行\n第二行', 14, 'Microsoft YaHei'),
            ('这是一条很长的字幕需要自动换行显示', 20, 'SimHei'), ('宋体底框', 32, 'SimSun'),
            (r'C:\temp\N {文字}', 14, 'Microsoft YaHei')]):
            root = self.root / f'ass-{index}'
            root.mkdir()
            media_prototype.write_subtitle_assets([{'text':text,'start':0,'end':1000}],root,360,640,size,'bottom',font_name,'white',
                {'mode':'color','color':'#000000','opacity':60})
            frame_file = root / 'frame.png'
            self.run_ffmpeg('-f','lavfi','-i','color=c=0xc0c0c0:s=360x640:r=30:d=0.4','-f','concat','-safe','0','-i',root / 'subtitle-mask.ffconcat',
                '-filter_complex','[0:v][1:v]overlay=0:0:eof_action=pass,ass=subtitle.ass',
                '-ss','0.2','-frames:v','1',frame_file,cwd=root)
            box = media_prototype.subtitle_box_layout(360,640,size,'bottom',text,font_name)
            with Image.open(frame_file) as image:
                rgb = image.convert('RGB')
                ink = rgb.point(lambda value: 255 if value > 220 else 0).convert('L').getbbox()
                self.assertIsNotNone(ink)
                self.assertGreaterEqual(ink[0], box['left'] + box['paddingX'] - 2)
                self.assertLessEqual(ink[2], box['left'] + box['width'] - box['paddingX'] + 2)
                self.assertGreaterEqual(ink[1], box['top'] + box['paddingY'] - 2)
                self.assertLessEqual(ink[3], box['top'] + box['height'] - box['paddingY'] + 2)
                if '\\' in text:
                    # Each dangerous literal must still produce actual white
                    # glyph pixels at its measured advance, not disappear as
                    # an ASS override or cause a newline.
                    line = box['lines'][0]
                    origin = (360 - media_prototype.subtitle_text_width(box['font'], line)) / 2
                    for offset, char in enumerate(line):
                        if char not in '\\{}':
                            continue
                        x = origin + media_prototype.subtitle_text_width(box['font'], line[:offset])
                        advance = media_prototype.subtitle_text_width(box['font'], char)
                        crop = rgb.crop((round(x), round(box['top'] + box['paddingY']), round(x + advance), round(box['top'] + box['height'] - box['paddingY'])))
                        self.assertGreater(max(crop.convert('L').getdata()), 220, (char, offset))
            results.append({'text':text,'size':size,'font':font_name,'glyphBounds':ink,'frame':str(frame_file)})
        (self.root / 'ass-verification.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),encoding='utf-8')


if __name__ == '__main__':
    unittest.main()
