"""Hardware-first H.264 encoder chain with bounded CPU fallback.

Every encoder emits yuv420p. The selected encoder is cached for the rest of a
render; only encoder initialization/device failures advance the chain. The
override environment variable exists for controlled fallback diagnostics and
tests and never accepts an encoder outside the fixed allowlist.
"""
import os
import sys
from pathlib import Path

from runtime_tools import tool_path

DEFAULT_CHAIN = ('h264_nvenc', 'h264_qsv', 'h264_amf', 'libx264')
ALLOWED_ENCODERS = DEFAULT_CHAIN
CHAIN_ENV = 'STUDIO_VIDEO_ENCODERS'

# Target-quality settings are calibrated against the pre-A3 CPU baseline.
ENCODER_ARGUMENTS = {
    'h264_nvenc': ('-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', '19', '-b:v', '0',
                   '-pix_fmt', 'yuv420p'),
    'h264_qsv': ('-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '18',
                 '-pix_fmt', 'yuv420p'),
    'h264_amf': ('-c:v', 'h264_amf', '-quality', '2', '-rc', '4', '-qvbr_quality_level', '19',
                 '-pix_fmt', 'yuv420p'),
    'libx264': ('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-threads', '2',
                '-pix_fmt', 'yuv420p'),
}

# FFmpeg wording for encoder/device initialization failures across NVENC, QSV,
# AMF and CPU software encoder startup. Ordinary filter/input/mux errors must
# not silently trigger a different encoder.
_INIT_ERROR_MARKERS = (
    'error while opening encoder',
    'could not open encoder',
    'error initializing output stream',
    'cannot load nvcuda',
    'no capable devices found',
    'failed to create  hardware device context',
    'amfrt64.dll failed to open',
    'device creation failed',
    'mfx session',
    'mfx plugin',
    'error creating a mfx',
    'error initializing an mfx',
)


def parse_chain(value):
    items = [item.strip() for item in str(value).split(',') if item.strip()]
    if not items:
        raise ValueError('视频编码器链为空')
    result = []
    for item in items:
        if item not in ENCODER_ARGUMENTS:
            raise ValueError('不支持的视频编码器：' + item)
        if item not in result:
            result.append(item)
    return tuple(result)


def chain_from_environment():
    value = os.environ.get(CHAIN_ENV)
    return DEFAULT_CHAIN if value is None or not value.strip() else parse_chain(value)


def encoder_arguments(encoder):
    if encoder not in ENCODER_ARGUMENTS:
        raise ValueError('不支持的视频编码器：' + str(encoder))
    return ENCODER_ARGUMENTS[encoder]


def is_encoder_init_error(message):
    text = str(message).lower()
    return any(marker in text for marker in _INIT_ERROR_MARKERS)


class VideoEncoderSession:
    """Try encoders in order; remember the first working encoder for this render."""

    def __init__(self, chain=None):
        if chain is None:
            self.chain = chain_from_environment()
        elif isinstance(chain, str):
            self.chain = parse_chain(chain)
        else:
            self.chain = parse_chain(','.join(chain))
        self.selected = None
        self.attempts = []
        self._announced = None

    def encode(self, run, arguments, target, frames, tail=(), video_only=True, cwd=None):
        target = Path(target)
        start = self.chain.index(self.selected) if self.selected in self.chain else 0
        last_error = None
        for position in range(start, len(self.chain)):
            encoder = self.chain[position]
            target.unlink(missing_ok=True)
            command = [tool_path('ffmpeg'), '-nostdin', '-v', 'error', *arguments]
            if video_only:
                command += ['-an']
            command += ['-frames:v', str(frames), *encoder_arguments(encoder), *tail, str(target)]
            try:
                if cwd is None:
                    run(command)
                else:
                    run(command, cwd=cwd)
            except Exception as error:
                self.attempts.append({'encoder': encoder, 'ok': False})
                last_error = error
                if not is_encoder_init_error(str(error)):
                    raise
                if position + 1 < len(self.chain):
                    print(f'视频编码器 {encoder} 不可用，尝试回退…', file=sys.stderr, flush=True)
                    continue
                raise
            self.attempts.append({'encoder': encoder, 'ok': True})
            self.selected = encoder
            if self._announced != encoder:
                print(f'视频编码器：{encoder}', file=sys.stderr, flush=True)
                self._announced = encoder
            return encoder
        if last_error is not None:
            raise last_error
        raise RuntimeError('没有可用的视频编码器')
