"""Streaming WAV scan: one sequential read for size, SHA-256, samples and peak."""
import array
import hashlib
import struct
import sys
from pathlib import Path

BLOCK = 1024 * 1024


def scan_wav(file, expected_format=None):
    """Return count, peak (int16), digest, size and (rate, channels, bits).

    Raises ValueError for malformed/truncated RIFF/WAVE data or an unsupported
    expected format. The caller supplies its own user-facing error wording.
    """
    path = Path(file)
    size = path.stat().st_size
    digest = hashlib.sha256()
    fmt = None
    seen_data = False
    count = peak = 0
    offset = 0

    with path.open('rb') as source:
        def read_bytes(length):
            nonlocal offset
            data = source.read(length)
            if len(data) != length:
                raise ValueError('truncated WAV')
            digest.update(data)
            offset += length
            return data

        header = read_bytes(12)
        if header[:4] != b'RIFF' or header[8:12] != b'WAVE':
            raise ValueError('invalid WAV header')
        if struct.unpack_from('<I', header, 4)[0] + 8 != size:
            raise ValueError('invalid RIFF size')
        while offset + 8 <= size:
            chunk = read_bytes(8)
            chunk_type = chunk[:4]
            length = struct.unpack_from('<I', chunk, 4)[0]
            if offset + length > size:
                raise ValueError('truncated WAV chunk')
            if chunk_type == b'fmt ':
                if fmt is not None or length < 16:
                    raise ValueError('invalid fmt chunk')
                data = read_bytes(16)
                audio_format, channels, rate, _byte_rate, block_align, bits = struct.unpack('<HHIIHH', data)
                fmt = (audio_format, channels, rate, bits, block_align)
                remaining = length - 16
                while remaining:
                    block = read_bytes(min(remaining, BLOCK))
                    remaining -= len(block)
            elif chunk_type == b'data':
                if seen_data or length % 2:
                    raise ValueError('invalid data chunk')
                seen_data = True
                remaining = length
                while remaining:
                    block = read_bytes(min(remaining, BLOCK))
                    remaining -= len(block)
                    samples = array.array('h', block)
                    if sys.byteorder != 'little':
                        samples.byteswap()
                    count += len(samples)
                    peak = max(peak, max(map(abs, samples), default=0))
            else:
                remaining = length
                while remaining:
                    block = read_bytes(min(remaining, BLOCK))
                    remaining -= len(block)
            if length % 2:
                read_bytes(1)
        if offset < size:
            read_bytes(size - offset)
    if fmt is None or not seen_data:
        raise ValueError('missing WAV chunks')
    audio_format, channels, rate, bits, block_align = fmt
    if expected_format is not None:
        expected_rate, expected_channels, expected_bits = expected_format
        if (audio_format, channels, rate, bits, block_align) != (
                1, expected_channels, expected_rate, expected_bits, expected_channels * expected_bits // 8):
            raise ValueError('unsupported WAV format')
    return {'count': count, 'peak': peak, 'digest': digest.hexdigest(), 'size': size,
            'format': (audio_format, channels, rate, bits, block_align)}
