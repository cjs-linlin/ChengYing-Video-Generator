import array
import contextlib
import copy
import hashlib
import json
import os
import struct
import sys
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import multistage_media as media
import stage6_transitions as transitions
import video_encoder
from stage6_audio import pcm_facts
from stage6_media_fixture import boundary_plan, make_fixture, make_plan


class RecordingRun:
    def __init__(self, failures=None):
        self.failures = dict(failures or {})
        self.calls = []

    def __call__(self, command, cwd=None):
        self.calls.append((list(command), cwd))
        encoder = command[command.index('-c:v') + 1]
        if encoder in self.failures:
            raise RuntimeError(self.failures[encoder])
        target = Path(command[-1])
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(b'fake-video')


class VideoEncoderUnitTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(__file__).resolve().parent / '.cache' / 'a3' / uuid.uuid4().hex
        self.root.mkdir(parents=True)

    def test_default_chain_and_yuv420p_contract(self):
        self.assertEqual(video_encoder.DEFAULT_CHAIN, ('h264_nvenc', 'h264_qsv', 'h264_amf', 'libx264'))
        for name in video_encoder.DEFAULT_CHAIN:
            args = list(video_encoder.encoder_arguments(name))
            self.assertEqual(args[args.index('-c:v') + 1], name)
            self.assertEqual(args[args.index('-pix_fmt') + 1], 'yuv420p')
        cpu = list(video_encoder.encoder_arguments('libx264'))
        self.assertEqual(cpu[cpu.index('-preset') + 1], 'veryfast')
        self.assertEqual(cpu[cpu.index('-crf') + 1], '18')
        with self.assertRaises(ValueError):
            video_encoder.encoder_arguments('h264_bogus')

    def test_nvenc_init_failure_falls_back_to_qsv_and_caches_selection(self):
        session = video_encoder.VideoEncoderSession()
        run = RecordingRun({'h264_nvenc': 'Error while opening encoder for output stream: Cannot load nvcuda.dll'})
        selected = session.encode(run, ['-i', 'source.mp4', '-vf', 'trim=end_frame=1'], self.root / 'core-000.mp4', 1)
        self.assertEqual(selected, 'h264_qsv')
        self.assertEqual(session.selected, 'h264_qsv')
        self.assertEqual(session.attempts, [{'encoder': 'h264_nvenc', 'ok': False}, {'encoder': 'h264_qsv', 'ok': True}])
        self.assertEqual(len(run.calls), 2)
        for command, cwd in run.calls:
            self.assertIsNone(cwd)
            self.assertIn('-an', command)
            self.assertEqual(command[command.index('-pix_fmt') + 1], 'yuv420p')
            self.assertEqual(command[command.index('-frames:v') + 1], '1')
        self.assertEqual(run.calls[0][0][run.calls[0][0].index('-c:v') + 1], 'h264_nvenc')
        self.assertEqual(run.calls[1][0][run.calls[1][0].index('-c:v') + 1], 'h264_qsv')
        second = session.encode(run, ['-i', 'source.mp4'], self.root / 'core-001.mp4', 1)
        self.assertEqual(second, 'h264_qsv')
        self.assertEqual(len(run.calls), 3)
        self.assertEqual(run.calls[2][0][run.calls[2][0].index('-c:v') + 1], 'h264_qsv')
        self.assertEqual(session.attempts[-1], {'encoder': 'h264_qsv', 'ok': True})

    def test_multi_level_device_failures_reach_cpu_and_unrelated_errors_do_not_fallback(self):
        session = video_encoder.VideoEncoderSession()
        run = RecordingRun({
            'h264_nvenc': 'Cannot load nvcuda.dll',
            'h264_qsv': 'Error creating a MFX session: -9',
            'h264_amf': 'DLL amfrt64.dll failed to open',
        })
        selected = session.encode(run, ['-i', 'source.mp4'], self.root / 'core-000.mp4', 1)
        self.assertEqual(selected, 'libx264')
        self.assertEqual([row['encoder'] for row in session.attempts], ['h264_nvenc', 'h264_qsv', 'h264_amf', 'libx264'])
        self.assertEqual([row['ok'] for row in session.attempts], [False, False, False, True])
        self.assertEqual(len(run.calls), 4)

        broken = video_encoder.VideoEncoderSession()
        bad_run = RecordingRun({'h264_nvenc': 'Filtergraph: Invalid argument'})
        with self.assertRaisesRegex(RuntimeError, 'Filtergraph'):
            broken.encode(bad_run, ['-i', 'source.mp4'], self.root / 'bad.mp4', 1)
        self.assertEqual(broken.attempts, [{'encoder': 'h264_nvenc', 'ok': False}])
        self.assertEqual(len(bad_run.calls), 1)
        self.assertFalse((self.root / 'bad.mp4').exists())

    def test_chain_environment_override_is_allowlisted_and_deduplicated(self):
        with patch.dict(os.environ, {video_encoder.CHAIN_ENV: ' libx264, h264_qsv, libx264 '}, clear=False):
            self.assertEqual(video_encoder.VideoEncoderSession().chain, ('libx264', 'h264_qsv'))
        with patch.dict(os.environ, {video_encoder.CHAIN_ENV: '   '}, clear=False):
            self.assertEqual(video_encoder.VideoEncoderSession().chain, video_encoder.DEFAULT_CHAIN)
        with self.assertRaises(ValueError):
            video_encoder.parse_chain('h264_nvenc,not-an-encoder')


