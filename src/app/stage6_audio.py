"""One sample-exact post-production mix shared by previews and production.

No TTS, video facts, player volume or timeline rounding belongs in this module.
The preserved voice.wav is never filtered; only the separate mix.wav is gained.
"""
import array
import hashlib
import math
import subprocess
import sys
import wave
from pathlib import Path

from runtime_tools import tool_path

SAMPLE_RATE = 48000
MIX_VERSION = 1


def checked_gain(value, maximum, name):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not 0 <= value <= maximum:
        raise ValueError(name + '无效')
    return value


def settings_values(settings, assets, regular_path, mode='mix'):
    if not isinstance(settings, dict) or not isinstance(assets, dict):
        raise ValueError('音频设置或素材无效')
    voice = checked_gain(settings.get('voiceVolume', 1), 1, '配音音量')
    volume = checked_gain(settings.get('volume', .15), .5, '音乐音量')
    speed = checked_gain(settings.get('musicSpeed', 1), 4, '音乐倍速')
    fade = checked_gain(settings.get('musicFadeOut', 1.5), 5, '音乐淡出')
    if speed < .5 or type(settings.get('music', False)) is not bool:
        raise ValueError('音乐启用配置或倍速无效')
    enabled = settings.get('music', False) and mode != 'voice'
    music = regular_path(assets.get('musicPath')) if enabled else None
    if mode == 'music' and not music:
        raise ValueError('独听音乐需要启用并选择背景音乐')
    return voice, volume, speed, fade, music


def concatenate_voice(prepared, output):
    count = 0
    with wave.open(str(output), 'wb') as result:
        result.setparams((1, 2, SAMPLE_RATE, 0, 'NONE', 'not compressed'))
        for stage, paths, *_ in prepared:
            with wave.open(str(paths['pcm']), 'rb') as audio:
                copied = 0
                while block := audio.readframes(262144):
                    result.writeframesraw(block)
                    copied += len(block) // 2
                if copied != stage['narration']['sampleCount']:
                    raise ValueError('配音在拼接期间发生变化')
                count += copied
    return count


def pcm_facts(file):
    peak, count = 0, 0
    with wave.open(str(file), 'rb') as audio:
        if audio.getparams()[:3] != (1, 2, SAMPLE_RATE):
            raise ValueError('混音PCM格式无效')
        while block := audio.readframes(262144):
            samples = array.array('h', block)
            if sys.byteorder != 'little':
                samples.byteswap()
            count += len(samples)
            peak = max(peak, max(map(abs, samples), default=0))
    digest = hashlib.sha256()
    with Path(file).open('rb') as source:
        while block := source.read(1024 * 1024):
            digest.update(block)
    return count, peak / 32768, digest.hexdigest()


def copy_window(source, target, start, end):
    with wave.open(str(source), 'rb') as src, wave.open(str(target), 'wb') as dst:
        dst.setparams((1, 2, SAMPLE_RATE, 0, 'NONE', 'not compressed'))
        src.setpos(start)
        remaining = end - start
        while remaining:
            block = src.readframes(min(remaining, 262144))
            if not block:
                raise ValueError('混音窗口超出实际样本')
            dst.writeframesraw(block)
            remaining -= len(block) // 2


def mix(prepared, settings, assets, output, total_samples, regular_path, mode='mix'):
    """Return actual PCM facts. All callers render a full mix before slicing.

    alimiter's latency=true emits its lookahead at EOF and compensates PTS.
    apad/atrim enforce the known sample budget; pulse regression proves those
    guards neither shift the beginning nor replace an unflushed ending.
    """
    voice_gain, music_gain, speed, fade, music = settings_values(settings, assets, regular_path, mode)
    output = Path(output)
    if prepared and concatenate_voice(prepared, output / 'voice.wav') != total_samples:
        raise ValueError('实际拼接配音样本数不一致')
    command = [tool_path('ffmpeg'), '-nostdin', '-v', 'error']
    if prepared:
        command += ['-i', str(output / 'voice.wav')]
    else:
        command += ['-f', 'lavfi', '-i', f'anullsrc=r={SAMPLE_RATE}:cl=mono']
    gain = 0 if mode == 'music' else voice_gain
    chains = [f'[0:a]volume={gain:.15g},apad=whole_len={total_samples},atrim=end_sample={total_samples},asetpts=N/SR/TB[voice]']
    effective_fade = min(fade, total_samples / SAMPLE_RATE) if music else None
    if music:
        command += ['-stream_loop', '-1', '-i', str(music)]
        # Every tempo stage stays <=2: legacy speeds through 4x remain usable.
        tempo = f'atempo={min(speed, 2):.15g},atempo={max(speed / 2, 1):.15g}'
        fade_filter = (f',afade=t=out:st={total_samples / SAMPLE_RATE - effective_fade:.15g}:d={effective_fade:.15g}'
                       if effective_fade else '')
        chains.append(f'[1:a]aformat=sample_rates=48000:channel_layouts=mono,{tempo},volume={music_gain:.15g},'
                      f'apad=whole_len={total_samples},atrim=end_sample={total_samples},asetpts=N/SR/TB{fade_filter}[music]')
        chains.append('[voice][music]amix=inputs=2:duration=first:normalize=0[sum]')
        source = 'sum'
    else:
        source = 'voice'
    chains.append(f'[{source}]alimiter=limit=0.95:level=false:latency=true,apad=whole_len={total_samples},'
                  f'atrim=end_sample={total_samples},asetpts=N/SR/TB[a]')
    subprocess.run([*command, '-filter_complex_threads', '1', '-filter_complex', ';'.join(chains), '-map', '[a]',
                    '-ar', str(SAMPLE_RATE), '-ac', '1', '-c:a', 'pcm_s16le', str(output / 'mix.wav')],
                   check=True, capture_output=True)
    count, peak, digest = pcm_facts(output / 'mix.wav')
    if count != total_samples:
        raise ValueError('实际混音样本数不一致')
    return {'mix_version': MIX_VERSION, 'mix_sample_count': count, 'mix_sha256': digest, 'peak': peak,
            'voice_volume': voice_gain, 'bgm_volume': music_gain if music else 0,
            'bgm_speed': speed if music else None, 'bgm_fade_out_seconds': effective_fade}
