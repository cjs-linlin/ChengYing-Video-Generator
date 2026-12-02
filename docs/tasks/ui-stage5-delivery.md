# 阶段5：多阶段制作交付

2026-12-02。业务实施、独立代码审查与独立运行测试已通过，等待用户验收。分支为 `feat/ui-stage5-production`；main仍为 `6314424`。当前改动未提交、未合并、未推送；正式安装包未覆盖，阶段6未启动。

## 可直接验收的桌面

已用正式 `desktop/main.cjs`、当前 `dist/index.html` 与真实后端打开隔离窗口，保持运行。窗口标题为“短视频工作台｜隔离验收 · 阶段1–5”。本次最终启动PID40632，终端会话25448；这是当次观察记录，后续以实际进程为准。

复用原人工测试根 `src/app/tests/.cache/manual-stage1-4/a70c744f-d096-43bc-98dc-1ba93c26ba96`。原有9份任务主记录在新增样例前后SHA-256一致，没有重建资料或重置设置；新增两条真实Edge样例：首页共11项，每页8项。

- `阶段5｜三段真实配音`：初始三段及三平台封面。
- `阶段5｜只改中间口播`：只重配B，A/C复用归档音频。

点击眼睛查看成片，顶部“继续编辑”进入三轨；再次生成会另建任务，保留原归档。也可从首页新增空白任务。当前测试配置保留用户已清空的默认导出目录，导出时可选择。

启动证据：[可见窗口与隔离路径](evidence/ui-stage5-production/visible-desktop.json)。再次启动可从应用根运行现有隔离启动器 `node tests/.cache/open-manual-stage1-4.cjs`；不要重新运行prepare/reseed脚本。普通 `npm start` 使用正式用户配置，不能与隔离启动器混称。

## 本次落地

- 稳定阶段ID与垂直绑定三轨；格内标签/口播Enter或失焦保存、IME确认不误提交、Esc取消。点击视频直接定位预览，支持替换、仅视频引用复制粘贴、空槽复用及不劫持文字的快捷键事件。
- 阶段增删、真实口播句界拆分、50步核心撤销重做；标签只填字，位置全局固定。六段内自适应，更多段隐藏原生滚动条并提供横滑入口。
- Edge逐段准备、48kHz单声道PCM缓存、单段失败重试、内容失效和迟到请求保护。实际试听与最终制作使用同一份PCM；标签、源片段、排序与非语音参数不重刷配音。
- 时长、画面倍率与后续时间线来自真实样本；0.5×–2.5×之外提示，不夹值。累计样本、累计帧边界与一次AAC编码消除原有补时尾差，末词/字幕保留。
- schema2独立保存每段原片、实际配音/事件/manifest、工程及配置快照。旧任务只读取适配，未知版本保留只读与已有产物导出。原片只异步复制，取消与退出清理保持阶段4保护。
- 多源封面显式绑定阶段与原片；删除或替换已选封面源时要求重选，避免静默换源。设置、素材库列表及V12主题沿用已验收版本，阶段入口可直接到对应素材分区。
- 视频轨保留原有AVI等格式的自动兼容预览；仅转换播放副本，制作与归档仍用原片。转换中套模板可继续接收同源结果，换草稿或替换素材时拒绝旧结果。

## 文件与架构

详细文件、修改前后摘要和最终构建摘要见 [ui-stage5-files.json](ui-stage5-files.json)，比较基准是开工前已验收UI快照，不把全部HEAD差异冒充本次修改。

| 范围 | 主要文件（应用根相对路径） |
| --- | --- |
| 三轨界面/历史 | `src/stages/StageEditor.vue`、`StageInlineEdit.vue`、`useStageDraft.mjs`、`stage-model.mjs`、`stage-editor.css` |
| 桌面接线/授权 | `src/App.vue`、`desktop/main.cjs`、`desktop/preload.cjs`、`desktop/stage-session.cjs`；`ArchiveProgress.vue`与素材库初始分区参数 |
| 核心与归档 | `desktop/core/project-model.cjs`、`narration-service.cjs`、`timeline-plan.cjs`、`task-service.cjs`、`task-repository.cjs`、`cover-source.cjs` |
| 真实媒体 | `narration_prepare.py`、`multistage_media.py`、`subtitle_timing.py`、`platform_assets.py`、`backend_entry.py`、`runtime-locator.cjs` |
| 测试 | 新阶段5模型、缓存、归档、媒体、UI/独立UI及真实业务脚本；旧IPC替身与流式哈希竞态注入适配 |

