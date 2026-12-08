import array
import copy
import json
import math
import sys
import unittest
import uuid
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import multistage_media as media
from stage6_audio import mix, copy_window, pcm_facts
from stage6_media_fixture import make_fixture, make_plan, audio_plan


def samples(file):
    with wave.open(str(file), 'rb') as source:
        return array.array('h', source.readframes(source.getnframes()))


class Stage6AudioTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(__file__).resolve().parent / '.cache' / 'stage6' / str(uuid.uuid4())
        cls.stages, cls.music = make_fixture(cls.root / 'fixture', (48001, 34225))
        cls.plan = make_plan(cls.stages, music=cls.music)
        print('stage6 audio evidence:', cls.root)

    def folder(self):
        folder = self.root / str(uuid.uuid4())
        folder.mkdir()
        return folder

    def test_amplified_quiet_voice_and_full_music_keep_samples_and_limit_peaks(self):
        folder = self.folder()
        source = folder / 'quiet.wav'
        original = array.array('h', [1000] * 48001)
        with wave.open(str(source), 'wb') as output:
            output.setparams((1, 2, 48000, 0, 'NONE', ''))
            output.writeframes(original.tobytes())
        prepared = [({'narration': {'sampleCount': len(original)}}, {'pcm': source})]
        for name, settings, expected in [('voice', {'voiceVolume': 2, 'music': False}, 2000),
                                          ('music', {'voiceVolume': 0, 'music': True, 'volume': 1, 'musicFadeOut': 0}, 1000)]:
            target = folder / name
            target.mkdir()
            report = mix(prepared, settings, {'musicPath': str(source)}, target, len(original), media.regular_path)
            self.assertEqual(samples(target / 'voice.wav'), original)
            if name == 'voice':
                self.assertEqual(samples(target / 'mix.wav'), array.array('h', [expected] * len(original)))
            else:
                # atempo resamples music even at 1x. Compare the same processed
                # source at old/new gain, rather than assuming unchanged PCM.
                baseline = folder / 'music-half'
                baseline.mkdir()
                mix(prepared, {**settings, 'volume': .5}, {'musicPath': str(source)}, baseline, len(original), media.regular_path)
                doubled, half = samples(target / 'mix.wav'), samples(baseline / 'mix.wav')
                self.assertTrue(all(abs(a - b * 2) <= 1 for a, b in zip(doubled, half)))
                self.assertGreater(min(doubled), 990)
            self.assertEqual(report['mix_sample_count'], len(original))
        loud = folder / 'loud.wav'
        with wave.open(str(loud), 'wb') as output:
            output.setparams((1, 2, 48000, 0, 'NONE', ''))
            output.writeframes(array.array('h', [30000] * 48001).tobytes())
        target = folder / 'limited'
        target.mkdir()
        report = mix([({'narration': {'sampleCount': 48001}}, {'pcm': loud})],
                     {'voiceVolume': 2, 'music': True, 'volume': 1, 'musicFadeOut': 0},
                     {'musicPath': str(loud)}, target, 48001, media.regular_path)
        self.assertLessEqual(report['peak'], .95 + 1 / 32768)
        self.assertEqual(report['mix_sample_count'], 48001)

    def test_limiter_no_delay_preserves_first_boundary_last_and_half_gain(self):
        folder = self.folder()
        count = 48001
        original = array.array('h', [0]) * count
        marks = (0, 1, 100, 23999, 24000, count - 2, count - 1)
        for index in marks:
            original[index] = 16000
        source = folder / 'input.wav'
        with wave.open(str(source), 'wb') as output:
            output.setparams((1, 2, 48000, 0, 'NONE', ''))
            output.writeframes(original.tobytes())
        prepared = [({'narration': {'sampleCount': count}}, {'pcm': source})]
        results = []
        for gain in (0, .5, 1):
            target = folder / str(gain)
            target.mkdir()
            report = mix(prepared, {'voiceVolume': gain, 'music': False}, {}, target, count, media.regular_path)
            result = samples(target / 'mix.wav')
            self.assertEqual(len(result), count)
            self.assertEqual(samples(target / 'voice.wav'), original)
            self.assertEqual([(index, value) for index, value in enumerate(result) if value], [(index, int(16000 * gain)) for index in marks] if gain else [])
            results.append(report)
        (folder / 'pulse-report.json').write_text(json.dumps(results, indent=2), encoding='utf-8')

    def test_limiter_bounds_summed_music_and_does_not_auto_raise_half_gain(self):
        prepared = media.validate_audio_plan(audio_plan(self.plan))
        for speed in (.5, 1.5, 2, 4):
            for fade in (0, 1.5, 5):
                folder = self.folder()
                settings = {**self.plan['settings'], 'voiceVolume': 1, 'volume': .5, 'musicSpeed': speed, 'musicFadeOut': fade}
                report = mix(prepared, settings, self.plan['assets'], folder, self.plan['totalSamples'], media.regular_path)
                self.assertEqual(report['mix_sample_count'], self.plan['totalSamples'])
                self.assertLessEqual(report['peak'], .95 + 1 / 32768)
                self.assertEqual(report['bgm_speed'], speed)
                self.assertEqual(report['bgm_fade_out_seconds'], min(fade, self.plan['totalSamples'] / 48000))

    def test_limiter_actually_limits_a_sum_above_full_scale(self):
        folder = self.folder()
        source = folder / 'loud.wav'
        with wave.open(str(source), 'wb') as output:
            output.setparams((1, 2, 48000, 0, 'NONE', ''))
            output.writeframes(array.array('h', [30000] * 4801).tobytes())
        prepared = [({'narration': {'sampleCount': 4801}}, {'pcm': source})]
        report = mix(prepared, {'voiceVolume': 1, 'music': True, 'volume': .5, 'musicFadeOut': 0},
                     {'musicPath': str(source)}, folder, 4801, media.regular_path)
        self.assertLessEqual(report['peak'], .95 + 1 / 32768)
        self.assertGreater(report['peak'], .94)
        self.assertGreater(samples(folder / 'mix.wav')[-1], 30000)

    def test_audio_plan_has_no_video_or_frame_dependency_and_window_is_full_mix_slice(self):
        plan = audio_plan(self.plan, start=34225, end=48020)
        report = media.render_audio(plan, self.root / 'window')
        full = media.render_audio(audio_plan(self.plan), self.root / 'full')
        self.assertEqual(report['mix_sha256'], full['mix_sha256'])
        self.assertEqual(samples(self.root / 'window' / 'audio.wav'), samples(self.root / 'full' / 'mix.wav')[34225:48020])
        self.assertEqual(report['sample_count'], 13795)
        self.assertEqual(report['global_start_sample'], 34225)

    def test_all_modes_zero_gain_and_unready_track_music_does_not_need_voice(self):
        for mode in ('voice', 'music', 'mix'):
            plan = audio_plan(self.plan, mode)
            if mode == 'voice':
                plan['assets']['musicPath'] = None
            report = media.render_audio(plan, self.root / mode)
            self.assertEqual(report['sample_count'], self.plan['totalSamples'])
            if mode == 'voice':
                self.assertEqual(report['bgm_volume'], 0)
        plan = {'version': 2, 'purpose': 'preview', 'sampleRate': 48000, 'mode': 'music',
                'durationBasis': 'track-preview', 'totalSamples': math.floor(.21 / 1.5 * 48000), 'window': {'startSample': 0, 'endSample': math.floor(.21 / 1.5 * 48000)},
                'settings': self.plan['settings'], 'assets': self.plan['assets'], 'stages': []}
        report = media.render_audio(plan, self.root / 'track')
        self.assertEqual(report['duration_basis'], 'track-preview')
        self.assertFalse((self.root / 'track' / 'voice.wav').exists())
        plan = audio_plan(self.plan)
        plan['settings'].update({'music': False, 'voiceVolume': 0})
        report = media.render_audio(plan, self.root / 'silent')
        self.assertEqual(report['peak'], 0)
        self.assertEqual(report['sample_count'], self.plan['totalSamples'])

    def test_bad_plan_audio_modes_and_settings_are_rejected_before_output(self):
        base = audio_plan(self.plan)
        for change in ({'version': 3}, {'sampleRate': 44100}, {'mode': 'bad'}, {'stages': []}, {'window': {'startSample': 0, 'endSample': 1.5}}):
            plan = {**base, **change}
            with self.assertRaises(ValueError):
                media.validate_audio_plan(plan)
        for key, value in (('voiceVolume', 2.01), ('voiceVolume', True), ('volume', 1.01), ('musicSpeed', .4), ('musicFadeOut', 5.1)):
            plan = copy.deepcopy(base)
            plan['settings'][key] = value
            with self.assertRaises(ValueError):
                media.validate_audio_plan(plan)


if __name__ == '__main__':
    unittest.main()
