const names = {
  Xiaoxiao: '晓晓', Xiaoyi: '晓伊', Yunjian: '云健', Yunxi: '云希',
  Yunxia: '云夏', Yunyang: '云扬', Xiaobei: '晓北', Xiaoni: '晓妮',
  HiuGaai: '晓佳', HiuMaan: '晓曼', WanLung: '云龙',
  HsiaoChen: '晓臻', HsiaoYu: '晓雨', YunJhe: '云哲'
};

export const siliconModels = [
  { id:'FunAudioLLM/CosyVoice2-0.5B', name:'CosyVoice 2（默认）' },
  { id:'fishaudio/fish-speech-1.5', name:'FishSpeech 1.5' },
];
export const siliconVoices = [
  {id:'alex',name:'Alex · 沉稳男声'}, {id:'benjamin',name:'Benjamin · 低沉男声'},
  {id:'charles',name:'Charles · 磁性男声'}, {id:'david',name:'David · 欢快男声'},
  {id:'anna',name:'Anna · 沉稳女声'}, {id:'bella',name:'Bella · 热情女声'},
  {id:'claire',name:'Claire · 温柔女声'}, {id:'diana',name:'Diana · 欢快女声'},
];

export function voiceLabel(voice) {
  const id = typeof voice === 'string' ? voice : voice?.id || '';
  const preset = siliconVoices.find(item => item.id === id || id.endsWith(':' + item.id));
  if (preset) return preset.name;
  if (!/^(?:zh|wuu|yue)-/.test(id)) return id;
  const locale = typeof voice === 'string' ? id.slice(0, 5) : voice?.locale || id.slice(0, 5);
  const dialects = {liaoning:'辽宁话',shaanxi:'陕西话',henan:'河南话',shandong:'山东话',sichuan:'四川话',tianjin:'天津话',guangxi:'广西话',shanxi:'山西话',hubei:'湖北话',hebei:'河北话',gansu:'甘肃话',anhui:'安徽话'};
  const dialect = Object.keys(dialects).find(key => id.startsWith('zh-CN-' + key + '-'));
  const region = dialect ? dialects[dialect] : id.startsWith('wuu-') ? '吴语' : id.startsWith('yue-') ? '粤语' : ({ 'zh-CN': '普通话', 'zh-HK': '粤语', 'zh-TW': '台湾国语' }[locale] || locale);
  const rawName = id.split('-').at(-1).replace(/Neural$/, '');
  const name = names[rawName] || rawName;
  const gender = typeof voice === 'string' ? '' : voice.gender;
  return [region, name, gender === 'Female' ? '女声' : gender === 'Male' ? '男声' : ''].filter(Boolean).join(' · ');
}