## 验证结果

- Node全套130项：129通过、0失败，1项历史golden因未指定路径跳过；随后指定原golden样本，定向1/1通过，12份原始文件摘要不变。最后补配音进度终态及兼容预览竞态回归，实际App VM 11/11通过（7旧+4新）。合计134个独立用例已覆盖。[原始TAP](evidence/ui-stage5-production/node-suite.tap)。
- 新Python媒体用例9/9，受影响旧字幕/封面/Provider22/22；runtime/runner11项属于Node回归，不重复计数。独立审查另实际验证中英文、数字、emoji及UTF-16跨度。
- 独立桌面主链11组、最终定向3组、15组布局通过，另补复制期间退出通过。覆盖格内编辑、真实播放时钟、C单段重试/只改B、剪贴板事件、改单/删段迟到、拆分历史、清缓存后归档音频复用、两类未来记录只读导出、32MiB复制取消/退出。自有进程正常退出，隔离审计无越界写入或渲染错误。[独立测试报告](ui-stage5-independent-test.md)。
- 独立代码审查发现7项P2，已逐项修复并复核；最终无未解决P1/P2。实际看图后修正字幕被播放控件遮挡、轨名折行及六段窄窗倍率下缘裁切，最终定向实测无遗留P3。[代码审查](ui-stage5-review.md)。
- 最终构建另实跑AVI兼容预览2组：原生MediaError4后自动转MP4并正常播放，实际生成成品与三份封面，归档/render-plan仍读取原AVI且源摘要不变。模板/换草稿/换源迟到竞态由实际App VM覆盖。[AVI实测原始记录](evidence/ui-stage5-production/independent-avi-preview.json)。

真实Edge与离线UI夹具分别记录，不混称：

| 真实业务轮次 | PCM样本 | 实测帧数 | 视频与PCM尾差 | 三平台封面 |
| --- | ---: | ---: | ---: | ---: |
| 原始三段 | 1,037,952 | 649 | 9.333ms | 3/3 |
| 只改B | 1,140,480 | 713 | 6.667ms | 3/3 |

初始三段已实际在线Edge准备；正式制作读取这三份音频，渲染新增TTS为0。第二轮仅B新增一次真实请求，A/C由第一任务safeFile校验复用，内容键与PCM摘要不变。两轮均真实生成schema2任务、三平台封面，源视频摘要不变。独立测试者实际检查原始音频及逐段摘要、视频帧数、开始/边界/末帧和字幕中点图像。[真实业务证据](evidence/ui-stage5-production/real-edge-task-verification.json)、[独立媒体核验](evidence/ui-stage5-production/independent-real-verification.json)。

自动化Electron为隐藏静音测试窗口，未声称听过系统扬声器；实际可见验收窗口使用真实后端，听感由用户直接复核。没有制作安装包，未进入阶段6转场/BGM同步试听或CLI/Skill开发。

## 实际截图

- [三阶段实机界面](evidence/ui-stage5-production/three-stages.png)
- [最终六阶段最小窗口](evidence/ui-stage5-production/six-stages-minimum.png)
- [最终字幕与独立播放控件](evidence/ui-stage5-production/narration-ready.png)
- [生成后的成品](evidence/ui-stage5-production/product.png)

## 桌面自检

- [x] 窗口按钮：真实Windows窗口壳保留三键，业务工具栏独立。
- [x] 底部无死白：编辑区满高、时间轴沉底；3/6/7段和缩放检查通过，无原生编辑滚动条。
- [x] 卡片/分栏等高：预览与配置列顶底齐平，canvas与播放底栏分离。
- [x] 表单单列对齐：键值控件等宽，标签/口播格内编辑，六段窄窗倍率完整。
- [x] 废话已清理：延续顶部2.5秒Toast，不占布局；必要单段错误与异步复制状态保留。
- [x] 列表组件统一：首页/素材库复用已验收组件、常规卡片比例与沉底分页。

验收前保持当前分支，不提交、合并、推送，也不自动进入阶段6。
