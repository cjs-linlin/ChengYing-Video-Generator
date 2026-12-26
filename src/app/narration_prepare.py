"""Prepare one immutable speech artifact. Cache and request ownership stay in Node."""
import argparse
import asyncio
import hashlib
import json
import re
import subprocess
import sys
import wave
from pathlib import Path

from runtime_tools import tool_path
from subtitle_timing import prepare_events, utf16_index
from tts_provider import get_provider
from performance_timing import measure, timed_run


def file_fact(file):
    digest = hashlib.sha256()
    with Path(file).open('rb') as stream:
        for block in iter(lambda: stream.read(512 * 1024), b''):
            digest.update(block)
    return {'size': Path(file).stat().st_size, 'sha256': digest.hexdigest()}


def read_pcm(file):
    with wave.open(str(file), 'rb') as audio:
        if (audio.getframerate(), audio.getnchannels(), audio.getsampwidth(), audio.getcomptype()) != (48000, 1, 2, 'NONE'):
            raise ValueError('配音必须是48kHz单声道PCM16')
        count = audio.getnframes()
        actual = 0
        while block := audio.readframes(262144):
            actual += len(block) // 2
        if count <= 0 or count != actual or count > 2**53 - 1:
            raise ValueError('配音WAV有效样本数无效或文件截断')
        return count


