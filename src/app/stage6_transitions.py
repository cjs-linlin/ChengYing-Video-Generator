"""Integer frame layers and one bounded video-only xfade per boundary.

Normal exports encode one core per required stage and compose all plain and
transition segments directly in the single final encode (4 stages: 5 encodes,
removing the intermediate chunk re-encode layer). Plans with more than
DIRECT_CORE_LIMIT required stages keep the bounded chunk-layer fallback.
"""
from pathlib import Path

MODES = ('none', 'fade', 'slideleft', 'slideup', 'zoomin', 'wipeleft')
PREVIEW_SIZES = {'9:16': (360, 640), '16:9': (640, 360), '4:3': (480, 360), '1:1': (360, 360), '3:4': (360, 480)}
OUTPUT_SIZES = {
    '1080p': {'9:16': (1080, 1920), '16:9': (1920, 1080), '4:3': (1440, 1080), '1:1': (1080, 1080), '3:4': (1080, 1440)},
    '1440p': {'9:16': (1440, 2560), '16:9': (2560, 1440), '4:3': (1920, 1440), '1:1': (1440, 1440), '3:4': (1440, 1920)},
    '2160p': {'9:16': (2160, 3840), '16:9': (3840, 2160), '4:3': (2880, 2160), '1:1': (2160, 2160), '3:4': (2160, 2880)},
}
# Above this many required stage cores the single filtergraph would risk
# Windows command-line/filtergraph limits; retain the per-chunk fallback.
DIRECT_CORE_LIMIT = 16


def chunks_for(plan):
    chunks = []
    for index, stage in enumerate(plan['stages']):
        start = stage['startFrame'] + (plan['transitions'][index - 1]['postFrames'] if index else 0)
        end = stage['endFrame'] - (plan['transitions'][index]['preFrames'] if index < len(plan['transitions']) else 0)
        if end > start:
            chunks.append({'kind': 'plain', 'stage': index, 'startFrame': start, 'endFrame': end})
        if index < len(plan['transitions']):
            transition = plan['transitions'][index]
            if transition['effectiveFrames']:
                chunks.append({'kind': 'transition', 'stage': index,
                               'startFrame': transition['startFrame'], 'endFrame': transition['endFrame']})
    cursor = 0
    for chunk in chunks:
        if chunk['startFrame'] != cursor or chunk['endFrame'] <= cursor:
            raise ValueError('逐边界画面片段未连续覆盖完整时间线')
        cursor = chunk['endFrame']
    if cursor != plan['totalFrames']:
        raise ValueError('逐边界画面片段总帧数不一致')
    return chunks


def _window_chunks(plan, window_start, window_end):
    return [dict(chunk) for chunk in chunks_for(plan)
            if chunk['endFrame'] > window_start and chunk['startFrame'] < window_end]


def _required_ranges(plan, chunks, window_start, window_end):
    required = {}

    def need(index, start, end):
        old = required.get(index, (start, end))
        required[index] = min(old[0], start), max(old[1], end)

    for chunk in chunks:
        index = chunk['stage']
        if chunk['kind'] == 'plain':
            stage = plan['stages'][index]
            need(index, max(chunk['startFrame'], window_start) - stage['startFrame'],
                 min(chunk['endFrame'], window_end) - stage['startFrame'])
        else:
            transition = plan['transitions'][index]
            stage = plan['stages'][index]
            length = stage['endFrame'] - stage['startFrame']
            need(index, length - transition['preFrames'], length)
            need(index + 1, 0, transition['postFrames'])
    return required


def _encode_core(plan, prepared, output, index, start, end, run, probe, session):
    fps, width, height = plan['fps'], plan['width'], plan['height']
    stage, _, _, facts = prepared[index]
    source = stage['source']
    length = stage['endFrame'] - stage['startFrame']
    filters = (f"setpts=PTS-STARTPTS,trim=start={source['inSeconds']:.12f}:end={source['outSeconds']:.12f},"
               f"setpts=(PTS-STARTPTS)/{stage['speed']:.15g},"
               f"scale=w='if(gt(dar,{width}/{height}),{width},max(2,trunc({height}*dar/2)*2))':"
               f"h='if(gt(dar,{width}/{height}),max(2,trunc({width}/dar/2)*2),{height})',"
               f"setsar=1,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:black,fps={fps},"
               f"tpad=stop_mode=clone:stop={length + 1},trim=start_frame={start}:end_frame={end},"
               f"settb=1/{fps},setpts=N,format=yuv420p")
    target = Path(output) / f'core-{index:03d}.mp4'
    session.encode(run, ['-i', str(source['path']), '-map', f"0:{facts['streamIndex']}", '-vf', filters],
                   target, end - start)
    assert_frame_count(target, end - start, probe)
    return target


