"""Test-only bootstrap: production renderer with a recorded local TTS result."""
import shutil
import sys
import os
import asyncio
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import media_prototype
from tts_provider import SynthesisResult


audio = Path(sys.argv.pop(1))


class FixtureProvider:
    async def synthesize(self, text, voice, rate, output_path, need_timings=True):
        delay = float(os.environ.get('STUDIO_FIXTURE_DELAY', '0'))
        if delay:
            print('fixture-tts-ready', file=sys.stderr, flush=True)
            await asyncio.sleep(delay)
        shutil.copyfile(audio, output_path)
        events = [{'type': 'WordBoundary', 'text': text.strip(), 'offset': 0, 'duration': 10_000_000}] if need_timings else []
        return SynthesisResult(Path(output_path), events)


media_prototype.get_provider = lambda name='edge': FixtureProvider()
media_prototype.main()
