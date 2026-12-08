import asyncio
import contextlib
import copy
import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import narration_prepare as narration
import tts_provider as tts
import voice_service


class UpgradeTests(unittest.TestCase):
    def test_edge_chinese_dialect_list_and_pitch_are_real_provider_options(self):
        voices = [{'ShortName': voice, 'Gender': 'Female', 'Locale': locale} for voice, locale in
                  [('zh-CN-liaoning-XiaobeiNeural','zh-CN-liaoning'), ('wuu-CN-XiaotongNeural','wuu-CN'),
                   ('yue-CN-XiaoMinNeural','yue-CN'), ('en-US-TestNeural','en-US')]]
        with patch.object(tts.edge_tts,'list_voices',new=AsyncMock(return_value=voices)):
            self.assertEqual(len(asyncio.run(tts.EdgeProvider().list_voices())),3)
        class Stream:
            async def stream(self):
                yield {'type':'audio','data':b'fixture'}
        with tempfile.TemporaryDirectory() as folder, patch.object(tts.edge_tts,'Communicate',return_value=Stream()) as communicate:
            asyncio.run(tts.get_provider('edge',config={'pitch':-10}).synthesize('你好','zh-HK-HiuMaanNeural',1,Path(folder)/'audio.mp3',False))
            self.assertEqual(communicate.call_args.kwargs,{'rate':'+0%','pitch':'-10Hz'})
        for pitch in (True,11,-11,.5):
            with self.assertRaises((ValueError,tts.ProviderUnavailable)):
                tts.get_provider('edge',config={'pitch':pitch})

    def test_sentence_pcm_events_are_strict_and_do_not_invent_words(self):
        text='😀你好。再见！'
        events={'version':1,'sampleRate':48000,'sampleCount':200,'text':text,'timingSource':'sentence-synthesis',
                'rawEvents':[],'words':[],
                'sentences':[{'text':'😀你好。','charStart':0,'charEnd':5,'startSample':0,'endSample':90},
                             {'text':'再见！','charStart':5,'charEnd':8,'startSample':90,'endSample':200}],
                'cues':[{'text':'😀你好。','startSample':0,'endSample':90},{'text':'再见！','startSample':90,'endSample':200}],
                'splitPoints':[{'charIndex':5,'sample':90}]}
        self.assertIs(narration.validate_speech_events(events,text,200,{'provider':'siliconflow'}),events)
        mutations=[lambda e:e.update(version=True),lambda e:e['cues'][0].update(startSample=False),
                   lambda e:e['sentences'][1].update(startSample=91),lambda e:e['splitPoints'][0].update(sample=90.0),
                   lambda e:e['sentences'][0].update(charEnd=4),lambda e:e.update(words=[{'text':'伪词界'}])]
        for mutation in mutations:
            value=copy.deepcopy(events);mutation(value)
            with self.assertRaises(ValueError):narration.validate_speech_events(value,text,200)
        with self.assertRaises(ValueError):narration.validate_speech_events(events,text,200,{'provider':'edge'})

    def test_stdin_preview_credentials_never_enter_argv_or_stdout(self):
        class Provider(tts.TtsProvider):
            id='siliconflow'
            async def synthesize(self,text,voice,rate,output_path,need_timings=True):
                self.actual=(text,voice,rate,need_timings)
                Path(output_path).write_bytes(b'private fixture')
                return tts.SynthesisResult(Path(output_path),[])
        provider=Provider();secret='CANARY-STDIN-SECRET'
        payload={'version':1,'provider':'siliconflow','voice':'alex','rate':1,'model':'FunAudioLLM/CosyVoice2-0.5B',
                 'providerConfig':{'baseUrl':'https://api.siliconflow.cn/v1'},'credentials':{'apiKey':secret}}
        with tempfile.TemporaryDirectory() as folder:
            argv=['voice_service.py','preview','--stdin','--output',str(Path(folder)/'preview.mp3')]
            stdout=io.StringIO()
            stdin=io.TextIOWrapper(io.BytesIO(json.dumps(payload).encode('utf-8')),encoding='utf-8')
            with patch.object(sys,'argv',argv),patch.object(sys,'stdin',stdin),patch.object(voice_service,'get_provider',return_value=provider) as factory,contextlib.redirect_stdout(stdout):
                asyncio.run(voice_service.main())
            self.assertFalse(provider.actual[-1]);self.assertNotIn(secret,str(argv)+stdout.getvalue())
            self.assertEqual(factory.call_args.kwargs['credentials']['apiKey'],secret)


if __name__ == '__main__':
    unittest.main()