def _direct_chains(plan, required, chunks, ordered_indices, first_core_input, window_start, window_end):
    fps = plan['fps']
    uses = {index: 0 for index in ordered_indices}
    for chunk in chunks:
        if chunk['kind'] == 'plain':
            uses[chunk['stage']] += 1
        else:
            uses[chunk['stage']] += 1
            uses[chunk['stage'] + 1] += 1
    input_position = {index: first_core_input + position for position, index in enumerate(ordered_indices)}
    branches, chains = {}, []
    for index in ordered_indices:
        count = uses[index]
        if count < 1:
            continue
        labels = [f'v{index}x{branch}' for branch in range(count)]
        branches[index] = iter(labels)
        source = f'[{input_position[index]}:v]'
        if count == 1:
            chains.append(f'{source}null[{labels[0]}]')
        else:
            chains.append(f'{source}split={count}' + ''.join(f'[{label}]' for label in labels))
    segment_labels = []
    for sequence, chunk in enumerate(chunks):
        start, end = max(window_start, chunk['startFrame']), min(window_end, chunk['endFrame'])
        if end <= start:
            continue
        index = chunk['stage']
        label = f'seg{sequence}'
        if chunk['kind'] == 'plain':
            offset = start - plan['stages'][index]['startFrame'] - required[index][0]
            chains.append(f'[{next(branches[index])}]trim=start_frame={offset}:end_frame={offset + end - start},'
                          f'settb=1/{fps},setpts=N[{label}]')
        else:
            transition = plan['transitions'][index]
            pre, post, duration = transition['preFrames'], transition['postFrames'], transition['effectiveFrames']
            length = plan['stages'][index]['endFrame'] - plan['stages'][index]['startFrame']
            left_start = length - pre - required[index][0]
            right_start = -required[index + 1][0]
            left_label, right_label = f'lt{sequence}', f'rt{sequence}'
            chains.append(f'[{next(branches[index])}]trim=start_frame={left_start}:end_frame={left_start + pre},'
                          f'tpad=stop_mode=clone:stop={post},trim=end_frame={duration},'
                          f'settb=1/{fps},setpts=N[{left_label}]')
            chains.append(f'[{next(branches[index + 1])}]trim=start_frame={right_start}:end_frame={right_start + post},'
                          f'tpad=start_mode=clone:start={pre},trim=end_frame={duration},'
                          f'settb=1/{fps},setpts=N[{right_label}]')
            offset = start - transition['startFrame']
            chains.append(f'[{left_label}][{right_label}]xfade=transition={transition["effectiveMode"]}:'
                          f'duration={duration / fps:.15g}:offset=0,'
                          f'trim=start_frame={offset}:end_frame={offset + end - start},'
                          f'settb=1/{fps},setpts=N[{label}]')
        segment_labels.append(label)
    if not segment_labels:
        raise ValueError('预览窗口没有可合成的画面片段')
    if len(segment_labels) == 1:
        chains.append(f'[{segment_labels[0]}]null[base]')
    else:
        chains.append(''.join(f'[{label}]' for label in segment_labels)
                      + f'concat=n={len(segment_labels)}:v=1:a=0[base]')
    return chains