class AudioSinglePassTests(unittest.TestCase):
    def test_pcm_facts_one_pass_matches_peak_and_full_file_sha256(self):
        root = Path(__file__).resolve().parent / '.cache' / 'a3' / uuid.uuid4().hex
        root.mkdir(parents=True)
        samples = array.array('h', [0, 100, -200, 32767, -32768])
        samples.extend([1234] * 600000)
        payload = samples.tobytes()
        fmt = struct.pack('<HHIIHH', 1, 1, 48000, 96000, 2, 16)
        extra = b'junkdata'
        chunks = (b'fmt ' + struct.pack('<I', len(fmt)) + fmt + b'JUNK' + struct.pack('<I', len(extra)) + extra
                  + b'data' + struct.pack('<I', len(payload)) + payload)
        data = b'RIFF' + struct.pack('<I', 4 + len(chunks)) + b'WAVE' + chunks
        file = root / 'mix.wav'
        file.write_bytes(data)
        count, peak, digest = pcm_facts(file)
        self.assertEqual(count, len(samples))
        self.assertEqual(peak, 32768 / 32768)
        self.assertEqual(digest, hashlib.sha256(data).hexdigest())
        bad = root / 'bad.wav'
        bad.write_bytes(data[:12] + b'fmt ' + struct.pack('<I', 16) + struct.pack('<HHIIHH', 1, 2, 48000, 192000, 4, 16) + b'data' + struct.pack('<I', 4) + b'\0\0\0\0')
        with self.assertRaisesRegex(ValueError, '混音PCM格式无效'):
            pcm_facts(bad)
        wrong_rate = root / 'wrong-rate.wav'
        wrong_rate.write_bytes(data[:12] + b'fmt ' + struct.pack('<I', 16) + struct.pack('<HHIIHH', 1, 1, 44100, 88200, 2, 16) + b'data' + struct.pack('<I', 4) + b'\0\0\0\0')
        with self.assertRaisesRegex(ValueError, '混音PCM格式无效'):
            pcm_facts(wrong_rate)


