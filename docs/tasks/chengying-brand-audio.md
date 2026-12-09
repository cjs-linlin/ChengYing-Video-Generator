# 成映品牌与音频扩展

2026-12-08，用户选定「成映」及 A 连帧标志，并明确启动代码实施。

## 范围与基线

- 已确认：窗口/侧栏/下方英文品牌统一为成映 / CHENGYING，连帧矢量及 Windows 图标。
- 已确认：配音、音乐音量 0–500%；配音语速 .75–16×，音乐速度 .5–16×；保存、试听、缓存、发布与成片一致。
- 已确认：任务卡片/标题直接打开任务；新建工程标签默认关闭，已有工程原设置保留。
- 暂缓：GitHub 目的仓库待用户指定，不合并、不推送、不覆盖正式包。
- 接续阶段7反馈，复用 `feat/ui-stage7-delivery`，基线 c045434，启动时工作区干净。main 仍为阶段6检查点，未经授权不合并或倒退当前交付。

## 实施与验收

L2 功能迭代，现有 Electron/Vue/Python/FFmpeg 架构不变。开发者实施后安排独立审查。

旧 .75–1.5× TTS 路径及缓存键保持兼容；高倍率先按既有服务能力合成，再分级 atempo 加速并按同一系数调整词时间。每级 atempo 不超过2，音乐同样分级。音量与速度分别设置，默认值不提高。真实样本数作为时长依据。

按范围运行离线单元/媒体测试、构建和自有隐藏隔离窗口检查；真实用户桌面操作本轮未授权。交付独立临时包与独立配置，不覆盖既有任务、原片或正式包。记录实际结果后标记待验收。

## 实施结果（待人工验收）

- 名称统一为成映 / CHENGYING；选定连帧位图参考已重建为单一 SVG 母版，原生 ICO 包含16/24/32/48/64/128/256七档。窗口、侧栏、构建产品名同步替换。数据目录、appId不因换名而搬迁。
- 制作页、素材库及后台统一接受双500%增益和16倍速度；低倍率精细选项保留，高倍率逐整数递增至16。音乐速度已接回工程setter。增益、音乐速度不影响语音缓存键。
- Edge/SiliconFlow旧原生语速范围保留；高倍率用受限原生合成后分级加速。高倍率短词先解码真实样本，补尾供滤镜flush，再裁到目标样本数；词时间按同一系数变化，现有缓存格式和低倍率键不变。
- 素材库音乐试听在后台真实处理速度、增益、淡出与限幅，播放器始终1倍/100%，避免HTML高倍率静音及音量截断。按窗口与请求ID管理取消/释放，替换、离开和关闭清理文件与令牌。WAV走显式长度及Range响应，播放器能识别10秒时长。
- 新工程标签默认关；历史开关保留。任务标题及封面使用原查看权限和inspect入口，独立于删除/文件夹操作。

## 改动文件分组

路径以下均相对 `src/app/`。

| 分组 | 文件 |
| --- | --- |
| 品牌 | `src/assets/chengying-icon.svg`、`src/home/StudioSidebar.vue`、`src/StudioIcon.vue`、`tools/generate-app-icon.cjs`及兼容Python入口、`desktop/assets/icons/video-studio.{png,ico}`、`index.html`、`package.json`、`electron-builder.yml`、`desktop/main.cjs` |
| 界面与默认值 | `src/home/TaskHome.vue`、`src/stages/stage-model.mjs`、`src/stages/StageEditor.vue`、`src/audio-options.mjs`、`src/App.vue`、`src/LibraryConfigFields.vue`、`src/MaterialLibrary.vue` |
| 音频与存储 | `audio_tempo.py`、`tts_provider.py`、`voice_service.py`、`narration_prepare.py`、`stage6_audio.py`、`multistage_media.py`、`media_prototype.py`、`desktop/core/{project-model,narration-service,tts-selection,output-spec,task-service,runtime-locator,library-music-preview}.cjs`、`desktop/material-library.cjs`、`desktop/preload.cjs` |
| 验证 | `tests/stage7-gain.test.cjs`、`tests/library-music-preview.test.cjs`、`tests/test_audio_expansion.py`、`tests/ui-chengying-audio.cjs`、既有边界断言与离线voice fixture；实际截图在 `docs/screenshots/chengying-*` |

