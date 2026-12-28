"""Bundled cover-font assets stay intact for old templates; no cover renderer remains."""
import hashlib
import json
import struct
import sys
import unittest
from pathlib import Path

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

FONT_ROOT = APP / 'desktop' / 'assets' / 'fonts'
MANIFEST = json.loads((FONT_ROOT / 'manifest.json').read_text(encoding='utf-8'))


def tables(data):
    return {data[12+i*16:16+i*16].decode('ascii'): struct.unpack_from('>II', data, 20+i*16)
            for i in range(struct.unpack_from('>H', data, 4)[0])}


def glyph_exists(data, codepoint):
    base, _ = tables(data)['cmap']
    for index in range(struct.unpack_from('>H', data, base+2)[0]):
        platform, encoding, offset = struct.unpack_from('>HHI', data, base+4+index*8)
        if platform not in (0, 3) or platform == 3 and encoding not in (1, 10):
            continue
        pos = base+offset
        fmt = struct.unpack_from('>H', data, pos)[0]
        if fmt == 12:
            count = struct.unpack_from('>I', data, pos+12)[0]
            for group in range(count):
                start, end, glyph = struct.unpack_from('>III', data, pos+16+group*12)
                if start <= codepoint <= end and glyph+codepoint-start:
                    return True
                if start > codepoint:
                    break
        elif fmt == 4 and codepoint <= 0xffff:
            count = struct.unpack_from('>H', data, pos+6)[0]//2
            ends, starts = pos+14, pos+16+count*2
            deltas, ranges = starts+count*2, starts+count*4
            for segment in range(count):
                end = struct.unpack_from('>H', data, ends+segment*2)[0]
                if end < codepoint:
                    continue
                start = struct.unpack_from('>H', data, starts+segment*2)[0]
                if start > codepoint:
                    break
                delta = struct.unpack_from('>h', data, deltas+segment*2)[0]
                distance = struct.unpack_from('>H', data, ranges+segment*2)[0]
                glyph = ((codepoint+delta) & 0xffff) if not distance else struct.unpack_from('>H', data, ranges+segment*2+distance+(codepoint-start)*2)[0]
                if distance and glyph:
                    glyph = (glyph+delta) & 0xffff
                if glyph:
                    return True
    return False


class BuiltinCoverFontTests(unittest.TestCase):
    def test_builtin_files_and_common_simplified_glyphs(self):
        common = []
        for lead in range(0xb0, 0xd8):  # GB2312 level-one: 3755 common Chinese.
            for trail in range(0xa1, 0xff):
                try:
                    common.append(bytes([lead, trail]).decode('gb2312'))
                except UnicodeDecodeError:
                    pass
        self.assertEqual(len(common), 3755)
        self.assertEqual(len(MANIFEST['fonts']), 5)
        for item in MANIFEST['fonts']:
            data = (FONT_ROOT/item['file']).read_bytes()
            self.assertEqual(hashlib.sha256(data).hexdigest(), item['sha256'])
            missing = [char for char in common if not glyph_exists(data, ord(char))]
            self.assertEqual(missing, [], item['id'])

    def test_manifest_files_and_licenses_remain_readable_for_old_templates(self):
        for item in MANIFEST['fonts']:
            font = FONT_ROOT/item['file']
            self.assertTrue(font.is_file(), item['id'])
            self.assertEqual(hashlib.sha256(font.read_bytes()).hexdigest(), item['sha256'])
            license_file = FONT_ROOT/item['licenseFile']
            self.assertTrue(license_file.is_file(), item['licenseFile'])
            self.assertEqual(hashlib.sha256(license_file.read_bytes()).hexdigest(), item['licenseSha256'])
        self.assertFalse((APP / 'platform_assets.py').exists())
        self.assertFalse((APP / 'font_service.py').exists())


if __name__ == '__main__':
    unittest.main()
