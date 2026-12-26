"""Report real FFmpeg frame counts; never manufacture job percentages."""
import subprocess
import sys
import tempfile
import time
from performance_timing import timing, command_details


def encode_with_progress(command, cwd=None):
    operation, details = command_details(command)
    with timing(operation, **details):
        return _encode_with_progress(command, cwd)


def _encode_with_progress(command, cwd=None):
    total = int(command[command.index('-frames:v') + 1])
    # Stdout is reserved for FFmpeg's progress protocol. Backend stdout remains
    # its final JSON contract; error readback is limited to the last 16 KiB.
    arguments = [*command[:1], '-progress', 'pipe:1', '-nostats', *command[1:]]
    last_frame, last_time = -1, 0.0
    with tempfile.TemporaryFile() as errors:
        process = subprocess.Popen(arguments, cwd=cwd, stdout=subprocess.PIPE, stderr=errors,
                                   creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        try:
            for raw in process.stdout:
                line = raw.decode('utf-8', errors='replace').strip()
                if line.startswith('frame='):
                    frame = int(line.split('=', 1)[1])
                    now = time.monotonic()
                    if frame != last_frame and (now - last_time >= 1 or frame >= total):
                        print(f'画面编码 {min(100, frame * 100 // total)}%（{min(frame, total)}/{total} 帧）', file=sys.stderr, flush=True)
                        last_frame, last_time = frame, now
            code = process.wait()
            if code:
                errors.seek(0, 2)
                errors.seek(max(0, errors.tell() - 16000))
                raise RuntimeError(errors.read().decode('utf-8', errors='replace') or f'视频编码失败（{code}）')
        finally:
            process.stdout.close()
            if process.poll() is None:
                process.kill()
                process.wait()
