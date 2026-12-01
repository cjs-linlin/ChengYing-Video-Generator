import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from subtitle_timing import build_cues, to_srt


def event(text, start, duration):
    return {'text': text, 'offset': start * 10000, 'duration': duration * 10000}


class SubtitleTimingTests(unittest.TestCase):
    def test_splits_by_pause_and_length_without_overlap(self):
        text = '你好，欢迎来到短视频工作台。字幕应该跟着声音分段出现。'
        words = ['你好','欢迎','来到','短视频','工作台','字幕','应该','跟着','声音','分段','出现']
        cues = build_cues(text, [event(w, i * 500, 550) for i, w in enumerate(words)], max_chars=10)
        self.assertGreater(len(cues), 2)
        self.assertEqual(''.join(c['text'] for c in cues), text)
        self.assertTrue(all(c['end'] <= n['start'] for c, n in zip(cues, cues[1:])))
        self.assertTrue(all(len(c['text']) <= 10 for c in cues))
        self.assertIn(' --> ', to_srt(cues))

    def test_preserves_spaces_and_numeric_tokens(self):
        text = 'AI software 12.5元。'
        cues = build_cues(text, [event('AI', 100, 200), event('software', 400, 300), event('12.5元', 800, 500)], max_chars=20)
        self.assertEqual(cues[0]['text'], text)

    def test_rejects_missing_words(self):
        with self.assertRaises(ValueError):
            build_cues('字幕不能丢字', [event('字幕', 0, 500)])


if __name__ == '__main__':
    unittest.main()