class Stage6A3IntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = Path(__file__).resolve().parent / '.cache' / 'a3' / uuid.uuid4().hex
        cls.stages, cls.music = make_fixture(cls.root / 'fixture', (48001, 47999))

    def preview_plan(self):
        plan = make_plan(self.stages[:1])
        plan.update(purpose='preview', previewKind='publish', mode='mix')
        plan['width'], plan['height'] = media.PREVIEW_SIZES[plan['settings']['videoAspect']]
        plan['window'] = dict(startFrame=0, endFrame=plan['totalFrames'], startSample=0, endSample=plan['totalSamples'])
        return plan

    def test_validate_plan_reuses_video_facts_for_repeated_source_path(self):
        stages = copy.deepcopy(self.stages)
        source = dict(stages[0]['source'])
        for stage in stages:
            stage['source'] = dict(source)
        plan = make_plan(stages)
        calls = []
        original = media.video_facts

        def tracked(file):
            calls.append(str(file))
            return original(file)

        with patch.object(media, 'video_facts', side_effect=tracked):
            prepared = media.validate_plan(plan)
        self.assertEqual(len(prepared), 2)
        self.assertEqual(len(calls), 1)

    def _render_recorded(self, plan, name, expected_fallback=False):
        probe_calls, encode_calls = [], []
        original_probe, original_encode = media.probe, media.encode_with_progress

        def tracked_probe(file, count_frames=False):
            info = original_probe(file, count_frames=count_frames)
            probe_calls.append({'file': Path(file).name, 'count_frames': bool(count_frames)})
            return info

        def tracked_encode(command, cwd=None):
            encode_calls.append({
                'encoder': command[command.index('-c:v') + 1],
                'target': Path(command[-1]).name,
                'frames': int(command[command.index('-frames:v') + 1]),
                'pix_fmt': command[command.index('-pix_fmt') + 1],
            })
            return original_encode(command, cwd=cwd)

        with contextlib.ExitStack() as stack:
            stack.enter_context(patch.dict(os.environ, {video_encoder.CHAIN_ENV: 'libx264'}))
            stack.enter_context(patch.object(media, 'probe', side_effect=tracked_probe))
            stack.enter_context(patch.object(media, 'encode_with_progress', side_effect=tracked_encode))
            if expected_fallback:
                stack.enter_context(patch.object(transitions, 'DIRECT_CORE_LIMIT', 0))
            report = media.render_v2(plan, self.root / name, True, self.root / 'label-cache')
        return plan, report, probe_calls, encode_calls

    def test_render_v2_direct_path_uses_two_encodes_three_probes_and_cleans_intermediates(self):
        plan, report, probes, encodes = self._render_recorded(self.preview_plan(), 'direct', expected_fallback=False)
        self.assertEqual(report['composition_mode'], 'direct')
        self.assertEqual(report['video_encoder'], 'libx264')
        self.assertEqual(report['video_pixel_format'], 'yuv420p')
        self.assertEqual(report['video_encoder_attempts'], [{'encoder': 'libx264', 'ok': True}, {'encoder': 'libx264', 'ok': True}])
        self.assertEqual([row['target'] for row in encodes], ['core-000.mp4', 'final.mp4'])
        self.assertTrue(all(row['pix_fmt'] == 'yuv420p' and row['encoder'] == 'libx264' for row in encodes))
        self.assertEqual(len(probes), 3)
        self.assertEqual([row['count_frames'] for row in probes], [False, False, True])
        self.assertEqual(probes[-1]['file'], 'final.mp4')
        self.assertEqual(sum(row['plannedFrames'] for row in report['chunks']), report['window_frame_count'])
        self.assertEqual(report['video_frame_count'], plan['totalFrames'])
        leftovers = {file.name for file in (self.root / 'direct').iterdir()}
        self.assertFalse(any(name.startswith(('core-', 'chunk-', 'label-')) or name in ('segments.txt', 'labels.ffconcat') for name in leftovers))

    def test_render_v2_chunked_fallback_remains_available_for_many_stages(self):
        plan, report, probes, encodes = self._render_recorded(self.preview_plan(), 'fallback', expected_fallback=True)
        self.assertEqual(report['composition_mode'], 'chunked')
        self.assertEqual([row['target'] for row in encodes], ['core-000.mp4', 'chunk-000.mp4', 'final.mp4'])
        self.assertEqual(len(probes), 4)
        self.assertEqual([row['count_frames'] for row in probes], [False, False, False, True])
        self.assertEqual(sum(row['plannedFrames'] for row in report['chunks']), report['window_frame_count'])
        self.assertEqual(report['video_frame_count'], plan['totalFrames'])
        leftovers = {file.name for file in (self.root / 'fallback').iterdir()}
        self.assertFalse(any(name.startswith(('core-', 'chunk-', 'label-')) or name in ('segments.txt', 'labels.ffconcat') for name in leftovers))

    def test_render_v2_chunked_fallback_keeps_transition_xfade(self):
        preview = boundary_plan(make_plan(self.stages), 0)
        report, probes, encodes = self._render_recorded(preview, 'fallback-transition', expected_fallback=True)[1:]
        self.assertEqual(report['composition_mode'], 'chunked')
        self.assertEqual(report['video_encoder'], 'libx264')
        self.assertTrue(any(row['target'] == 'chunk-001.mp4' for row in encodes))
        self.assertTrue(any(row['kind'] == 'transition' for row in report['chunks']))
        self.assertEqual(sum(row['plannedFrames'] for row in report['chunks']), report['window_frame_count'])
        self.assertEqual(report['video_frame_count'], report['window_frame_count'])
        self.assertEqual(len(probes), 8)
        self.assertEqual(sum(1 for row in probes if row['count_frames']), 1)
        leftovers = {file.name for file in (self.root / 'fallback-transition').iterdir()}
        self.assertFalse(any(name.startswith(('core-', 'chunk-', 'label-')) or name in ('segments.txt', 'labels.ffconcat') for name in leftovers))


if __name__ == '__main__':
    unittest.main()
