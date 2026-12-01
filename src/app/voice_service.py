"""TTS provider entry point for listing voices and the shared fixed preview."""
import argparse
import asyncio
import json
import math
import re
import sys
from pathlib import Path
from tts_provider import get_provider


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['list', 'preview'])
    parser.add_argument('--provider', default='edge')
    parser.add_argument('--voice', default='')
    parser.add_argument('--rate', type=float, default=1.0)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    provider = get_provider(args.provider)
    if args.action == 'list':
        provider.require_capability('voice_list')
        data = await asyncio.wait_for(provider.list_voices(), timeout=20)
        print(json.dumps(data, ensure_ascii=False))
    else:
        if (not args.voice.strip() or not math.isfinite(args.rate) or not 0.75 <= args.rate <= 1.5 or not args.output
                or provider.id == 'edge' and not re.fullmatch(r'zh-(?:CN|HK|TW)-[A-Za-z0-9-]+Neural', args.voice)):
            raise ValueError('无效的音色或语速')
        await asyncio.wait_for(provider.preview(args.voice, args.rate, args.output), timeout=45)


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except Exception as exc:
        print(f'配音服务不可用：{exc}', file=sys.stderr)
        sys.exit(1)
