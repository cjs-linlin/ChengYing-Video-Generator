// Settings use the same validation as user-created configurations.
const presets = [
  { type: 'voice', name: '晓晓女声 · 标准口播', settings: { voice: 'zh-CN-XiaoxiaoNeural', rate: 1 } },
  { type: 'voice', name: '云希男声 · 标准讲解', settings: { voice: 'zh-CN-YunxiNeural', rate: 1 } },
  { type: 'voice', name: '晓伊女声 · 轻快口播', settings: { voice: 'zh-CN-XiaoyiNeural', rate: 1.1 } },
  { type: 'voice', name: '云扬男声 · 从容播报', settings: { voice: 'zh-CN-YunyangNeural', rate: 0.95 } },
  { type: 'subtitle', name: '白字黑底 · 清晰字幕', settings: {} },
  { type: 'subtitle', name: '醒目黄字 · 大号字幕', settings: { size: 20, color: 'yellow', maskOpacity: 65 } },
  { type: 'subtitle', name: '简洁白字 · 无底色', settings: { size: 17, maskEnabled: false } },
  { type: 'subtitle', name: '不显示字幕', settings: { enabled: false } },
  { type: 'music', name: '无背景音乐', settings: {} },
  { type: 'music', name: '轻快律动 · 轻配乐', musicFile: 'light-groove.wav', settings: { enabled: true, volume: 0.1 } },
  { type: 'music', name: '温暖叙事 · 轻配乐', musicFile: 'warm-story.wav', settings: { enabled: true, volume: 0.08 } },
  { type: 'music', name: '科技脉冲 · 轻配乐', musicFile: 'tech-pulse.wav', settings: { enabled: true, volume: 0.08 } },
  { type: 'cover', name: '底部深色渐变 · 清晰标题', settings: { maskMode: 'bottom-gradient', maskColor: '#000000', titleWeight: 'bold' } },
  { type: 'cover', name: '原片白字 · 醒目标题', settings: { maskOpacity: 0, titleColor: '#FFFFFF', titleWeight: 'bold', titleEffect: 'shadow' } },
  { type: 'cover', name: '资讯风格 · 左对齐标题', settings: { titlePosition: 'top', titleAlign: 'left', titleWeight: 'bold', maskOpacity: 75 } },
  { type: 'cover', name: '活力渐变 · 居中标题', settings: { titleColor: '#E07832', titleWeight: 'bold', titleEffect: 'gradient', maskOpacity: 70 } }
];
module.exports = { presets };