def render_chunks_fallback(plan, prepared, output, run, probe, session, window_start=0, window_end=None):
    """Bounded per-chunk fallback for plans beyond DIRECT_CORE_LIMIT stages."""
    fps, width, height = plan['fps'], plan['width'], plan['height']
    window_end = plan['totalFrames'] if window_end is None else window_end
    chunks = _window_chunks(plan, window_start, window_end)
    required = _required_ranges(plan, chunks, window_start, window_end)
    cores = {index: _encode_core(plan, prepared, output, index, start, end, run, probe, session)
             for index, (start, end) in sorted(required.items())}
    results, evidence = [], []
    for sequence, chunk in enumerate(chunks):
        index = chunk['stage']
        start, end = max(window_start, chunk['startFrame']), min(window_end, chunk['endFrame'])
        target = Path(output) / f'chunk-{sequence:03d}.mp4'
        if chunk['kind'] == 'plain':
            offset = start - plan['stages'][index]['startFrame'] - required[index][0]
            filters = f'trim=start_frame={offset}:end_frame={offset + end - start},settb=1/{fps},setpts=N'
            session.encode(run, ['-i', str(cores[index]), '-vf', filters], target, end - start)
        else:
            transition = plan['transitions'][index]
            pre, post, duration = transition['preFrames'], transition['postFrames'], transition['effectiveFrames']
            length = plan['stages'][index]['endFrame'] - plan['stages'][index]['startFrame']
            left_start = length - pre - required[index][0]
            right_start = -required[index + 1][0]
            # Both inputs contain exactly d frames. The local offset-zero
            # executor was measured at d=2/3/4/9/15/30 and 30/60fps: it does
            # not need the extra EOF clone required by the older long-chain PoC.
            left = (f'[0:v]trim=start_frame={left_start}:end_frame={left_start + pre},'
                    f'tpad=stop_mode=clone:stop={post},trim=end_frame={duration},settb=1/{fps},setpts=N[l]')
            right = (f'[1:v]trim=start_frame={right_start}:end_frame={right_start + post},'
                     f'tpad=start_mode=clone:start={pre},'
                     f'trim=end_frame={duration},settb=1/{fps},setpts=N[r]')
            offset = start - transition['startFrame']
            filters = (f'{left};{right};[l][r]xfade=transition={transition["effectiveMode"]}:'
                       f'duration={duration / fps:.15g}:offset=0,trim=start_frame={offset}:end_frame={offset + end - start},'
                       f'settb=1/{fps},setpts=N[v]')
            session.encode(run, ['-i', str(cores[index]), '-i', str(cores[index + 1]), '-filter_complex_threads', '1',
                                 '-filter_complex', filters, '-map', '[v]'], target, end - start)
        actual, verification = assert_frame_count(target, end - start, probe)
        evidence.append({**chunk, 'renderedStartFrame': start, 'renderedEndFrame': end,
                         'plannedFrames': end - start, 'actualFrames': actual,
                         'endpointCloneFrames': 0, 'verification': verification})
        results.append(target)
    if sum(row['plannedFrames'] for row in evidence) != window_end - window_start:
        raise ValueError('逐片实际帧数不等于窗口预算')
    return {'mode': 'chunked', 'cores': cores, 'files': results, 'evidence': evidence}


def render_video_layers(plan, prepared, output, run, probe, session, window_start=0, window_end=None):
    """Encode stage cores once, then let the final encode compose them directly.

    Preview cores encode only the union of required stage frame ranges. Source
    trim/speed/fps still use the full stage clock before selecting those frames.
    """
    window_end = plan['totalFrames'] if window_end is None else window_end
    chunks = _window_chunks(plan, window_start, window_end)
    required = _required_ranges(plan, chunks, window_start, window_end)
    if len(required) > DIRECT_CORE_LIMIT:
        return render_chunks_fallback(plan, prepared, output, run, probe, session, window_start, window_end)
    cores = {index: _encode_core(plan, prepared, output, index, start, end, run, probe, session)
             for index, (start, end) in sorted(required.items())}
    ordered = sorted(cores)
    evidence = []
    for chunk in chunks:
        start, end = max(window_start, chunk['startFrame']), min(window_end, chunk['endFrame'])
        evidence.append({**chunk, 'renderedStartFrame': start, 'renderedEndFrame': end,
                         'plannedFrames': end - start, 'endpointCloneFrames': 0,
                         'verification': 'final-count-frames'})
    if sum(row['plannedFrames'] for row in evidence) != window_end - window_start:
        raise ValueError('逐片实际帧数不等于窗口预算')
    chains = _direct_chains(plan, required, chunks, ordered, 1, window_start, window_end)
    return {'mode': 'direct', 'cores': cores, 'core_inputs': [cores[index] for index in ordered],
            'chains': chains, 'evidence': evidence}


def assert_frame_count(file, expected, probe):
    """Use MP4 container nb_frames metadata; full decode only if it is absent."""
    stream = next(stream for stream in probe(file)['streams'] if stream['codec_type'] == 'video')
    raw = stream.get('nb_frames')
    if raw is not None and str(raw).isdigit():
        actual, verification = int(raw), 'container-nb_frames'
    else:
        stream = next(stream for stream in probe(file, count_frames=True)['streams'] if stream['codec_type'] == 'video')
        actual, verification = int(stream['nb_read_frames']), 'count_frames'
    if actual != expected:
        raise ValueError(f'画面小片实际帧数错误：{Path(file).name} {actual}/{expected}')
    return actual, verification
