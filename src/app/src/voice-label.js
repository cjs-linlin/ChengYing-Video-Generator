const names = {
  Xiaoxiao: '晓晓', Xiaoyi: '晓伊', Yunjian: '云健', Yunxi: '云希',
  Yunxia: '云夏', Yunyang: '云扬', Xiaobei: '晓北', Xiaoni: '晓妮',
  HiuGaai: '晓佳', HiuMaan: '晓曼', WanLung: '云龙',
  HsiaoChen: '晓臻', HsiaoYu: '晓雨', YunJhe: '云哲'
};

export function voiceLabel(voice) {
  const id = typeof voice === 'string' ? voice : voice.id;
  const locale = typeof voice === 'string' ? id.slice(0, 5) : voice.locale || id.slice(0, 5);
  const region = id.startsWith('zh-CN-liaoning') ? '辽宁话' : id.startsWith('zh-CN-shaanxi') ? '陕西话' : ({ 'zh-CN': '普通话', 'zh-HK': '粤语', 'zh-TW': '台湾国语' }[locale] || locale);
  const rawName = id.split('-').at(-1).replace(/Neural$/, '');
  const name = names[rawName] || rawName;
  const gender = typeof voice === 'string' ? '' : voice.gender;
  return [region, name, gender === 'Female' ? '女声' : gender === 'Male' ? '男声' : ''].filter(Boolean).join(' · ');
}
