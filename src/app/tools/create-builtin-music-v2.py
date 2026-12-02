"""Rebuild six original CC0 instrumental loops, loudness-matched for narration.

All notes, envelopes and percussion are synthesized by this repository; no
recording/sample or third-party melody is used. The six new compositions and
recordings are dedicated to CC0-1.0; older v1 tracks are not overwritten.
"""
import hashlib
import importlib.util
import json
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TRACKS = [
    ('科技感 · 星轨脉冲', 'tech-orbit.wav', '科技感', 112, [(57,60,64),(53,57,60),(60,64,67),(55,59,62)], [(0,7,12,7,3,7,12,7),(0,12,7,3,0,7,3,7)], True, True),
    ('科技感 · 清晨信号', 'tech-signal.wav', '科技感', 104, [(62,65,69),(58,62,65),(60,64,67),(57,60,64)], [(0,None,7,12,None,7,3,None),(7,None,12,7,0,None,3,7)], True, False),
    ('口播讲解 · 温柔留白', 'talk-space.wav', '口播讲解', 84, [(60,64,67),(57,60,64),(53,57,60),(55,59,62)], [(4,None,None,7,None,None,2,None),(0,None,7,None,None,4,None,None)], False, False),
    ('口播讲解 · 午后微光', 'talk-glow.wav', '口播讲解', 88, [(65,69,72),(62,65,69),(58,62,65),(60,64,67)], [(0,None,None,4,None,7,None,None),(4,None,7,None,None,2,None,None)], False, False),
    ('动感节奏 · 轻快出发', 'beat-go.wav', '动感节奏', 120, [(60,64,67),(55,59,62),(57,60,64),(53,57,60)], [(0,7,None,4,9,None,7,12),(4,7,12,None,9,7,4,None)], True, True),
    ('动感节奏 · 跃动街角', 'beat-bounce.wav', '动感节奏', 124, [(62,65,69),(57,60,64),(58,62,65),(60,64,67)], [(0,None,7,3,None,12,7,3),(7,3,None,0,7,None,12,7)], True, True),
]

def main():
    import sys
    ffmpeg = sys.argv[1]
    output = ROOT / 'desktop/assets/music'
    spec = importlib.util.spec_from_file_location('builtin_music_v1', ROOT / 'tools/create-builtin-music.py')
    synth = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(synth)
    rows = []
    with tempfile.TemporaryDirectory(prefix='music-v2-', dir=ROOT / 'tests/.cache') as raw:
        synth.OUTPUT = Path(raw)
        for name, file, category, bpm, chords, melody, bright, drums in TRACKS:
            synth.render(file, bpm, chords, melody, bright=bright, drums=drums)
            target = output / file
            subprocess.run([ffmpeg,'-nostdin','-v','error','-y','-i',str(Path(raw)/file),'-af',
                            'loudnorm=I=-20:TP=-2:LRA=7','-ar','44100','-ac','2','-c:a','pcm_s16le',str(target)],check=True)
            # Measure actual integrated LUFS, not a peak/RMS proxy.
            measure = subprocess.run([ffmpeg,'-nostdin','-hide_banner','-i',str(target),'-af',
                                      'loudnorm=I=-20:TP=-2:LRA=7:print_format=json','-f','null','-'],check=True,capture_output=True,text=True)
            data, _ = json.JSONDecoder().raw_decode(measure.stderr[measure.stderr.rfind('{'):])
            if abs(float(data['input_i']) + 20) > 1: raise ValueError('BGM integrated loudness outside -20±1 LUFS')
            rows.append({'name':name,'file':file,'category':category,'license':'CC0-1.0','bpm':bpm,
                         'duration':32*60/bpm,'integratedLUFS':float(data['input_i']),'truePeakDBTP':float(data['input_tp']),
                         'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'volume':.15,'fadeOut':1.5})
    (output/'manifest-v2.json').write_text(json.dumps({'version':2,'license':'CC0-1.0','tracks':rows},ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps(rows,ensure_ascii=False,indent=2))

if __name__=='__main__':main()
