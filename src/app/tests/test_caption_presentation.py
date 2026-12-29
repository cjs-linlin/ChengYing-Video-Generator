"""Real FFmpeg presentation regression using silent PCM and generated colour video.

Evidence stays under this test's UUID directory. No TTS provider, music, user
library, GUI, network access, or dependency installation is involved.
"""
import copy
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
import caption_layout as layout
import media_prototype as prototype
import multistage_media as media
import narration_prepare as narration
from runtime_tools import tool_path
from stage6_media_fixture import make_plan
from subtitle_timing import prepare_events


class CaptionPresentationMediaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(__file__).resolve().parent / '.cache' / 'caption-media' / str(uuid.uuid4())
        cls.root.mkdir(parents=True)
        cls.evidence = {'audio': 'synthetic silence; no TTS listening claim', 'root': str(cls.root)}
        print(f'Caption media evidence: {cls.root}', flush=True)

    @classmethod
    def tearDownClass(cls):
        (cls.root / 'verification.json').write_text(json.dumps(cls.evidence, ensure_ascii=False, indent=2), encoding='utf-8')

    def ffmpeg(self, *args, **kwargs):
        return subprocess.run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', *map(str, args)],
                              capture_output=True, check=True, **kwargs)

    def frame(self, file, seconds, destination):
        png = self.ffmpeg('-ss', f'{seconds:.9f}', '-i', file, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-').stdout
        Path(destination).write_bytes(png)
        return Image.open(io.BytesIO(png)).convert('RGB')

    def test_real_sar_rotation_probe_decode_and_centered_tag_geometry(self):
        root = self.root / 'display-geometry'
        root.mkdir()
        base = root / 'sar.mp4'
        self.ffmpeg('-f', 'lavfi', '-i', 'color=c=0xc04020:s=320x180:r=30:d=0.3',
                    '-vf', 'setsar=2/1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', base)
        rotated = root / 'sar-rotated.mp4'
        self.ffmpeg('-display_rotation:v:0', '90', '-i', base, '-c', 'copy', rotated)
        results = []
        for source, expected in [(base, (640, 180)), (rotated, (180, 640))]:
            facts = media.video_facts(source)
            self.assertEqual((facts['displayWidth'], facts['displayHeight']), expected)
            decoded = root / (source.stem + '-decoded.png')
            self.ffmpeg('-i', source, '-vf', "scale=w='if(gt(dar,360/640),360,max(2,trunc(640*dar/2)*2))':h='if(gt(dar,360/640),max(2,trunc(360/dar/2)*2),640)',setsar=1,pad=360:640:(ow-iw)/2:(oh-ih)/2:black",
                        '-frames:v', '1', decoded)
            with Image.open(decoded) as image:
                rgb = image.convert('RGB')
                source_bounds = rgb.getchannel('R').point(lambda value: 255 if value > 80 else 0).getbbox()
            expected_height = min(640, 360 * expected[1] / expected[0])
            self.assertLessEqual(abs(source_bounds[1] - (640 - expected_height) / 2), 2)
            self.assertLessEqual(abs((source_bounds[3] - source_bounds[1]) - expected_height), 2)
            bounds = []
            for legacy_position in ('left', 'center', 'right'):
                label = root / f'{source.stem}-{legacy_position}.png'
                media.label_image('阶段标签', 360, 640, legacy_position, label, source_size=expected)
                with Image.open(label) as image:
                    bbox = image.getchannel('A').getbbox()
                    bounds.append(bbox)
                    composite = Image.alpha_composite(Image.open(decoded).convert('RGBA'), image.convert('RGBA'))
                    composite.save(root / f'{source.stem}-{legacy_position}-composite.png')
                self.assertLessEqual(abs((bbox[0] + bbox[2]) / 2 - 180), 1)
                self.assertGreaterEqual(bbox[1], math.floor(640 * .14))
                if source == base:
                    self.assertLess(bbox[3], source_bounds[1], 'landscape tag belongs above the actual decoded main picture')
            self.assertEqual(bounds[0], bounds[1])
            self.assertEqual(bounds[1], bounds[2])
            results.append({'source': str(source), 'facts': facts, 'decodedBounds': source_bounds, 'tagBounds': bounds[0]})
        self.evidence['displayGeometry'] = results

    def test_encoded_text_fades_but_frame_obeys_cue_and_disappears_in_gaps(self):
        root = self.root / 'fade-mask'
        root.mkdir()
        cues = [{'text': '逐句字幕测试', 'start': 300, 'end': 1100},
                {'text': '大字号无标点文本也要拆成短句保持屏幕最多两行', 'start': 1500, 'end': 2300}]
        prototype.write_subtitle_assets(cues, root, 360, 640, 32, 'bottom', 'Microsoft YaHei', 'white',
                                        {'mode': 'color', 'color': '#000000', 'opacity': 60})
        ass = (root / 'subtitle.ass').read_text(encoding='utf-8')
        self.assertIn(r'\fad(120,120)', ass)
        events = [line for line in ass.splitlines() if line.startswith('Dialogue:')]
        grouped = {}
        for line in events:
            key = tuple(line.split(',')[1:3])
            grouped[key] = grouped.get(key, 0) + 1
        self.assertTrue(all(count <= 2 for count in grouped.values()), grouped)
        self.ffmpeg('-f', 'lavfi', '-i', 'color=c=0xc0c0c0:s=360x640:r=60:d=2.6',
                    '-f', 'concat', '-safe', '0', '-i', root / 'subtitle-mask.ffconcat',
                    '-filter_complex_threads', '1', '-filter_complex', '[0:v][1:v]overlay=0:0:eof_action=pass,ass=subtitle.ass',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', root / 'encoded.mp4', cwd=root)
        box = prototype.subtitle_box_layout(360, 640, 32, 'bottom', cues[0]['text'])
        crop = (0, round(box['top']), 360, 640)
        values, decoded = {}, {}
        for name, seconds in [('before', .2), ('fade-in', 19 / 60), ('half-in', .35), ('full', .6), ('half-out', 1.05), ('fade-out', 64 / 60),
                              ('gap', 1.3), ('large', 1.7), ('tail', 2.5)]:
            frame = self.frame(root / 'encoded.mp4', seconds, root / f'{name}.png')
            pixels = list(frame.crop(crop).convert('L').getdata())
            decoded[name] = pixels
            values[name] = {'time': seconds, 'brightInk': sum(max(0, value - 205) for value in pixels),
                            'darkPixels': sum(value < 130 for value in pixels)}
            if name in ('before', 'gap', 'tail'):
                self.assertLessEqual(max(abs(value - 192) for value in pixels), 5, (name, values[name]))
            elif name != 'large':
                self.assertGreater(values[name]['darkPixels'], 100, (name, values[name]))
        self.assertGreater(values['full']['brightInk'], 1000)
        self.assertLess(values['fade-in']['brightInk'], values['full']['brightInk'] * .45)
        self.assertLess(values['fade-out']['brightInk'], values['full']['brightInk'] * .65)
        self.assertGreater(values['large']['darkPixels'], 100)
        glyph_points = [index for index, value in enumerate(decoded['full']) if value > 235]
        self.assertGreater(len(glyph_points), 100)
        for name, pixels in decoded.items():
            values[name]['meanOnFullGlyphPixels'] = sum(pixels[index] for index in glyph_points) / len(glyph_points)
        self.assertLess(values['fade-in']['meanOnFullGlyphPixels'], values['half-in']['meanOnFullGlyphPixels'])
        self.assertLess(values['half-in']['meanOnFullGlyphPixels'], values['full']['meanOnFullGlyphPixels'] - 40)
        self.assertLess(values['fade-out']['meanOnFullGlyphPixels'], values['half-out']['meanOnFullGlyphPixels'])
        self.assertLess(values['half-out']['meanOnFullGlyphPixels'], values['full']['meanOnFullGlyphPixels'] - 40)
        self.evidence['encodedFadeMask'] = {'frames': values, 'linesByCue': {str(k): v for k, v in grouped.items()}}

    def make_silent_stage(self, root, index, text, count):
        folder = root / f'narration-{index}'
        folder.mkdir()
        request = {'version': 1, 'provider': 'edge', 'providerVersion': 1, 'text': text,
                   'voice': 'zh-CN-XiaoxiaoNeural', 'ratePercent': 0, 'sampleRate': 48000,
                   'channels': 1, 'sampleFormat': 's16le', 'eventVersion': 1}
        key = hashlib.sha256(json.dumps(request, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
        with wave.open(str(folder / 'voice.wav'), 'wb') as output:
            output.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
            output.writeframes(b'\0\0' * count)
        self.ffmpeg('-i', folder / 'voice.wav', '-c:a', 'libmp3lame', folder / 'raw.mp3')
        events = prepare_events(text, [{'type': 'WordBoundary', 'text': text, 'offset': 1_200_000,
                                       'duration': int((count - 12000) * 10_000_000 / 48000)}], count)
        self.assertEqual(len(events['cues']), 1, 'fixture must remain a cached coarse old cue')
        (folder / 'events.json').write_text(json.dumps(events, ensure_ascii=False), encoding='utf-8')
        manifest = {'version': 1, 'key': key, 'request': request, 'sampleRate': 48000, 'channels': 1,
                    'sampleFormat': 's16le', 'sampleCount': count,
                    'files': {role: narration.file_fact(folder / name) for role, name in
                              [('raw', 'raw.mp3'), ('pcm', 'voice.wav'), ('events', 'events.json')]}}
        (folder / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False), encoding='utf-8')
        source = root / f'source-{index}.mp4'
        self.ffmpeg('-f', 'lavfi', '-i', f'color=c={"0xc04020" if index == 0 else "0x2070b0"}:s=320x180:r=30:d=1',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source)
        return {'id': str(uuid.uuid4()), 'label': f'阶段{index + 1}', 'text': text,
                'source': {'path': str(source), 'inSeconds': .1, 'outSeconds': .9},
                'narration': {'key': key, 'sampleCount': count, 'rawPath': str(folder / 'raw.mp3'),
                              'pcmPath': str(folder / 'voice.wav'), 'eventsPath': str(folder / 'events.json'),
                              'manifestPath': str(folder / 'manifest.json')}}

    def test_two_stage_real_export_publish_short_cues_and_unchanged_cache_tail(self):
        root = self.root / 'two-stage'
        root.mkdir()
        texts = ['这是一段没有任何标点的旧缓存整段字幕需要按当前口播时段拆成短句避免整段文字同时堆满整个屏幕', '第二阶段尾词完整']
        stages = [self.make_silent_stage(root, index, text, count)
                  for index, (text, count) in enumerate(zip(texts, (81617, 86601)))]
        cache_before = {str(path): narration.file_fact(path) for path in root.glob('narration-*/*')}
        plan = make_plan(stages, modes=('fade',), aspect='9:16')
        plan['settings'].update({'subtitleSize': 32, 'subtitleFont': 'Microsoft YaHei', 'subtitleColor': 'white', 'subtitlePosition': 'bottom'})
        preview = copy.deepcopy(plan)
        preview.update(purpose='preview', previewKind='publish', mode='mix')
        preview['width'], preview['height'] = media.PREVIEW_SIZES['9:16']
        preview['window'] = {'startFrame': 0, 'endFrame': plan['totalFrames'], 'startSample': 0, 'endSample': plan['totalSamples']}
        results, ass_texts = [], []
        for kind, current in [('export', plan), ('publish', preview)]:
            output = root / kind
            label_cache = root / f'labels-{kind}'
            with patch.object(narration, 'get_provider', side_effect=AssertionError('presentation must never synthesize')):
                report = media.render_v2(current, output, boundary=kind == 'publish', label_cache_dir_value=label_cache)
            srt = (output / 'subtitle.srt').read_text(encoding='utf-8')
            blocks = srt.strip().split('\n\n')
            displayed = [''.join(block.splitlines()[2:]) for block in blocks]
            self.assertEqual(''.join(displayed), ''.join(texts))
            self.assertGreaterEqual(len(displayed), 6)
            self.assertTrue(all(len(layout.graphemes(part)) <= 9 for part in displayed), displayed)
            self.assertNotIn(texts[0], srt)
            def timestamp_ms(value):
                hours, minutes, remainder = value.split(':')
                seconds, milliseconds = remainder.split(',')
                return ((int(hours) * 60 + int(minutes)) * 60 + int(seconds)) * 1000 + int(milliseconds)
            intervals = [tuple(timestamp_ms(value) for value in block.splitlines()[1].split(' --> ')) for block in blocks]
            self.assertTrue(all(start < end for start, end in intervals))
            self.assertTrue(all(left[1] <= right[0] for left, right in zip(intervals, intervals[1:])))
            first_cached = json.loads(Path(stages[0]['narration']['eventsPath']).read_text(encoding='utf-8'))['cues'][0]
            self.assertEqual(intervals[0][0], round(first_cached['startSample'] / 48))
            self.assertEqual(intervals[4][1], round(first_cached['endSample'] / 48))
            grouped = {}
            ass_text = []
            for line in (output / 'subtitle.ass').read_text(encoding='utf-8').splitlines():
                if line.startswith('Dialogue:'):
                    key = tuple(line.split(',')[1:3])
                    grouped[key] = grouped.get(key, 0) + 1
                    ass_text.append((key, line.rsplit('}', 1)[-1]))
            ass_texts.append(ass_text)
            self.assertEqual(len(grouped), len(blocks))
            self.assertTrue(all(count <= 2 for count in grouped.values()), grouped)
            self.assertEqual(report['video_frame_count'], plan['totalFrames'])
            self.assertEqual(report['total_samples'], plan['totalSamples'])
            self.assertGreaterEqual(report['tail_error_seconds'], -1e-7)
            self.assertLess(report['tail_error_seconds'], 1 / plan['fps'])
            self.assertGreaterEqual(report['audio_decoded_sample_count'], plan['totalSamples'])
            with wave.open(str(output / 'voice.wav'), 'rb') as voice:
                self.assertEqual(voice.getnframes(), plan['totalSamples'])
                self.assertEqual(set(voice.readframes(voice.getnframes())), {0})
            frame = self.frame(output / 'final.mp4', .23, output / 'active.png')
            bottom = frame.crop((0, round(frame.height * .65), frame.width, frame.height))
            ink = bottom.convert('L').point(lambda value: 255 if value > 205 else 0)
            ink_bbox = ink.getbbox()
            self.assertIsNotNone(ink_bbox)
            rows = [y for y in range(ink.height) if ink.crop((0, y, ink.width, y + 1)).getbbox()]
            runs = sum(index == 0 or y > rows[index - 1] + 2 for index, y in enumerate(rows))
            self.assertLessEqual(runs, 2, 'encoded glyph pixels must occupy at most two lines')
            later = self.frame(output / 'final.mp4', .55, output / 'second-cue.png')
            later_bottom = later.crop((0, round(later.height * .65), later.width, later.height)).convert('L')
            self.assertNotEqual(bottom.convert('L').tobytes(), later_bottom.tobytes(), 'actual encoded short cues must change on the timeline')
            tail = self.frame(output / 'final.mp4', (plan['totalFrames'] - 1) / 30, output / 'tail.png')
            self.assertLess(max(tail.crop((0, round(tail.height * .70), tail.width, tail.height)).convert('L').getdata()), 6)
            prepared = media.validate_plan(current, kind == 'publish')
            first_facts = prepared[0][3]
            label_file = label_cache / f"{media.label_key(current['stages'][0]['label'], current['width'], current['height'], (first_facts['displayWidth'], first_facts['displayHeight']))}.png"
            self.assertTrue(label_file.is_file(), label_file)
            self.assertFalse((output / 'label-000.png').exists())
            self.assertFalse((output / 'labels.ffconcat').exists())
            with Image.open(label_file) as label:
                bbox = label.getchannel('A').getbbox()
            self.assertLessEqual(abs((bbox[0] + bbox[2]) / 2 - current['width'] / 2), 1)
            self.assertGreaterEqual(bbox[1], math.floor(current['height'] * .14))
            self.assertLess(bbox[3], (current['height'] - current['width'] * 180 / 320) / 2)
            results.append({'kind': kind, 'frames': report['video_frame_count'], 'samples': report['total_samples'],
                            'tailErrorSeconds': report['tail_error_seconds'], 'srtCues': len(displayed),
                            'cueIntervalsMs': intervals,
                            'tagBounds': bbox, 'activeGlyphBounds': ink_bbox, 'visibleLineRuns': runs})
        self.assertEqual((root / 'export' / 'subtitle.srt').read_bytes(), (root / 'publish' / 'subtitle.srt').read_bytes())
        self.assertEqual(ass_texts[0], ass_texts[1], 'ASS line texts and presentation times must match preview/export')
        self.assertEqual(cache_before, {str(path): narration.file_fact(path) for path in root.glob('narration-*/*')})
        self.assertEqual(results[0]['tailErrorSeconds'], results[1]['tailErrorSeconds'])
        self.evidence['twoStage'] = {'results': results, 'cacheUnchanged': True, 'srtPreviewExportEqual': True}


if __name__ == '__main__':
    unittest.main()
