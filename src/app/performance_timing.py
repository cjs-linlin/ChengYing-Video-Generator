"""Bounded, text/path-free timing records on a dedicated stderr line protocol."""
import functools
import inspect
import json
import os
import subprocess
import sys
import time
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path
from uuid import uuid4

PREFIX = '@CY_TIMING '
_span = ContextVar('cy_timing_span', default=None)


@contextmanager
def timing(operation, **details):
    if os.environ.get('CY_TIMING_ENABLED') != '1':
        yield
        return
    started, status = time.perf_counter(), 'ok'
    parent, identifier = _span.get() or os.environ.get('CY_TIMING_PARENT_SPAN_ID'), str(uuid4())
    token = _span.set(identifier)
    try:
        yield
    except BaseException:
        status = 'error'
        raise
    finally:
        try:
            print(PREFIX + json.dumps({'event': 'end', 'operation': operation, 'status': status,
                                      'spanId': identifier, 'parentSpanId': parent,
                                      'durationMs': round((time.perf_counter() - started) * 1000, 3),
                                      'details': details}, ensure_ascii=True, allow_nan=False), file=sys.stderr, flush=True)
        except Exception:
            pass  # Logs cannot break a completed render or replace its error.
        finally:
            _span.reset(token)


def measure(operation, **details):
    def decorate(function):
        if inspect.iscoroutinefunction(function):
            @functools.wraps(function)
            async def asynchronous(*args, **kwargs):
                with timing(operation, **details):
                    return await function(*args, **kwargs)
            return asynchronous

        @functools.wraps(function)
        def synchronous(*args, **kwargs):
            with timing(operation, **details):
                return function(*args, **kwargs)
        return synchronous
    return decorate


def command_details(command):
    # Only allowlisted flags/derived categories; never serialize argv or paths.
    def option(flag):
        return str(command[command.index(flag) + 1]) if flag in command else None
    if 'ffprobe' in Path(str(command[0])).name.lower():
        return 'ffprobe.scan', {'countFrames': '-count_frames' in command}
    encoder = option('-c:v') or option('-vcodec')
    if encoder and encoder != 'copy':
        target = Path(str(command[-1])).name
        kind = 'core' if target.startswith('core-') else 'chunk' if target.startswith('chunk-') else 'final' if target == 'final.mp4' else 'image' if encoder == 'png' else 'other'
        values = {'encoder': encoder, 'encodeKind': kind}
        for key, flag in [('preset', '-preset'), ('pixelFormat', '-pix_fmt')]:
            if option(flag):
                values[key] = option(flag)
        if option('-frames:v') and option('-frames:v').isdigit():
            values['frameCount'] = int(option('-frames:v'))
        return 'ffmpeg.encode', values
    return 'ffmpeg.audio', {}


def timed_run(command, **kwargs):
    operation, details = command_details(command)
    with timing(operation, **details):
        return subprocess.run(command, **kwargs)
