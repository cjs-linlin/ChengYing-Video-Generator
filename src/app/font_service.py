"""Validate an imported font before replacing the current selection."""
import argparse
import sys
from PIL import ImageFont


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--font', required=True)
    args = parser.parse_args()
    font = ImageFont.truetype(args.font, 32)
    font.getmask('标题 Aa 123')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError) as exc:
        print(f'字体无法使用：{exc}', file=sys.stderr)
        sys.exit(1)