def validate_request(payload):
    if not isinstance(payload, dict) or payload.get('version') != 1 or not re.fullmatch(r'[0-9a-f]{64}', str(payload.get('key', ''))):
        raise ValueError('配音准备请求版本或内容键无效')
    request = payload.get('request')
    fields = ('version', 'provider', 'providerVersion', 'text', 'voice', 'ratePercent', 'sampleRate', 'channels', 'sampleFormat', 'eventVersion')
    if isinstance(request, dict) and request.get('provider') == 'siliconflow':
        fields += ('connectionId', 'connectionRevision', 'model')
    elif isinstance(request, dict) and 'pitchHz' in request:
        fields += ('pitchHz',)
    if not isinstance(request, dict) or set(request) != set(fields):
        raise ValueError('配音准备参数无效')
    canonical = {key: request[key] for key in fields}
    if hashlib.sha256(json.dumps(canonical, ensure_ascii=False, separators=(',', ':')).encode('utf-8')).hexdigest() != payload['key']:
        raise ValueError('配音准备参数与内容键不匹配')
    if any(type(request[key]) is not int or request[key] != expected for key, expected in
           [('version', 1), ('providerVersion', 1), ('sampleRate', 48000), ('channels', 1), ('eventVersion', 1)]):
        raise ValueError('配音准备格式版本无效')
    if request['provider'] not in ('edge', 'siliconflow') or request['sampleFormat'] != 's16le':
        raise ValueError('配音服务未接入或音频格式不支持')
    text = request['text']
    if not isinstance(text, str) or text != text.replace('\r\n', '\n').strip() or not text or len(text.encode('utf-16-le')) // 2 > 30000:
        raise ValueError('口播稿为空、未规范化或超过30000字')
    if (not isinstance(request['voice'], str) or not request['voice'].strip() or len(request['voice']) > 200
            or re.search(r'[\x00-\x1f\x7f-\x9f]', request['voice'])
            or request['provider'] == 'edge' and not re.fullmatch(r'(?:zh|wuu|yue)-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*Neural', request['voice'])):
        raise ValueError('配音音色无效')
    if 'pitchHz' in request and (type(request['pitchHz']) is not int or not -10 <= request['pitchHz'] <= 10 or request['pitchHz'] == 0):
        raise ValueError('配音音调无效')
    if request['provider'] == 'siliconflow':
        if (not re.fullmatch(r'[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}', str(request['connectionId']))
                or type(request['connectionRevision']) is not int or not 1 <= request['connectionRevision'] <= 2**53 - 1
                or not isinstance(request['model'], str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._/-]{0,199}', request['model']) or '..' in request['model']):
            raise ValueError('配音连接或模型无效')
    if type(request['ratePercent']) is not int or not -25 <= request['ratePercent'] <= 1500:
        raise ValueError('配音语速无效')
    return canonical


def sentence_parts(text):
    parts, cursor = [], 0
    for match in re.finditer(r'[。！？!?；;\n]+[”’"\'）)》]*\s*', text):
        end = match.end()
        parts.append(text[cursor:end])
        cursor = end
    if cursor < len(text):
        parts.append(text[cursor:])
    return parts


def validate_speech_events(events, text, sample_count, request=None):
    """Shared archive/render validation; sentence boundaries are measured PCM joins."""
    if not isinstance(events, dict) or not isinstance(text, str) or type(sample_count) is not int or not 0 < sample_count <= 2**53 - 1:
        raise ValueError('配音事件无效')
    if events.get('timingSource') != 'sentence-synthesis':
        if request and request.get('provider') == 'siliconflow':
            raise ValueError('第三方配音缺少真实句级时间信息')
        if events != prepare_events(text, events.get('rawEvents'), sample_count):
            raise ValueError('配音事件与原始词时间不一致')
        return events
    if request and request.get('provider') != 'siliconflow':
        raise ValueError('配音时间信息与服务不一致')
    if (any(type(events.get(key)) is not int for key in ('version','sampleRate','sampleCount'))
            or events.get('version') != 1 or events.get('sampleRate') != 48000 or events.get('sampleCount') != sample_count
            or events.get('text') != text or events.get('rawEvents') != [] or events.get('words') != []
            or not isinstance(events.get('sentences'), list) or not events['sentences']):
        raise ValueError('真实句级配音事件无效')
    char_cursor = sample_cursor = 0
    cues, splits = [], []
    parts = sentence_parts(text)
    if len(parts) != len(events['sentences']):
        raise ValueError('真实句级配音与原稿句数不一致')
    for index, (part, sentence) in enumerate(zip(parts, events['sentences'])):
        if not isinstance(sentence, dict) or set(sentence) != {'text','charStart','charEnd','startSample','endSample'}:
            raise ValueError('真实句级配音跨度无效')
        char_end = char_cursor + utf16_index(part, len(part))
        if (sentence['text'] != part or not part.strip()
                or any(type(sentence[key]) is not int for key in ('charStart','charEnd','startSample','endSample'))
                or sentence['charStart'] != char_cursor or sentence['charEnd'] != char_end
                or sentence['startSample'] != sample_cursor or not sample_cursor < sentence['endSample'] <= sample_count):
            raise ValueError('真实句级配音文字或PCM样本不连续')
        char_cursor, sample_cursor = char_end, sentence['endSample']
        cues.append({key:sentence[key] for key in ('text','startSample','endSample')})
        if index + 1 < len(parts):
            splits.append({'charIndex':char_cursor,'sample':sample_cursor})
    if sample_cursor != sample_count or events.get('cues') != cues or events.get('splitPoints') != splits:
        raise ValueError('真实句级配音边界未完整覆盖音频')
    for cue in events['cues']:
        if type(cue.get('startSample')) is not int or type(cue.get('endSample')) is not int:
            raise ValueError('真实句级字幕样本必须为整数')
    for point in events['splitPoints']:
        if type(point.get('charIndex')) is not int or type(point.get('sample')) is not int:
            raise ValueError('真实句界样本必须为整数')
    return events


def decode_mp3(raw, pcm):
    timed_run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-i', str(raw), '-map', '0:a:0',
                    '-vn', '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', str(pcm)], check=True, capture_output=True)
    return read_pcm(pcm)


