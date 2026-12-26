import asyncio
import contextlib
import io
import json
import os
import unittest
from unittest.mock import patch

from performance_timing import measure, timing, command_details


class PerformanceTimingTests(unittest.TestCase):
    def test_default_is_silent_and_result_unchanged(self):
        stream = io.StringIO()
        with patch.dict(os.environ, {'CY_TIMING_ENABLED': '0'}), contextlib.redirect_stderr(stream):
            with timing('test.disabled'):
                value = 7
        self.assertEqual(value, 7)
        self.assertEqual(stream.getvalue(), '')

    def test_async_success_and_original_failure(self):
        @measure('test.async', provider='edge', logicalRequestCount=1)
        async def success():
            return 19
        failure = ValueError('private error')
        stream = io.StringIO()
        with patch.dict(os.environ, {'CY_TIMING_ENABLED': '1'}), contextlib.redirect_stderr(stream):
            self.assertEqual(asyncio.run(success()), 19)
            with self.assertRaises(ValueError) as actual:
                with timing('test.failure'):
                    raise failure
        self.assertIs(actual.exception, failure)
        rows = [json.loads(line.removeprefix('@CY_TIMING ')) for line in stream.getvalue().splitlines()]
        self.assertEqual([row['status'] for row in rows], ['ok', 'error'])
        self.assertEqual(rows[0]['details']['logicalRequestCount'], 1)
        self.assertNotIn('private', stream.getvalue())

    def test_command_metadata_never_serializes_paths_or_filters(self):
        operation, details = command_details(['ffmpeg.exe', '-i', 'C:/private/原片.mp4', '-vf', 'private-filter', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-frames:v', '450', 'C:/private/final.mp4'])
        self.assertEqual(operation, 'ffmpeg.encode')
        self.assertEqual(details, {'encoder':'libx264','encodeKind':'final','preset':'fast','pixelFormat':'yuv420p','frameCount':450})
        self.assertEqual(command_details(['ffprobe.exe', '-count_frames', 'C:/private/video.mp4']), ('ffprobe.scan', {'countFrames':True}))


if __name__ == '__main__':
    unittest.main()
