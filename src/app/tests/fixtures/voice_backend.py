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
    parser.add_argument('action', choices=['list', 'preview'])
    parser.add_argument('--voice', default='zh-CN-XiaoxiaoNeural')
    parser.add_argument('--provider', default='edge', choices=['edge'])
    parser.add_argument('--rate', type=float, default=1.0)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    root = args.root.resolve(strict=True)
    fixture = args.fixture.resolve(strict=True)
    if not fixture.is_relative_to(root):
        raise ValueError('Fixture audio must stay in the isolated UI root')
    voices = [
        {'id': 'zh-CN-XiaoxiaoNeural', 'gender': 'Female', 'locale': 'zh-CN'},
        {'id': 'zh-CN-YunxiNeural', 'gender': 'Male', 'locale': 'zh-CN'},
        {'id': 'zh-CN-XiaoyiNeural', 'gender': 'Female', 'locale': 'zh-CN'},
        {'id': 'zh-CN-YunyangNeural', 'gender': 'Male', 'locale': 'zh-CN'},
    ]
    if args.action == 'list':
        print(json.dumps(voices, ensure_ascii=False))
        return
    if not re.fullmatch(r'zh-(?:CN|HK|TW)-[A-Za-z0-9-]+Neural', args.voice):
        raise ValueError('Invalid fixture voice')
    if not .75 <= args.rate <= 1.5 or not args.output:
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
