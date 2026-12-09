"""TTS provider entry point for listing voices and the shared fixed preview."""
import argparse
import asyncio
import json
import math
import re
import sys
from pathlib import Path
from tts_provider import get_provider
from audio_tempo import music_preview


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['list', 'preview', 'music-preview'])
    parser.add_argument('--provider', default='edge')
    parser.add_argument('--voice', default='')
    parser.add_argument('--rate', type=float, default=1.0)
    parser.add_argument('--pitch', type=int, default=0)
    parser.add_argument('--stdin', action='store_true', dest='read_stdin')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.action == 'music-preview':
        if not args.read_stdin or not args.output:
            raise ValueError('音乐试听请求无效')
        data = json.loads(sys.stdin.buffer.read().decode('utf-8'))
        if not isinstance(data, dict) or set(data) != {'source', 'volume', 'speed', 'fadeOut'}:
            raise ValueError('音乐试听请求无效')
        await asyncio.to_thread(music_preview, data['source'], args.output, data['volume'], data['speed'], data['fadeOut'])
        return
    if args.read_stdin:
        # Do not let frozen Windows' default pipe encoding corrupt the request.
        data = json.loads(sys.stdin.buffer.read().decode('utf-8'))
        if not isinstance(data, dict) or data.get('version') != 1:
            raise ValueError('试听请求无效')
        args.provider, args.voice, args.rate, args.pitch = data.get('provider'), data.get('voice'), data.get('rate'), data.get('pitch', 0)
        if args.provider not in ('edge', 'siliconflow'):
            raise ValueError('试听服务无效')
        private = data.get('providerConfig') or {}
        config = {'pitch':args.pitch} if args.provider == 'edge' else {**private,'model':data.get('model', 'FunAudioLLM/CosyVoice2-0.5B')}
        provider = get_provider(args.provider, config=config, credentials=data.get('credentials'))
    else:
        provider = get_provider(args.provider, config={'pitch':args.pitch}) if args.provider == 'edge' and args.pitch else get_provider(args.provider)
    if args.action == 'list':
        provider.require_capability('voice_list')
        data = await asyncio.wait_for(provider.list_voices(), timeout=20)
        print(json.dumps(data, ensure_ascii=False))
    else:
        if (not args.voice.strip() or not math.isfinite(args.rate) or not 0.75 <= args.rate <= 16 or not args.output
                or provider.id == 'edge' and not re.fullmatch(r'(?:zh|wuu|yue)-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*Neural', args.voice)):
            raise ValueError('无效的音色或语速')
        await asyncio.wait_for(provider.preview(args.voice, args.rate, args.output), timeout=45)


if __name__ == '__main__':
    try:
        asyncio.run(main())
    except Exception as exc:
        print(f'配音服务不可用：{exc}', file=sys.stderr)
        sys.exit(1)
