# 阶段5局部修复：贴底字幕蒙版与BGM末尾淡出

> **字幕设计合同已被本次复核替换**：用户随后明确要求贴字圆角底框，禁止全宽渐变。当前实现与验收见 [字幕底框、封面与任务快开](ui-stage5-mask-open.md)；下文字幕渐变方案仅保留为历史记录，不再作为实施依据。BGM淡出合同保持有效。

2026-12-02。分支 `feat/ui-stage5-production`，保留本分支已有阶段5成果及未提交内容。本记录对应用户8项局部反馈中的字幕蒙版，以及随后追加的BGM末尾淡出；不进入阶段6同步试听或转场。

## 字幕蒙版合同

明确的 `subtitleMaskStyle` 不再渲染悬空硬边横条，而是从画面底边开始覆盖。设计坐标高度为384，蒙版高度为 `字幕位置留边 + 字号×2.2 + 8`；上缘透明、底边达到设置的不透明度。`low/bottom/raised/higher` 的留边仍为12/25/45/65，不改变字幕位置本身。

CSS和Pillow采用同一组smoothstep停点：0%、10%……100%处的alpha依次为 `0,.028,.104,.216,.352,.5,.648,.784,.896,.972,1`，中间线性插值。纯色使用所选颜色，图片模式先保留图片原始alpha，再乘柔边及设置opacity。图片仍居中填满并裁切。

新预设继续保存现有合法 `mode:'color'`，不扩Node枚举；Python/CSS可把 `gradient` 当作纯色渐变的兼容别名。已生成的历史文件不改写；旧 `subtitleMaskStyle:null` 仍走字幕框兼容分支，不额外生成渐变或悬空横条。重新明确选取“底部蒙版”时应写完整style，不能只打开bool。

共享模块：`src/app/src/subtitle-mask.mjs`。

```js
subtitleMaskPreviewStyle({
  size: 14, position: 'bottom',
  mode: 'color', color: '#000000', opacity: 50,
  imageUrl: '', enabled: true, legacy: false,
})
// 返回贴底overlay CSS；disabled/legacy返回display:none。

bottomSubtitleMaskPreset()
// {
//   subtitleMask:true, subtitlePosition:'bottom',
//   subtitleMaskStyle:{mode:'color',color:'#000000',opacity:50}
// }
```

StageEditor把settings字段映射到此helper；MaterialLibrary把size/position/maskMode/maskColor/maskOpacity及受控图片URL映射到相同helper。主控负责这两处及App的集成，本角色未修改Vue页面或CSS。旧null样式的字幕盒背景由已有文字样式保持。

成片的两个入口均复用 `media_prototype.render_subtitle_mask`，不触及TTS、PCM、累计样本或视频帧计划。

## BGM末尾淡出合同

- 新多段计划读取 `settings.musicFadeOut`；旧媒体入口参数为 `--music-fade-out`。
- 默认1.5秒，范围0–5秒，0表示关闭。实际时长为 `min(配置值,口播时长)`，从 `口播时长−实际时长` 开始。
- 滤镜只接在BGM的原atempo/volume之后，之后才与口播amix；不淡出口播、不裁音频，不改变原musicSpeed兼容行为。
- 报告字段 `bgm_fade_out_seconds` 记录实际淡出秒数，无BGM时为null。
- Node字段白名单及前端设置由主控接线，未增加阶段6实时同步试听。

## 实测证据

新增JS helper测试2/2通过。Python蒙版与原字幕/兼容回归9/9通过。淡出实测1/1通过，运行时同时带过既有阶段5媒体5/5回归。

蒙版真实MP4像素证据根：`src/app/tests/.cache/stage5-mask/6dd42cdc-8339-45d7-b434-45bfbe7746f7`，记录在 `verification.json`。纯色成片同一列灰度从上缘192逐渐到中部133、底部75；测试opacity为60%，理论底部约76.8。相邻像素变化最大不超过5，无硬边。半透明图片成片上缘保持原色，底部RGB为203/148/146，符合图片自身alpha与设置opacity叠乘。

两份蒙版成片均为59376个PCM样本、38帧；尾差0.0296667秒，小于30fps一帧，归档输入与合并口播PCM逐样本一致，渲染没有重新请求Provider。已实际查看抽帧 `actual-media/color/pixel-check.png`，渐变贴底、字幕可读，无悬空黑条。

淡出真实AAC频率证据根：`src/app/tests/.cache/stage5-music-fade/64ff6ae8-1cd2-425f-af04-090e632c11cd`，记录在 `verification.json`。对两个正式入口分别渲染淡出0和1.5秒，用1760Hz BGM及独立口播频率测量末尾幅度；多段入口BGM末尾幅度为原来的7.02%，口播为99.88%；旧入口BGM为14.68%，口播为99.995%。0关闭及短片淡出长度限制均有断言。

并行配音兼容：媒体读取产物时统一调用 `narration_prepare.validate_speech_events(events,text,sampleCount,request)`。Edge保持原词事件完整对齐；第三方逐句合成分支只接受从实际PCM拼接取得的连续句界，不编造词级时间。新增离线门禁测试使用两份实际MP3分别解码再拼接，核对UTF-16跨度、末样本及空raw/words，并拒绝被改写的字符、样本和拆分边界。此测试不代表真实商业Provider联调。

实际命令通过既有runtime locator、runBackend和Windows所属进程树执行，FFmpeg运行使用已授权的提权隔离测试；未安装依赖、未操作桌面、未修改真实素材或人工验收目录。

## 六项桌面自检范围

1. 窗口按钮：不适用，仅媒体层和样式helper，无窗口修改。
2. 底部空白：蒙版底边固定0；真实成片抽帧已核对，不将其冒充桌面布局验收。
3. 等高对齐：不适用，未改页面或卡片结构。
4. 表单对齐：不适用，字段接线由主控集成。
5. 文案降噪：未新增占位提示或说明区。
6. 组件统一：两个预览入口共享同一helper；实际页面截图与交互由主控/独立测试核验。

不自动提交、合并或推送。回滚仅本次媒体蒙版函数、淡出滤镜、helper及对应测试，不覆盖既有阶段5工程或数据。
