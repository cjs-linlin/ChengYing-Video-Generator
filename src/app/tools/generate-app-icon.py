"""Render the app's existing sun mark into Windows multi-resolution icons."""
from pathlib import Path
import math
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'desktop' / 'assets' / 'icons'


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    scale, size = 4, 256
    image = Image.new('RGBA', (size * scale, size * scale))
    draw = ImageDraw.Draw(image)
    # V12 sidebar's cream-yellow disc and charcoal eight-ray sun mark.
    draw.ellipse((8 * scale, 8 * scale, 248 * scale, 248 * scale), fill='#FFE58A')
    center = 128 * scale
    stroke = 9 * scale
    for index in range(8):
        angle = math.pi * index / 4
        start = (center + math.cos(angle) * 49 * scale, center + math.sin(angle) * 49 * scale)
        end = (center + math.cos(angle) * 83 * scale, center + math.sin(angle) * 83 * scale)
        draw.line((start, end), fill='#202124', width=stroke)
        radius = stroke / 2
        for x, y in (start, end):
            draw.ellipse((x-radius, y-radius, x+radius, y+radius), fill='#202124')
    radius = 16 * scale
    draw.ellipse((center-radius, center-radius, center+radius, center+radius), fill='#202124')
    image = image.resize((size, size), Image.Resampling.LANCZOS)
    image.save(OUTPUT / 'video-studio.png')
    image.save(OUTPUT / 'video-studio.ico', sizes=[(s, s) for s in [16, 24, 32, 48, 64, 128, 256]])
    print('Generated video-studio.ico (7 sizes) and video-studio.png')


if __name__ == '__main__':
    main()
