"""Offline voice CLI fixture. No network provider is imported or contacted."""
import argparse
import json
import re
import shutil
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--fixture', required=True, type=Path)
    parser.add_argument('--root', required=True, type=Path)
    parser.add_argument('action', choices=['list', 'preview', 'music-preview'])
    parser.add_argument('--voice', default='zh-CN-XiaoxiaoNeural')
    parser.add_argument('--provider', default='edge', choices=['edge'])
    parser.add_argument('--rate', type=float, default=1.0)
    parser.add_argument('--pitch', type=int, default=0)
    parser.add_argument('--stdin', action='store_true')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.action == 'music-preview':
        sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
        from audio_tempo import music_preview
        request = json.loads(sys.stdin.buffer.read().decode('utf-8'))
        if not Path(request['source']).resolve().is_relative_to(args.root.resolve()) or not args.output.resolve().is_relative_to(args.root.resolve()):
            raise ValueError('Music preview must remain isolated')
        music_preview(request['source'], args.output, request['volume'], request['speed'], request['fadeOut'])
        return
    if args.stdin:
        request = json.load(sys.stdin)
        args.voice, args.rate = request['voice'], request['rate']
        args.provider, args.pitch = request['provider'], request.get('pitch', 0)
    root = args.root.resolve(strict=True)
    fixture = args.fixture.resolve(strict=True)
    if not fixture.is_relative_to(root):
        raise ValueError('Fixture audio must stay in the isolated UI root')
    voices = [
        {'id': 'zh-CN-XiaoxiaoNeural', 'gender': 'Female', 'locale': 'zh-CN'},
        {'id': 'zh-CN-YunxiNeural', 'gender': 'Male', 'locale': 'zh-CN'},
        {'id': 'zh-CN-XiaoyiNeural', 'gender': 'Female', 'locale': 'zh-CN'},
        {'id': 'zh-CN-YunyangNeural', 'gender': 'Male', 'locale': 'zh-CN'},
        {'id': 'zh-CN-YunjianNeural', 'gender': 'Male', 'locale': 'zh-CN'},
        {'id': 'zh-CN-liaoning-XiaobeiNeural', 'gender': 'Female', 'locale': 'zh-CN-liaoning'},
        {'id': 'zh-HK-HiuMaanNeural', 'gender': 'Female', 'locale': 'zh-HK'},
        {'id': 'zh-TW-HsiaoChenNeural', 'gender': 'Female', 'locale': 'zh-TW'},
        {'id': 'wuu-CN-XiaotongNeural', 'gender': 'Female', 'locale': 'wuu-CN'},
        {'id': 'yue-CN-XiaoMinNeural', 'gender': 'Female', 'locale': 'yue-CN'},
    ]
    if args.action == 'list':
        print(json.dumps(voices, ensure_ascii=False))
        return
    if args.provider == 'edge' and not re.fullmatch(r'(?:zh|wuu|yue)-[A-Za-z0-9-]+Neural', args.voice):
        raise ValueError('Invalid fixture voice')
    if args.provider not in ('edge', 'siliconflow') or not -10 <= args.pitch <= 10 or not .75 <= args.rate <= 1.5 or not args.output:
        raise ValueError('Invalid fixture preview request')
    output = args.output.resolve()
    if not output.is_relative_to(root):
        raise ValueError('Preview output must stay in the isolated UI root')
    output.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(fixture, output)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