## 验证记录

- Vite最终构建成功；现有大chunk提示保留，未新增依赖。
- Node全量 **204/204**：`src/app/tests/.cache/stage7/63057ae4-cc7b-40c8-9efd-58f30b6c4f25/unit-regression-report.json`。最后的变更仅删去已不适用的“旧配置”提示，另经最终打包界面检查及629d81cd-7b82-467a-a10e-50544d63b5e5最终布局运行检查。
- Python全量 **89/89**：`src/app/tests/.cache/stage7/f7846bd9-c75c-44d5-aab4-e00134d74f52/unit-regression-report.json`；追加短词后的音频专项 **4/4** 在正常异步执行环境通过（原全量包含前三项）。
- 隐藏实际Electron完整操作 **6项通过**，退出0，隔离写入审计无错误：`src/app/tests/.cache/stage7/6fa21ed6-5602-4a07-9c24-67cceccca308/chengying-ui-report.json`。覆盖双16倍、双500%、真实任务归档生成、标题进入、音乐试听及保存重开。UI fixture为离线配音，不能代替真实TTS证据。
- 真实冻结后台、真实免费Edge：公开长句1.5倍172800样本，16倍16200样本（比例10.6666667）；单字16倍3240样本；重复请求命中缓存。双500%/音乐16倍的真实成片19440样本、13帧/30fps，尾差0.028333秒，实际音轨RMS0.318。音乐试听在清除系统FFmpeg PATH后仍使用包内工具成功。报告：临时包 `live-media-1c9b3faa-7af6-4858-8a92-6d72bf035826/live-media-report.json`。
- 最终实际 `app.isPackaged=true`、菜单移除、标题成映、隐藏隔离profile、新任务默认标签检查通过并退出0：临时包 `packaged-ui-3a50b8b9-af6e-4b69-9df0-adce3104855b/packaged-ui-report.json`。Windows原生关联图标提取与PE内七档图标资源均核对为连帧。
- 包内desktop/dist等72项文件哈希核对与源码构建一致；EXE SHA256 `b67fee6372ceedb2c87e15f87331357a3aa34d73cbb5c2908d682a5509193d2c`，冻结后台SHA256 `1adde7db856abb574363b0da85476461b34ae0b239280318d44c35d1c99928ff`。
- 独立复审：`/root/chengying_review` 未参与实现。初审发现音乐试听残留，已补生命周期。复审未见阻断；独立生命周期2/2。其Windows沙箱asyncio socketpair受限，音频4/4使用内存同步协程驱动，不能覆盖网络与真实异步；真实异步及Edge依据上方主控正常环境实测。

## 隔离交付

`C:/Users/陈俊森/AppData/Local/Temp/chengying-preview-3408db16-c0b0-4b4a-9578-e7d7680d4174/启动成映.cmd`

配套PowerShell启动器语法检查通过；显式沿用既有manual-stage1-4/26b0855e…隔离profile（只读核对11个任务目录）。不恢复删除项，不覆盖正式包；有旧验收窗口时提示用户先正常关闭，不强制丢稿。本轮只运行自有隐藏实例，未接管或关闭用户窗口，尚未验证人工扬声器听感或安装器/签名/跨机行为。

阶段状态为待人工验收，未提交、合并或推送。

重启补充（2026-12-08）：用户明确授权后，已打开唯一可见「成映」验收窗口（PID27352），原11任务及meta/task哈希保留。首次临时启动器Hidden模式导致只在后台运行，已修为Normal；窗口核对返回成映/句柄2626424，原后台残留仅按已核验PID清理。电脑控制期间用户按Esc时立即停止，新的明确重启指令到达后才恢复。最后截图捕获遇到node_repl continuation失效，未计为新截图验证；窗口存在与唯一性已由Sky返回窗口及进程元数据核实。

## 自检

- [x] 原生窗口壳保留，菜单/ICO/名称已核验。
- [x] 工作区满高、面板等高，少量卡片保持两行常规比例。
- [x] 黄色焦点、主题下拉与选中态已实际查看。
- [x] 表单单列、图标操作与标题点击一致。
- [x] 删除冗余旧倍速提示，反馈不占布局。
- [x] 离线/真实媒体/隐藏运行有证据，手测包及配置隔离。
