"""Normalize one BGM loop to neutral 48k mono PCM, without project mixing."""
import argparse
import array
import json
import math
import sys
import wave
from pathlib import Path

from audio_tempo import tempo_filter
from performance_timing import timed_run
from runtime_tools import tool_path


def close_loop_seam(target):
    """Overlap only the cyclic splice (at most 5ms), never fade a project tail.

    The returned loop begins after the overlapped head, so its last blended
    head sample is followed by the next original sample on every repetition.
    Work memory is fixed; an hour-long music file is still streamed on disk.
    """
    stitched = target.with_suffix('.loop.wav')
    try:
        with wave.open(str(target), 'rb') as src, wave.open(str(stitched), 'wb') as dst:
            count = src.getnframes()
            overlap = min(240, count // 4)
            if overlap < 2:
                return count
            head = array.array('h', src.readframes(overlap))
            src.setpos(count - overlap)
            tail = array.array('h', src.readframes(overlap))
            dst.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
            src.setpos(overlap)
            remaining = count - overlap * 2
            while remaining:
                block = src.readframes(min(262144, remaining))
                if not block:
                    raise ValueError('中性音乐循环片段不完整')
                dst.writeframesraw(block)
                remaining -= len(block) // 2
            blend = array.array('h')
            for index, (left, right) in enumerate(zip(tail, head)):
                unit = index / (overlap - 1)
                weight = unit * unit * (3 - 2 * unit)
                blend.append(round(left * (1 - weight) + right * weight))
            dst.writeframesraw(blend.tobytes())
        stitched.replace(target)
        return count - overlap
    finally:
        stitched.unlink(missing_ok=True)


def prepare_neutral(source, target, speed):
    if isinstance(speed, bool) or not isinstance(speed, (int, float)) or not math.isfinite(speed) or not .5 <= speed <= 16:
        raise ValueError('背景音乐倍速无效')
    source, target = Path(source), Path(target)
    if not source.is_absolute() or not source.is_file() or not target.is_absolute():
        raise ValueError('背景音乐文件引用无效')
    # Repeat the source to warm WSOLA and discard the first output loop. A full
    # central loop avoids using a short-input EOF flush as a periodic BGM seam.
    # Native PCM is temporary and bounded on disk, never decoded in the renderer.
    native = target.with_suffix('.native.wav')
    try:
        timed_run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-i', str(source), '-map', '0:a:0',
                   '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', str(native)],
                  check=True, capture_output=True, timeout=180)
        with wave.open(str(native), 'rb') as audio:
            source_count = audio.getnframes()
        if source_count < 1:
            raise ValueError('背景音乐没有有效音频样本')
        cycle_count = max(1, round(source_count / speed))
        # A tiny sped loop must not reset WSOLA every few milliseconds. Keep a
        # continuous multi-cycle resource of at least two seconds, independent
        # of the project duration, for the frontend to repeat.
        count = cycle_count * max(1, math.ceil(96000 / cycle_count))
        # Warm at least two output seconds for very short/high-speed loops.
        warm = max(1, math.ceil(96000 / count)) * count
        chain = (f'{tempo_filter(speed)},atrim=start_sample={warm}:end_sample={warm + count},'
                 f'asetpts=N/SR/TB,apad=whole_len={count},atrim=end_sample={count}')
        timed_run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-stream_loop', '-1', '-i', str(native),
                   '-af', chain, '-t', f'{count / 48000:.15g}', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', str(target)],
                  check=True, capture_output=True, timeout=180)
        with wave.open(str(target), 'rb') as audio:
            if audio.getparams()[:3] != (1, 2, 48000) or audio.getnframes() != count:
                raise ValueError('中性音乐样本预算错误')
        count = close_loop_seam(target)
        return {'version': 1, 'sampleRate': 48000, 'sampleCount': count, 'speedApplied': speed}
    finally:
        native.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', required=True)
    args = parser.parse_args()
    body = json.loads(sys.stdin.buffer.read().decode('utf-8'))
    if body.get('version') != 1:
        raise ValueError('中性音乐请求版本无效')
    print(json.dumps(prepare_neutral(body['source'], args.output, body['speed'])))


if __name__ == '__main__':
    main()
