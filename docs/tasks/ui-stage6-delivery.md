# 阶段6交付与验收接续

最新用户验收修订已交付：[固定示例试听](ui-stage6-sample-audition.md)。当前新版窗口为“短视频工作台｜固定示例试听验收”，下文原全稿试听描述是阶段6初交付沿革，声音入口以新修订为准。

日期：2026-12-02。阶段5检查点为`3cf1e2ad2be30c674443e83d26ca63ca86c3c231`，已按授权提交并快进合并main，合并后工作区干净。当前分支`feat/ui-stage6-audio-transitions`；阶段6差异保留供用户验收，不提交、合并、push或覆盖正式包，不进入阶段7。

## 本轮行为

- 制作页增加配音/BGM两路独立音量、配音/音乐单独试听和同步混音试听；调用真实本地混音，使用单一播放器。尚未准备口播时可独听有界音乐，后期调整复用既有逐段配音。
- 六种画面转场按稳定阶段ID选择边界，支持实际预览、请求时长、短段实际时长/退化提示、应用全部一次撤销。画面转场不截短或交叠口播，标签/字幕按统一全局时钟叠加。
- 发布页接通1080p、1440p、2160p及30/60fps，显示实际像素；五种既有比例全部30组合有真实产物证据。成品显示实际帧率。新设置/转场按schema3/project2/timeline2归档与恢复，旧版本保留独立读取规则。
- 沿用V12、格内编辑、主题下拉、顶部Toast、等高面板和无原生滚动条。两路音量使用组件即时更新事件，拖动不会自动发起FFmpeg/TTS。

## 主要文件

| 范围 | 文件 |
| --- | --- |
| 桌面集成 | `src/app/desktop/main.cjs`、`preload.cjs`、`stage-session.cjs`、新增`preview-assets.cjs` |
| 工程/归档/输出 | `desktop/core/project-model.cjs`、`timeline-plan.cjs`、`task-repository.cjs`、`task-service.cjs`、`cover-source.cjs`；新增`output-spec.cjs`、`preview-plan.cjs`、`preview-service.cjs` |
| 媒体 | `src/app/multistage_media.py`；新增`stage6_audio.py`、`stage6_transitions.py` |
| 前端 | `src/App.vue`、`src/StudioIcon.vue`、`src/stages/StageEditor.vue`、`stage-editor.css`、`stage-model.mjs`；新增`ProductionAudioPlayer.vue`、`ProductionTransitions.vue`、`useProductionPreview.mjs`、`output-spec.mjs` |
| 回归/资产来源 | 新增阶段6Node/Python/独立UI与媒体验证脚本，更新旧VM依赖及未来版本fixture；根`.gitattributes`禁止字体来源TXT换行转换，恢复其与原manifest相同的官方字节，未更改许可内容或摘要 |
| 过程与接续 | 双分析、裁决、自检、独立review/test及本文；README、正式计划同步当前状态 |

表中`desktop/`、`src/`简写均以`src/app/`工程根为基准；仓库根只有项目这一处Git边界。

## 验证索引

- [独立实施裁决](ui-stage6-decision.md)：冻结版本、采样/帧量化、转场预算及输入/输出合同。
- [Node开发自检](ui-stage6-node-selftest.md)：版本/取消/缓存和实际Node→Python四段闭环。
- [媒体开发自检](ui-stage6-python-selftest.md)：真实30输出组合、最终18连续转场、全部逐边界标签像素/末字幕/脉冲、VFR/极短段、4K60取消。
- [独立源码审查](ui-stage6-review.md)：包含实测发现后的增量复审，未关闭P1/P2为0。
- [独立真实运行](ui-stage6-test.md)：主链9业务组、兼容/恢复/实际播放4组、全输出独立复解码及四尺寸/DPI定向验证通过；不存在未关闭P1/P2。

真实媒体门槛：4段/3连续边界分别覆盖五动效与30/60；6段混五动效及短段退化；实际输出帧数严格为`ceil(N*F/48000)`，尾差小于等于一帧；试听与正式混音PCM逐字节相同。最大开放4K60编码中取消实测0.547秒、峰值约821MiB、残留子进程0；短片编码证据不代表长片实时性能。

新配音验证使用明确的隔离离线Provider样本，真实Python/FFmpeg与Electron均执行；本轮受控测试未调用线上Edge配音或付费合成，没有把静音测试写成人耳扬声器试听。五款字体/OFL原始字节回归通过。`npm run build`通过；既有大chunk提示仍存在，没有安装依赖或重建冻结后台。

## 人工验收数据

为保留旧窗口可能未保存的编辑，原人工profile及窗口不强制关闭。新profile为当前已保存状态的独立副本，旧8条任务和素材保留，另加1条清晰标明“离线配音”的阶段6四段样例；用户已确认删除的2条样例没有恢复。

新profile：`src/app/tests/.cache/manual-stage1-4/89237f27-9b03-47c6-a02a-b1b65569004e`。正式生产入口`desktop/main.cjs`+最终`dist/index.html`，无后台替身；所有应用路径与归档根在该profile内，默认导出目录为空。新增样例为1080方图/60fps、配音50%/BGM25%、4段3连续转场、249600样本/312帧/尾差0。原生成证据未覆盖，复制后的名称单独标识。

最终生产窗口PID19312，标题“短视频工作台｜阶段6最终验收”，已可见打开并保持运行。新旧隔离profile使用不同目录，原人工数据、原窗口及早先预览窗口均保留，没有强制关闭。ready证据见`evidence/ui-stage6/desktop-ready.json`；只读Win32核对菜单为空、16/32px太阳图标存在，未激活或输入窗口。

截图：[制作与转场](evidence/ui-stage6/editor.png)、[发布输出规格](evidence/ui-stage6/publish.png)、[150%可滚入参数](evidence/ui-stage6/dpi150.png)。最终dist为`index-DHjlnLhR.js` / `index-CK7rUpPy.css`。

## 六项UI自检

- 窗口按钮：保留原生窗口控制和太阳图标，业务按钮另层；最终生产窗口只读核验通过。
- 底部无死白：上方编辑区伸展、时间轴贴底，播放器/进度不另建占位提示横条。
- 卡片/分栏：声音卡与右列顶底齐平，最终精确四种窗口/DPI实测有截图：125%=1229×720、150%=1024×600；滚动视口最小48px，14项参数均可滚入。
- 表单：新增字段沿用统一标签与控件对齐；窄窗内部滚动隐藏原生条，主操作固定。
- 文案：仅保留必要参数、真实状态及短段实际值，异常使用顶部Toast。
- 列表组件：未重做列表，原四列/八项/沉底分页继续复用；新操作复用主题按钮。

待用户验收后再办理阶段6提交合并与阶段7启动。回滚代码基线为3cf1e2a，不删除归档/原片/素材库或修改历史提交。
