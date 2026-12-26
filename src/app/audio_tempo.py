"""Bounded, pitch-preserving tempo filters shared by speech and music."""
import math
import subprocess
import wave
from pathlib import Path

from runtime_tools import tool_path
from performance_timing import timed_run


def tempo_filter(speed):
    if isinstance(speed, bool) or not isinstance(speed, (int, float)) or not math.isfinite(speed) or not .5 <= speed <= 16:
        raise ValueError('播放速度须在0.5–16倍之间')
    # Preserve the established <=4x chain and split higher factors into <=2x
    # stages: atempo >2 skips samples instead of blending them.
    factors = [min(speed, 2), max(speed / 2, 1)]
    while factors[-1] > 2:
        remainder = factors.pop()
        factors.extend([2, remainder / 2])
    return ','.join(f'atempo={value:.15g}' for value in factors)


def accelerate_speech(source, target, factor):
    # WSOLA needs a tail to flush even a one-word input. Decode the true sample
    # budget first, pad only for processing, then trim to that exact sped budget.
    decoded = Path(source).with_suffix('.native.wav')
    try:
        timed_run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-i', str(source), '-map', '0:a:0',
                        '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', str(decoded)], check=True, capture_output=True, timeout=90)
        with wave.open(str(decoded), 'rb') as audio:
            count = max(1, round(audio.getnframes() / factor))
        chain = f'apad=pad_dur=2,{tempo_filter(factor)},apad=whole_len={count},atrim=end_sample={count},asetpts=N/SR/TB'
        timed_run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-i', str(decoded), '-map', '0:a:0',
                        '-af', chain, '-c:a', 'libmp3lame', '-q:a', '2', str(target)], check=True, capture_output=True, timeout=90)
    finally:
        decoded.unlink(missing_ok=True)


def music_preview(source, target, volume, speed, fade):
    for value, maximum in [(volume, 5), (fade, 5)]:
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not 0 <= value <= maximum:
            raise ValueError('音乐试听参数无效')
    source = Path(source)
    if not source.is_file():
        raise ValueError('音乐文件不存在')
    chain = f'{tempo_filter(speed)},volume={volume:.15g},atrim=duration=10,asetpts=N/SR/TB'
    if fade:
        chain += f',afade=t=out:st={10-fade:.15g}:d={fade:.15g}'
    chain += ',alimiter=limit=0.95:level=false:latency=true,apad=whole_len=480000,atrim=end_sample=480000,asetpts=N/SR/TB'
    timed_run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-stream_loop', '-1', '-i', str(source),
                    '-af', chain, '-t', '10', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', str(target)],
                   check=True, capture_output=True, timeout=90)
