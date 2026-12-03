"""Explicit offline provider for isolated Electron interaction tests only."""
import argparse
import asyncio
import json
import shutil
import sys
import unicodedata
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import narration_prepare


async def run():
    parser = argparse.ArgumentParser()
    parser.add_argument('--fixture', required=True, type=Path)
    parser.add_argument('--root', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    root, fixture, output = args.root.resolve(strict=True), args.fixture.resolve(strict=True), args.output.resolve()
    if not fixture.is_relative_to(root) or not output.is_relative_to(root):
        raise ValueError('Offline stage fixture must stay within its isolated root')
    payload = json.load(sys.stdin)
    control_file = root / 'stage-narration-control.json'
    control = json.loads(control_file.read_text(encoding='utf-8')) if control_file.exists() else {}

    class FixtureProvider:
        async def synthesize(self, text, voice, rate, target, need_timings=True):
            await asyncio.sleep(min(10, max(0, control.get('delaySeconds', 0))))
            if control.get('failText') and control['failText'] in text:
                raise ValueError('隔离测试：本段配音失败，请重试')
            shutil.copyfile(fixture, target)
            chars = [char for char in text if not char.isspace() and not unicodedata.category(char).startswith('P')]
            events = [{'type': 'WordBoundary', 'text': char, 'offset': round(i * 9_000_000 / len(chars)),
                       'duration': max(1, round(8_000_000 / len(chars)))} for i, char in enumerate(chars)]
            return SimpleNamespace(audio_path=target, events=events)

    narration_prepare.get_provider = lambda provider, **options: FixtureProvider()
    print(json.dumps(await narration_prepare.prepare(payload, output), ensure_ascii=False))


if __name__ == '__main__':
    try:
        asyncio.run(run())
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
