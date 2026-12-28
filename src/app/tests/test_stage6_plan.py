import copy
import json
import sys
import unittest
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import multistage_media as media
from stage6_media_fixture import make_fixture, make_plan, boundary_plan
from stage6_transitions import chunks_for
from stage6_media_evidence import inspect_label_boundaries


class Stage6PlanTests(unittest.TestCase):
    def test_single_stage_publish_preview_is_full_narration_window(self):
        plan = make_plan(self.stages[:1])
        plan.update(purpose='preview', previewKind='publish', mode='mix')
        plan['width'], plan['height'] = media.PREVIEW_SIZES[plan['settings']['videoAspect']]
        plan['window'] = dict(startFrame=0, endFrame=plan['totalFrames'], startSample=0, endSample=plan['totalSamples'])
        self.assertEqual(len(media.validate_plan(plan, True)), 1)
        changed = copy.deepcopy(plan)
        changed['window']['endSample'] -= 1
        with self.assertRaisesRegex(ValueError, '窗口'):
            media.validate_plan(changed, True)
        changed = copy.deepcopy(plan)
        changed['leftStageId'] = plan['stages'][0]['id']
        with self.assertRaisesRegex(ValueError, '预览'):
            media.validate_plan(changed, True)
        report = media.render_v2(plan, self.root / 'single-publish-full', True)
        self.assertEqual(report['global_start_frame'], 0)
        self.assertEqual(report['sample_count'], plan['totalSamples'])
        self.assertIsNone(report['local_boundary_frame'])
        self.assertEqual(report['video_frame_count'], plan['totalFrames'])

    @classmethod
    def setUpClass(cls):
        cls.root = Path(__file__).resolve().parent / '.cache' / 'stage6' / str(uuid.uuid4())
        cls.stages, _ = make_fixture(cls.root, (1601, 3201, 4801, 6401, 6401))

    def test_short_stage_budget_and_chunks_cover_every_frame_at_both_rates(self):
        for fps in (30, 60):
            plan = make_plan(self.stages, fps=fps)
            media.validate_plan(plan)
            chunks = chunks_for(plan)
            self.assertEqual([frame for chunk in chunks for frame in range(chunk['startFrame'], chunk['endFrame'])], list(range(plan['totalFrames'])))
            self.assertEqual(plan['transitions'][0]['effectiveMode'], 'none')
            self.assertEqual(plan['transitions'][0]['reason'], 'TOO_SHORT')
            preview = boundary_plan(plan, 2)
            label_cache = self.root / f'labels-short-{fps}'
            report = media.render_v2(preview, self.root / f'short-boundary-{fps}', True, label_cache)
            self.assertEqual(sum(row['plannedFrames'] for row in report['chunks']), report['window_frame_count'])
            self.assertEqual(report['video_frame_count'], report['window_frame_count'])
            self.assertTrue(inspect_label_boundaries(preview, self.root / f'short-boundary-{fps}', label_cache))

    def test_preview_pixels_are_rejected_by_production_entry_and_reverse(self):
        plan = make_plan(self.stages)
        preview = boundary_plan(plan)
        with self.assertRaisesRegex(ValueError, '用途'):
            media.validate_plan(preview)
        changed = copy.deepcopy(plan)
        changed['width'], changed['height'] = preview['width'], preview['height']
        with self.assertRaisesRegex(ValueError, '像素'):
            media.validate_plan(changed)
        changed = copy.deepcopy(preview)
        changed['width'], changed['height'] = plan['width'], plan['height']
        with self.assertRaisesRegex(ValueError, '像素'):
            media.validate_plan(changed, True)

    def test_unknown_versions_and_invented_transition_windows_are_rejected(self):
        plan = make_plan(self.stages)
        for version in (True, 0, 3):
            with self.assertRaises(ValueError):
                media.validate_plan({**plan, 'version': version})
        changed = copy.deepcopy(plan)
        changed['transitions'][1]['preFrames'] += 1
        with self.assertRaisesRegex(ValueError, '窗口'):
            media.validate_plan(changed)
        changed = boundary_plan(plan)
        changed['window']['startSample'] += 1
        with self.assertRaisesRegex(ValueError, '窗口'):
            media.validate_plan(changed, True)
        changed = copy.deepcopy(plan)
        changed.update({'version': 1, 'fps': 60})
        with self.assertRaisesRegex(ValueError, '版本|帧率'):
            media.validate_plan(changed)


if __name__ == '__main__':
    unittest.main()
