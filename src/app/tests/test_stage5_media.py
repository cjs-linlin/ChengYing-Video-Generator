import asyncio
import copy
import json
import math
import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import multistage_media as media
import narration_prepare as narration
from runtime_tools import tool_path
from test_stage5_narration import request, event


class Stage5MediaTests(unittest.TestCase):
    def setUp(self):
        cache = Path(__file__).resolve().parent / '.cache' / 'stage5-media'
        cache.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=cache)
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()

    def ffmpeg(self, *args):
        return subprocess.run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', *map(str, args)], check=True, capture_output=True)

    def make_plan(self):
        stages, start_sample, start_frame = [], 0, 0
        for index, duration in enumerate((.713, .899, 1.037)):
            text = f'第{index + 1}段。尾词完整！'
            raw = self.root / f'raw-{index}.mp3'
            self.ffmpeg('-f', 'lavfi', '-i', f'sine=frequency={440 + index * 220}:sample_rate=44100:duration={duration}', '-c:a', 'libmp3lame', raw)
            source = self.root / f'source-{index}.mp4'
            self.ffmpeg('-f', 'lavfi', '-i', f'color=c={"red" if index == 0 else "green" if index == 1 else "blue"}:s=160x120:r={12 + index * 7}:d=1.5',
                        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source)

            class Provider:
                async def synthesize(_self, text, voice, rate, output, need_timings):
                    from tts_provider import SynthesisResult
                    Path(output).write_bytes(raw.read_bytes())
                    return SynthesisResult(Path(output), [event(f'第{index + 1}段', 20, 250), event('尾词完整', 350, duration * 1000 - 30)])

            folder = self.root / f'prepared-{index}'
            with patch.object(narration, 'get_provider', return_value=Provider()):
                manifest = asyncio.run(narration.prepare(request(text), folder))
            end_sample = start_sample + manifest['sampleCount']
            end_frame = math.ceil(end_sample * 30 / 48000) if index == 2 else math.floor(end_sample * 30 / 48000 + .5)
            stages.append({'id': str(uuid.uuid4()), 'label': f'阶段{index + 1}', 'text': text,
                'source': {'path': str(source), 'inSeconds': .1, 'outSeconds': 1.3},
                'narration': {'key': manifest['key'], 'rawPath': str(folder / 'raw.mp3'), 'pcmPath': str(folder / 'voice.wav'),
                    'eventsPath': str(folder / 'events.json'), 'manifestPath': str(folder / 'manifest.json'), 'sampleCount': manifest['sampleCount']},
                'startSample': start_sample, 'endSample': end_sample, 'startFrame': start_frame, 'endFrame': end_frame,
                'speed': 1.2 * 48000 / manifest['sampleCount']})
            start_sample, start_frame = end_sample, end_frame
        return {'version': 1, 'sampleRate': 48000, 'fps': 30, 'totalSamples': start_sample, 'totalFrames': start_frame,
            'showTags': True, 'tagPosition': 'center', 'settings': {'videoAspect': '1:1', 'subtitle': True,
                'subtitleFont': 'Microsoft YaHei', 'subtitleSize': 14, 'subtitlePosition': 'bottom', 'subtitleColor': 'white',
                'subtitleMask': True, 'subtitleMaskStyle': {'mode': 'color', 'color': '#000000', 'opacity': 25}, 'music': False},
            'assets': {'musicPath': None, 'subtitleMaskPath': None}, 'stages': stages}

    def test_three_stage_real_frames_pcm_tail_and_no_provider_in_render(self):
        plan = self.make_plan()
        output = self.root / 'result'
        label_cache = self.root / 'labels'
        with patch.object(narration, 'get_provider', side_effect=AssertionError('render must not use TTS')):
            report = media.render(plan, output, label_cache)
        self.assertEqual(report['video_frame_count'], plan['totalFrames'])
        self.assertEqual(narration.read_pcm(output / 'voice.wav'), plan['totalSamples'])
        self.assertGreaterEqual(report['tail_error_seconds'], -1e-7)
        self.assertLess(report['tail_error_seconds'], 1 / 30)
        self.assertGreaterEqual(report['audio_decoded_sample_count'], plan['totalSamples'])
        self.assertEqual(report['stages'][1]['start_sample'], plan['stages'][0]['endSample'])
        self.assertEqual((output / 'subtitle.srt').read_text(encoding='utf-8').count('尾词完整'), 3)
        prepared = media.validate_plan_legacy(plan)
        width, height = media.VIDEO_RESOLUTIONS['1:1']
        for stage, _paths, _events, facts in prepared:
            key = media.label_key(stage['label'], width, height, (facts['displayWidth'], facts['displayHeight']))
            self.assertTrue((label_cache / f'{key}.png').is_file(), key)
        self.assertFalse((output / 'label-002.png').exists())
        self.assertFalse((output / 'labels.ffconcat').exists())
        self.assertEqual(json.loads((output / 'render-plan.json').read_text(encoding='utf-8')), plan)

    def test_video_probe_ignores_longer_audio_and_rejects_audio_only(self):
        file = self.root / 'long-audio.mp4'
        self.ffmpeg('-f', 'lavfi', '-i', 'color=c=red:s=160x120:r=10:d=0.7', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
                    '-c:v', 'libx264', '-c:a', 'aac', file)
        self.assertAlmostEqual(media.video_facts(file)['duration'], .7, places=3)
        audio = self.root / 'audio.wav'
        self.ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', audio)
        with self.assertRaisesRegex(ValueError, '视频流'):
            media.video_facts(audio)

    def test_manifest_tamper_and_frame_boundary_mismatch_fail_before_output(self):
        plan = self.make_plan()
        changed = copy.deepcopy(plan)
        changed['stages'][1]['startFrame'] += 1
        with self.assertRaisesRegex(ValueError, '边界'):
            media.render(changed, self.root / 'bad-boundary')
        self.assertFalse((self.root / 'bad-boundary').exists())
        Path(plan['stages'][1]['narration']['eventsPath']).write_text('{}', encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '摘要'):
            media.render(plan, self.root / 'bad-hash')
        self.assertFalse((self.root / 'bad-hash').exists())

    def test_basic_bgm_keeps_explicit_legacy_speed_without_subtitles_or_tags(self):
        plan = self.make_plan()
        plan['showTags'] = False
        plan['settings'].update({'subtitle': False, 'music': True, 'musicSpeed': 1.5, 'volume': .1})
        plan['assets']['musicPath'] = plan['stages'][0]['narration']['rawPath']
        report = media.render(plan, self.root / 'with-music')
        self.assertEqual(report['bgm_speed'], 1.5)
        self.assertEqual(report['subtitle_events'], 0)
        self.assertFalse((self.root / 'with-music' / 'subtitle.srt').exists())

    def test_legacy_cover_fields_do_not_block_plan_validation_or_add_platform_outputs(self):
        plan = self.make_plan()
        plan['settings'].update({
            'coverTitle': '旧任务封面',
            'coverStyle': 'bottom-gradient',
            'platforms': ['xiaohongshu', 'douyin'],
            'coverSource': {'version': 2, 'kind': 'original', 'stage_id': plan['stages'][1]['id'],
                            'source_id': 'legacy-source', 'original_seconds': 1.2, 'final_seconds': 0,
                            'image_ref': None, 'snapshot': {}},
        })
        prepared = media.validate_plan_legacy(plan)
        self.assertEqual(len(prepared), 3)
        self.assertEqual(media.subtitle_filter(plan['settings']), 'ass=subtitle.ass')
        source = (Path(__file__).resolve().parents[1] / 'multistage_media.py').read_text(encoding='utf-8')
        self.assertNotIn('platform_assets', source)
        self.assertNotIn('平台素材', source)
        self.assertNotIn('coverStyle', source)


if __name__ == '__main__':
    unittest.main()