async def prepare_sentences(request, provider, output):
    sentences, char_cursor, sample_cursor = [], 0, 0
    # Retain every decoded sentence sample, including natural pauses and decoder output.
    with wave.open(str(output / 'voice.wav'), 'wb') as combined:
        combined.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
        for index, part in enumerate(sentence_parts(request['text'])):
            raw, pcm = output / f'.sentence-{index}.mp3', output / f'.sentence-{index}.wav'
            await asyncio.wait_for(provider.synthesize(part, request['voice'], 1 + request['ratePercent'] / 100, raw, need_timings=False), timeout=90)
            count = decode_mp3(raw, pcm)
            with wave.open(str(pcm), 'rb') as segment:
                while block := segment.readframes(262144):
                    combined.writeframesraw(block)
            char_end = char_cursor + utf16_index(part, len(part))
            sentences.append({'text':part,'charStart':char_cursor,'charEnd':char_end,'startSample':sample_cursor,'endSample':sample_cursor+count})
            char_cursor, sample_cursor = char_end, sample_cursor + count
            raw.unlink(); pcm.unlink()
    # Compatibility raw role is one encoded copy; voice.wav remains the authoritative PCM.
    subprocess.run([tool_path('ffmpeg'), '-nostdin', '-v', 'error', '-i', str(output / 'voice.wav'),
                    '-c:a', 'libmp3lame', str(output / 'raw.mp3')], check=True, capture_output=True)
    events = {'version':1,'sampleRate':48000,'sampleCount':sample_cursor,'text':request['text'],
              'timingSource':'sentence-synthesis','rawEvents':[],'words':[],'sentences':sentences,
              'cues':[{key:sentence[key] for key in ('text','startSample','endSample')} for sentence in sentences],
              'splitPoints':[{'charIndex':sentence['charEnd'],'sample':sentence['endSample']} for sentence in sentences[:-1]]}
    return validate_speech_events(events, request['text'], sample_cursor, request)


@measure('tts.artifact')
async def prepare(payload, output):
    request = validate_request(payload)
    output = Path(output).absolute()
    if output.exists():
        if not output.is_dir() or output.is_symlink() or any(output.iterdir()):
            raise ValueError('配音准备目录必须是本次空目录')
    else:
        output.mkdir(parents=True)
    print('正在准备本段真实配音…', file=sys.stderr, flush=True)
    raw = output / 'raw.mp3'
    pcm = output / 'voice.wav'
    if request['provider'] == 'siliconflow':
        private = payload.get('providerConfig')
        if not isinstance(private, dict) or set(private) != {'baseUrl'}:
            raise ValueError('配音服务连接未就绪')
        provider = get_provider('siliconflow', config={**private,'model':request['model']}, credentials=payload.get('credentials'))
        events = await prepare_sentences(request, provider, output)
        count = read_pcm(pcm)
    else:
        provider = get_provider('edge', config={'pitch':request['pitchHz']}) if request.get('pitchHz') else get_provider('edge')
        synthesis = await asyncio.wait_for(provider.synthesize(request['text'], request['voice'], 1 + request['ratePercent'] / 100, raw, need_timings=True), timeout=90)
        if Path(synthesis.audio_path).resolve() != raw.resolve() or not raw.is_file() or not raw.stat().st_size:
            raise ValueError('配音服务未返回有效音频')
        count = decode_mp3(raw, pcm)
        events = prepare_events(request['text'], synthesis.events, count)
    (output / 'events.json').write_text(json.dumps(events, ensure_ascii=False, indent=2), encoding='utf-8')
    manifest = {'version': 1, 'key': payload['key'], 'request': request, 'sampleRate': 48000, 'channels': 1,
                'sampleFormat': 's16le', 'sampleCount': count,
                'files': {role: file_fact(output / name) for role, name in
                          [('raw', 'raw.mp3'), ('pcm', 'voice.wav'), ('events', 'events.json')]}}
    (output / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    return manifest


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    # Electron writes UTF-8 bytes; frozen Windows stdin may use an ANSI codec.
    payload = json.loads(sys.stdin.buffer.read().decode('utf-8'))
    print(json.dumps(asyncio.run(prepare(payload, args.output)), ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(f'配音准备失败：{error}', file=sys.stderr)
        sys.exit(1)
