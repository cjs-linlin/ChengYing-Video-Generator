"""Small Edge TTS adapter for listing and previewing voices."""
import argparse
import asyncio
import json
import re
import sys
from pathlib import Path
import edge_tts


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['list', 'preview'])
    parser.add_argument('--voice', default='')
    parser.add_argument('--rate', type=float, default=1.0)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.action == 'list':
        data = await asyncio.wait_for(edge_tts.list_voices(), timeout=20)
        print(json.dumps([{'id': v['ShortName'], 'gender': v['Gender'], 'locale': v['Locale']} for v in data if v['Locale'].startswith('zh-')], ensure_ascii=False))
    else:
        if not re.fullmatch(r'zh-(?:CN|HK|TW)-[A-Za-z0-9-]+Neural', args.voice) or not 0.75 <= args.rate <= 1.5 or not args.output:
            raise ValueError('无效的音色或语速')
        text = '你好，这是配音试听。选择喜欢的声音，让你的短视频更有表现力。'
        audio = edge_tts.Communicate(text, args.voice, rate=f'{round((args.rate - 1) * 100):+d}%')
        await asyncio.wait_for(audio.save(str(args.output)), timeout=45)


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except Exception as exc:
        print(f'配音服务不可用：{exc}', file=sys.stderr)
        sys.exit(1)
