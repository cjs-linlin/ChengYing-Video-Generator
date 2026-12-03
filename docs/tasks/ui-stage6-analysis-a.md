# 阶段 6 独立分析 A

- 角色：独立分析 A；任务 UI-06-01 / UI-06-02 / UI-06-03。
- 日期：2026-12-02。依据主控提供的授权，本轮已接受阶段 5，主控负责保存检查点、合并后另开阶段 6 分支。项目 AGENTS 中“待确认/阶段 6 未授权”属于旧沿革，不据此重复询问。
- 基线：读取阶段 5 已验收源码；分析开始时输入为 6314424 加阶段 5 修改。交稿前主控已确认保存并合并为 3cf1e2a，干净 main 后建立 feat/ui-stage6-audio-transitions；已读取正式 docs/tasks/ui-stage6-brief.md，与本分析范围一致。本角色不提交、合并、推送或改变分支。
- 权限：只读正式代码；只写本文件。没有查看同组分析，没有运行应用、控制桌面、联网、安装依赖或请求 TTS。
- 已读规则：工作空间 AGENTS、项目 AGENTS、software-development/SKILL.md、roles/analyst.md、workflows/multi-agent.md、templates/analysis-result.md。

## 结论

阶段 5 的“48kHz 原始口播样本顺序拼接 + 累计样本量化画面帧 + 独立字幕事件”应完整保留。阶段 6 推荐新增统一、可取消的本地混音预览服务，以及由 Node 计算的整数帧转场计划。转场只加工视频，不把已经带口播的成片拿去 xfade，不对口播跨段重叠、裁剪或变速。

建议优先采用“普通画面区间 + 单边界转场小片 + 精确拼接”的执行方式：每个边界只开两个视频输入；预览与正式输出调用同一转场执行器。它比将多段累积 xfade 写成一张大滤镜图更容易证明没有边界误差累积，也更适合后续 4K/60 的内存控制。累积 xfade 加首尾缓冲是可行备选，但必须逐边界证明没有偏移，不能只在末尾补帧后看总长。

新参数只进入工程/任务制作设置，不扩充素材库的五项成套模板合同，不改变其 version=2。建议新阶段 6 任务使用 meta schemaVersion=3、timeline.version=2，工程 project.version 可保留 1（已有可选 transition 字段），旧 schema1/schema2/task.json 继续按原规则读取。新任务版本必须让旧程序识别为未来版本只读，避免 60fps 或转场任务被旧程序误判成损坏、或重新按 30fps 生成。

## 已知事实与现场证据

| 证据 | 当前行为及影响 |
| --- | --- |
| desktop/core/timeline-plan.cjs:3–30 | 明确拒绝非 30fps；每段样本累计、内部边界 nearest、最终 ceil；音频 key/样本数/字幕 cue 均有校验；量化为零帧的阶段拒绝生成。必须参数化 fps，不能改为各段分别 round 时长再相加。 |
| desktop/core/project-model.cjs:9–33 | project.version 只认 1；transition 目前只是 JSON 克隆透传，没有模式/时长白名单。splitStage 已把左侧 transition 改为字符串 none，提示该字段原本是“本段出边界”的语义。 |
| desktop/core/project-model.cjs:39–53 与 narration-service.cjs | 配音 key 只由稿件、厂商/音色/语速/音调、连接版本和 PCM/事件合同组成，缓存完整校验文件 hash 与真实 WAV 样本数。两路音量、BGM、输出 fps、转场都不应进入这个 key。 |
| desktop/stage-session.cjs | 源 token 绑定 owner 与 draftEpoch；配音具有 stageId/speechRevision/requestId 迟到响应隔离；恢复时从归档重新授权源、采用归档配音。可复用此授权及失效机制。当前 sync 仅跟踪语音配置，不能直接把它当作完整混音修订。 |
| desktop/core/task-service.cjs:20、349–385 | 设置白名单没有 voiceVolume/输出分辨率/fps；buildTimeline 调用未传 fps；render plan 强制 fps=30；回报校验尾差写死 1/30。媒体回报 sanitizer 也必须扩充有效转场、增益和输出证据。 |
| desktop/core/task-repository.cjs:66–99 | schemaVersion 最大 2；schema2 要求 project.version=1，重建 timeline 时强制默认 30fps，saved.timeline.version=1/fps=30。仅修改媒体层会造成新任务无法再次打开。 |
| multistage_media.py | 全局 FPS=30，尺寸使用 media_prototype.VIDEO_RESOLUTIONS；逐段输出纯视频固定帧数，再拼接独立 voice.wav；音乐已有 loop、atempo、音量和尾淡出；最终没有 shortest 裁音频，并解码 AAC 检查尾部覆盖。此底座应保留。当前标签提前烘进各段，转场接入后须将标签合成移到转场之后。 |
| src/stages/StageEditor.vue、stage-model.mjs、useStageDraft.mjs | 当前是真实本段口播播放、按音频时钟同步原片，以及逐段 ended 再切下一段的连续试听；这不等于一份无缝全稿混音。历史只存 project 与 selection，适合将出边界 transition 纳入同一次撤销。 |
| src/App.vue | narrationFingerprint 只含 text/voice/rate/tts，已经符合调音量不重 TTS。stageSettings 暂只透出 music/volume，musicSpeed 与 musicFadeOut 在另处持有。新增预览不能漏掉旧 speed 或淡出。旧隐藏的 advanced BGM audio 不应被误当作本次同步试听实现。 |
| design/stage-editor-v4.md、stage-editor-v3.md | 已有设计方向：两独立声源喇叭、一个同步试听、两路音量、六转场、边界选择/预览/应用全部；当前阶段 5 真正界面为后续基线。新界面不恢复音乐倍速控件。 |
| media_prototype.py:25 | 当前 1080 档精确尺寸为 9:16=1080×1920、16:9=1920×1080、4:3=1440×1080、1:1=1080×1080、3:4=1080×1440。 |
| docs/tasks/ui-v12-transition-poc.json | 旧 PoC：3 段/2 边界、320×180@30、4 秒、0.4 秒转场。五种动效只有 119 帧，音频 4 秒、画面 3.966667 秒；旧 allPassed=true 不能作为本阶段合格证据。 |
| tests/.cache/ui-v12-planning/transition-poc.cjs（项目根旧 tests 下） | 已实际读取；它使用每边界前后各克隆 0.2 秒抵消 xfade 重叠，未对输出强制精确总帧数；不满足 4 段/3 连续边界，也没有字幕/尾词验证。该脚本不在 src/app/tests/.cache 同名路径。 |
| tests/helpers/electron-ui-harness.cjs | 已有隐藏、静音、自有 Electron 子进程与专属数据根、写入边界检查和截图支持，可以无桌面接管完成真实 UI 验证。不得复用人工验收 profile 作自动化写入目标。 |

本次执行了两项不写文件的 Node 检查：

1. 用 6 段真实当前模型构造累计样本计划；现有 normalizeProject 接受 mode=unrecognized 的 transition，buildTimeline({fps:60}) 报“本阶段仅支持30fps输出”。30fps 累计 245264 样本、154 帧、尾差 0.0236667 秒，内部帧边界 21/48/79/86/116。
2. 验证在同一 narration 请求增加 voiceVolume、BGM volume、outputFps、outputResolution 后 narrationKey 不变。另用下述建议公式独立核对 30/60fps 帧预算（含一帧/两帧短段）：普通区间帧数与转场帧数之和严格等于 ceil(totalSamples*fps/48000)，普通区间均非负。此项只证明数学预算，不代表建议执行器已实现或渲染通过。

## UI-06-01：统一混音与试听

### 数据合同与接口边界

建议制作设置保留旧 volume 作为 BGM 增益（范围 0–0.5，默认 .15），新增 voiceVolume（0–1，默认 1），继续读取 musicSpeed（.5–4，旧值原样）及 musicFadeOut（0–5，默认 1.5）。不要为了名称整齐重写旧 volume 字段，也不要把 voiceVolume 放进 voice 素材配置，否则会破坏配音模板校验或无谓扩大模板合同。

新增纯计划编译器和独立 preview service，可命名为 mix-plan.cjs / preview-service.cjs，具体名称由主控决定。职责必须分清：

- 渲染器只传 owner 隐含的 IPC 请求、draftEpoch、requestId、previewRevision、project 与制作设置；音乐/源文件路径由主进程当前已授权状态取得，不能接受渲染器任意绝对路径。
- stage-session 负责取当前工程快照、验证已授权源、解析当前稿件对应配音；preview service 本身不触发 TTS。缺失配音返回具体 stageId 的 NARRATION_NOT_READY，界面用现有 prepareStageNarration 流程按需准备后再发请求。
- 主进程新增 prepare/cancel preview IPC；preload 暴露小而明确的桥接方法及进度订阅，不把 fs/FFmpeg 命令暴露给页面。
- 计划明示 scope（整稿/本段/单边界）、mode（voice/music/mix）、sampleRate=48000、totalSamples、全局起始样本。同步试听默认整稿；现有“试听本段”保留本段语义，不静默改成整稿。BGM 独立试听可在尚无配音时播放有界的音乐预览，不能为单听 BGM 强制生成所有 TTS。
- 返回 requestId/epoch/revision、cacheKey、audioUrl、sampleCount、globalStartSample，以及有效增益/音乐 speed/fade。音频时钟来自一份混好的 PCM，不依赖两个 HTMLAudio 同时 play。

建议复用 stage-media 后台入口增加 audio-plan / boundary-plan 子模式，或拆共享 Python 混音模块由这两个入口复用。不要在预览与正式出片分别维护两套 FFmpeg 音频滤镜。若新增 runtime backend kind，runtime-locator、冻结 backend dispatcher、打包资源核对必须一起更新。

### 混音执行

1. 按 project 顺序拼接已验证的单段 PCM 为完整 voice，样本数量精确为 N；加 voiceVolume 只改变幅值，不改变 narration cache。
2. BGM 用现有 atempo 组合兼容旧 speed，统一采样率/声道、从正确音乐相位 loop，截成 N 个样本；尾淡出以整稿 N/48000 计算。只有音乐可以为匹配稿件而 loop/trim，口播不 trim、不 acrossfade。
3. 显式 amix normalize=0，保持两路增益含义，确保固定时长和采样数；不要用自动 normalize 改变用户滑块比例。独立 voice/music 模式也调用此计划和滤镜，不用浏览器 playbackRate 模拟旧 speed。
4. 两路峰值之和可能超过 1，按正式 brief 新增共同限幅器，并做实际峰值/解码检查。limiter 必须同时在试听/正式输出生效，关闭自动补增益，验证延迟补偿后首/末脉冲仍在原采样点；不能为了防削波引入未报告的起始静音或吞尾。该算法应进入 mixVersion/cacheKey，旧任务读取不改其原设置。
5. 正式渲染直接消费同一混音计划生成的 PCM，再一次 AAC 编码；保留 voice.wav 为未混的精确口播证据，可新增 mix.wav/混音 manifest。无 BGM 也必须真正应用 voiceVolume。

### 缓存、取消与迟到响应

混音键至少含 mixVersion、按顺序的 narration key/PCM hash/sampleCount、voiceVolume、music enable/hash、BGM volume/speed/fade、scope/全局音频区间及必要解码规范。声源文件只以路径/mtime 判断缓存不充分，当前已存在内容 hash 能力应复用。视频设置、标签、封面变化不失效全稿纯音频混音；排序会失效。

缓存放 userData 下独立 preview-cache，不写 narration-cache 或任务归档；临时目录验证成功后原子提交，保存 manifest 与文件 hash/样本数。限制每 owner 活跃混音与边界视频并发，滑块约 200–300ms 去抖、取消被替代请求；缓存有数量/大小上限，URL 引用释放后才能回收。取消只清本请求临时文件，不删有效缓存、归档或其他进程锁。

previewRevision 必须覆盖 project 顺序/文本与 narration 实际 key、音量、BGM、输出/转场相关参数，不可只复用 speechRevision。返回前及渲染器采用前都核对 owner/epoch/requestId/revision；新建、恢复、返回首页、卸载或开始正式生成均取消预览并撤销 URL。现有 stage-session.timeline 只有 epoch 终检，新增异步预览要补同 epoch 内容变化的终检。调音量期间正在播放的旧预览应暂停并明确准备/更新状态，不能让旧声继续而滑块显示新值。

## UI-06-02：六种转场与固定时间线

### 规范化与编辑行为

沿用 stage.transition 为本段到下一段的出边界设置；末段不执行任何转场，也不凭空增加尾部时长。建议规范值为 {mode, durationSeconds}；无字段和历史字符串 none 按无转场读取，旧文件不在读时落盘改写。六种模式的建议映射如下，滤镜名仍以本机 help 与实际执行确认：

| 工程模式 | 中文选项 | FFmpeg 映射 |
| --- | --- | --- |
| none | 无转场 | 直接拼接 |
| fade | 淡入淡出 | fade |
| slideleft | 左右滑入 | slideleft |
| slideup | 上下滑入 | slideup |
| zoomin | 缩放切换 | zoomin |
| wipeleft | 擦除切换 | wipeleft |

方向采用旧 PoC 已验证的固定方向，不扩展为更多模式。非 none 的请求时长建议沿用设计示例默认 0.5 秒；输入有限且落入明确范围（例如 .1–2 秒），不能把任意字符串拼入 filter。非法模式、NaN/Infinity、数组/未知对象字段在前后端同时拒绝，Python 再校验。

点击时间线连接点选择当前边界，显示“阶段 i → i+1”；少于两段时禁用。应用全部对 n−1 条出边界一次性 commit，不改阶段 ID/稿件/音频 revision；一次撤销全部恢复。splitStage 保持左新边界 none、原出边界归右段的既有约定。删除/插入/重排时按“出边界随左阶段”确定行为、重算短段预算，不复用失效的以数组下标缓存的预览。

### 整数帧计划

R=48000，F 为 30 或 60。累计样本 C_i，内部边界 B_i=round(C_i*F/R)，总帧 T=ceil(N*F/R)。与阶段 5 相同，不能先求每段独立帧数再累计。L_i=B_(i+1)−B_i 为阶段的核心画面帧数。

对边界 i，请求转场帧 q_i=round(durationSeconds*F)，有效帧数：

`d_i=min(q_i, 2*floor(L_i/2), 2*floor(L_(i+1)/2))`

若 d_i<2，实际退化为 none；否则 pre_i=floor(d_i/2)、post_i=ceil(d_i/2)，视觉窗口为 [B_i−pre_i, B_i+post_i)。这使同一短段的上一边界 post 与下一边界 pre 之和不超过其 L_i，两个视觉窗口不相互覆盖。请求值保留在工程中，timeline/report 显式记录有效值与 SHORT_STAGE_LIMIT/TOO_SHORT 等原因；不要偷偷改用户的请求值。零帧阶段仍走既有“补长或合并”错误，一帧阶段可合法硬切；不靠削音频强凑帧。

### 推荐执行器：边界小片

1. 每段先按既有真实 TTS 时长自动变速、规范尺寸/SAR/fps/pixel format/timebase，输出严格 L_i 帧的纯视频核心；不含源音轨、不提前烘标签和字幕。
2. 对每个边界，构造两个均 d_i 帧的输入：A=左段最后 pre_i 帧 + 克隆末帧 post_i；B=克隆右段首帧 pre_i + 右段最前 post_i 帧。时间戳从零、timebase=1/F；offset=0 做相应 xfade。将结果严格验证为 d_i 帧；必要的最后一帧 EOF 克隆只能用于覆盖滤镜终点，不能替代中间边界核验。
3. 逐阶段普通区间去掉上一边界 post 与下一边界 pre，中间插入该边界转场小片。普通区间为 0 帧时跳过此小片（阶段本身仍非零），不得生成无效空 MP4。
4. 所有片段编码参数/timebase一致，按准确帧数顺序拼接；最后统一加标签与字幕、混音。总帧预算是 `sum(普通区间)+sum(d_i)=sum(L_i)=T`，不会随转场数缩短。
5. 标签按阶段样本对应的既定帧边界硬切，字幕继续按绝对样本事件；二者不跟随 xfade 位移、透明、缩放，也不提前把下一段字幕带进当前口播。当前 label_image 可复用图样，仅合成时机后移。

每边界最多两个解码器/滤镜，便于逐边界进度和取消；代价是更多临时片段及一次统一编码，应按任务临时目录归属清理。可先基于精确阶段核心生成边界小片，避免对原片重复做不同自动变速。

### 可行备选：整段扩缓冲后累积 xfade

每阶段头部克隆上一边界 pre、尾部克隆下一边界 post，每次 xfade offset 固定用全局 B_i−pre_i 除 F，不从上次实际输出 duration 再累计。核心帧与缓冲总数减全部重叠应正好 T。优点是滤镜图更短、临时文件少；缺点是 100 段时输入和滤镜资源高、混合 none 与五动效及短段更难验证、旧 PoC 已出现尾少一帧。若选此方案，必须预先定义分批执行/边界报告，任何 trim/补尾之后仍要逐边界核对相位，不能因总帧数正确就推断中间正确。

### 单边界预览

选择相邻阶段后只生成该边界及前后有界上下文，使用正式帧预算/同一执行器及同一 mix spec。音频窗口从全稿混音按全局样本截取，BGM 的循环相位、尾淡出不能在预览窗口重新从零开始。前后字幕/标签按全局时间减窗口起点映射；报告同时有 globalStartSample/startFrame、localBoundaryFrame，播放器进度可回到全稿位置。缺源/配音返回对应阶段；无转场可预览真实硬切；预览缓存键含相邻素材 hash/区间/配音时长、有效转场、输出规格、字幕/标签样式与音频键。

## UI-06-03：真实分辨率、30/60fps 与版本兼容

### 像素口径建议

根据现有 1080 档按比例放大，界面直接显示当前实际像素，避免单独的“2K”歧义。建议 2K 表述为“2K（1440P）”，4K 为“4K（2160P）”。这是沿现有五比例的常规实现口径建议，可直接落实并在任务说明记录，不需要为常规像素反复打断用户。

| 画幅 | 1080P（现有默认） | 2K（1440P） | 4K（2160P） |
| --- | --- | --- | --- |
| 9:16 | 1080×1920 | 1440×2560 | 2160×3840 |
| 16:9 | 1920×1080 | 2560×1440 | 3840×2160 |
| 4:3 | 1440×1080 | 1920×1440 | 2880×2160 |
| 1:1 | 1080×1080 | 1440×1440 | 2160×2160 |
| 3:4 | 1080×1440 | 1440×1920 | 2160×2880 |

不新增 720P 等无明确设计需求的档位。30/60fps 使用输出 CFR，输入允许现有 fps 混用。档位名称不承诺提升源画质。以上表是建议能力上限，不是本轮已测清单；UI 只开放实现且经过真实本机输出检查的组合，4K/60 不能依据旧 320px PoC 直接宣称支持。若部分高档组合尚不能通过，将其关闭/禁用并如实记载，不让控件选项静默回退到 1080/30。

### 贯穿所有层的合同

- 一个共用的输出规格表负责 aspect×resolution×fps 白名单；Node 映射出 width/height/fps，Python 重算并验证一致，不能直接信任渲染器传来的任意像素或滤镜。
- 默认 1080P/30fps；新 outputResolution/outputFps/voiceVolume 只进入 task-service 设置白名单、恢复/重置/dirty 签名和制作 snapshot，不加入成套模板第五项之外。套用模板仍只影响配音、字幕、音乐、封面、画幅；不能意外重置工程转场/输出 fps/voiceVolume。
- buildTimeline 所有调用点（stage-session、正式生成、task-repository 恢复校验）显式传 fps；Python 移除全局 FPS 作为合同来源，所有帧量化、滤镜、时长断言改用 plan.fps。30→60 只改变画面计划，不改变 narration key、PCM 或 cue 样本。
- mediaReport 保留实际 width/height/fps/rate/timebase、输出帧数、各阶段 start/end、每边界模式/请求秒数/有效帧数/退化原因、两路音量/旧 speed/淡出、混音样本数与首尾校验结果。Node 核对返回报告与计划匹配，并以 1/fps 作尾差门槛。
- 最终 ffprobe 必须核对实际编码流 width/height、r_frame_rate/avg_frame_rate、nb_read_frames；完整解码检查，不把渲染请求里的 fps 原样写进 report 后当作“实际值”。

### 版本安排

推荐新阶段 6 写 meta.schemaVersion=3、timeline.version=2/media-plan.version=2；project.version=1 继续表达阶段结构，transition 增加严格规范化。保留 narration manifest/request/events version=1、素材库 version=2、五项模板合同、任务 legacy/schema1/schema2 读取能力。stage3 封面 coverSource 的独立版本不需变动。

task-repository 按 schema 分支验证：旧 schema2 仍复用 timeline v1/30fps 规则；schema3 重建动态 fps/转场 timeline v2 并逐项比较。未来 schema/project/timeline/输出版本只读已有产物，禁止 updateCurrent 覆写；不能把版本不认识的对象丢字段后再保存。读取旧任务只在内存补 voiceVolume=1/1080P/30、无转场，不迁移原字节。新建/重新生成才形成新的阶段 6 snapshot。

备选是 schema2 中新增具名版本化的制作扩展字段，但旧程序会落入其 schema2 固定 timeline 校验并把 60fps 归档判坏。除非同步解决旧程序的 future 分类，否则不推荐仅靠“字段可选”完成演进。不要为省 task 版本改动而升级或扩充整个素材库模板。

## 风险、控制与实施顺序

| 风险 | 具体控制 |
| --- | --- |
| 试听听的是旧稿/固定示例，音量触发 TTS | 页面只能采用当前 fingerprint 对应 PCM；preview service 不生成 TTS；日志计数按段 key；音量/BGM/转场/输出修改后 Provider 调用增量必须为 0。 |
| 同 epoch 连续改稿，旧异步结果晚到 | previewRevision + requestId + 内容键双端终检，不只核对 epoch；改配置、恢复/离开/生成取消旧预览。 |
| 画面转场改变音频/字幕边界 | 所有转场只处理 video-only；标签/字幕后合成；样本时间线不可变；窗口逐帧/逐音频标记核对。 |
| 短段两个转场相互覆盖 | 邻段共同预算 pre/post，显式退化原因，保留请求值；用一帧/两帧短段夹在两个动效中验证。 |
| 固定 30fps 残留导致 60fps 读写失败 | 同查 buildTimeline、Python、task-service、mediaReport、task-repository、restore、UI dirty 与 reset；新 task schema 对旧程序 future 保护。 |
| BGM speed/fade 预览与正式输出不一致 | 一份共享 FFmpeg mix compiler；从全稿相位切单边界窗口；旧 .5/1.5/2/4 倍回归，界面继续无倍速编辑。 |
| 混音 clipping/limiter 延迟 | 相同算法、峰值/脉冲/解码证据；不能只用波形形状或 report 的样本数字推断音频完整。 |
| 4K/60 卡顿或取消遗留 | 边界任务有界、限制并发、受控进程树取消、唯一请求临时目录；所有开放组合本机小样实际编码/解码，代表高负载组合记录耗时/取消。 |
| 破坏人工验收 profile/源媒体 | 不调用其数据路径；只新增 tests/.cache 隔离 profile；源读取/归档复制，前后 hash；不删除人工 9 条任务或恢复已删除两条样例。 |

建议开发按：合同与版本适配 → 共用混音与缓存/迟到取消 → 当前稿件试听 UI → 整数帧边界计划/纯视频执行器 → 单边界预览及应用全部 → 输出规格贯穿 → 全程媒体验收 → 独立审查/独立测试。共享 App.vue/main.cjs/preload.cjs/任务模型由单一集成人改，不安排并行写入冲突。

## 验证矩阵：混音与缓存

1. 三段/六段当前稿件准备，记录每段 key/hash/Provider 计数。分别调 voiceVolume、BGM volume、转场、输出 fps/分辨率、标签、排序；前五类与标签不新增 TTS，排序只改混音顺序。改 B 稿件只新增 B，一段失败只重试该段。
2. voice-only、music-only、mix 都输出真实 PCM 并完整解码；确定 N 与首/中/尾标记位置。voiceVolume=.5 与 1 的 PCM 幅值近似二分；BGM gain=0 时同步混音等价 voice（考虑明确的共同 limiter 合同）；没有 BGM 时 voiceVolume=0 输出等长静音而非失败。
3. 音乐缺失/坏文件、0 增益、music off、loop 不足、fade=0/1.5/5（短稿 clamp 至总长）、旧 speed=.5/1.5/2/4。预览与正式 mix PCM hash 应一致（同 full scope）；边界窗口与全稿对应样本比较，不能将 AAC 有损输出做字节相等断言。
4. 慢请求期间改稿、改音量、删阶段、切任务、开始生成、取消、重复点击；旧完成不得播放/污染新快照。取消后无占用进程和本请求临时目录；已有 narration cache/有效 preview cache 不损坏。

## 验证矩阵：连续转场与音画同步

1. **硬门槛 A7**：最少 4 阶段、3 连续动效边界，输入画面有不同色/段号/运行帧号或移动标记，口播 PCM 各段有可识别开头、边界、尾词。30 与 60fps 均检查开头、每边界前/后帧、中后段、最后字幕与末音；不只检查总时长。
2. **混合五动效**：6 段的 5 个边界分别 fade/slideleft/slideup/zoomin/wipeleft，全程输出；额外用 7 段混入 none，确认硬切和动效混接不会累计偏移；每模式均检查实际过渡帧变化，不能只断言 report 中 mode 正确。
3. **短段/非整帧**：短于请求转场、仅 1/2/3 输出帧、中段同时有前后动效、时长不足 .5 秒、正好预算临界值；样本数采用 34225/43153/49777/1601/48001/60107 等不整帧数，分别在 30/60fps 检查 effectiveFrames/退化原因及窗口不重叠。
4. **混源**：12/25/29.97/60fps、横/竖/方形、VFR/不同 timebase（可本地合成受控样本）混用，原片区间非零 in；规范化后每段核心 L_i 和转场 d_i 必须与计划一致。
5. 音频最终解码样本数覆盖完整 N；AAC 呈现终点不可早于 N/R，允许编码尾 padding 单独报告。视频 T=ceil(N*F/R)，0≤videoEnd−N/R<1/F（浮点容差另列）；每边界视觉时间相对其既定 B_i 无随序号增加的漂移，字幕/标签采用真实全局时间，尾词与最后字幕完整。
6. 单边界预览与整片对应窗口逐帧比较或计算容许编码差下的画面特征；音频窗口做 PCM 对应比较。预览 localBoundaryFrame 对应正式 global B_i，BGM 不从零重启。

## 验证矩阵：输出规格与兼容

1. 每个 UI 开放的 aspect×resolution×fps 组合至少一次真实输出、ffprobe 实际尺寸/帧率/帧数和完整解码。若开放上表全部组合，矩阵为 5×3×2=30 组，不得只测横版 1080/30 后宣称全部通过。代表 30/60 组另跑完整 4 段/6 段长短混合 A7；4K/60 如开放，必须有代表全流程与取消证据。
2. 旧 task.json、schema1 单阶段、schema2 多阶段 30fps、旧 musicSpeed 非 1、无新增设置的模板/配置均可读；重开新任务能恢复两路音量、fps/尺寸和每边界设置；默认只用于缺字段，不重写旧文件。
3. 更高 task/project/timeline/制作扩展版本只读已有成片、拒绝编辑更新；坏 mode/fps/分辨率、伪造报告、错样本/边界被拒绝；Node/Python 同一白名单。
4. 模板仍完整五项，素材库 version=2；套用、另存、更新、修订冲突、默认仅新建回归。保存无关修改不改旧 speed；音量不进入 narration key；人工验收 profile 和真实源/导出前后 hash 与任务数量保持原状态。

## 验证矩阵：真实 UI 与交付边界

使用既有 hidden/muted Electron harness、独立 profile、受控 Provider/合成媒体和真实 FFmpeg，不操作用户桌面。验证两个独立试听、一个同步入口、两路音量真实生效、进度/取消/失效、边界选择/预览/应用全部/一次撤销、发布输出选择与实际产物指标。截图覆盖 1536×900、840×650、125%/150% 缩放，核对当前主题/下拉浮层/短段提示不遮挡三轨和主要按钮。

交付时逐项六项视觉自检：窗口控制分层、底部无死白、同排卡片/分栏等高、表单单列对齐、冗余说明清理、列表/图标/分页统一。静音自动化只能证明媒体数据、播放时钟与 UI 行为，不能写“听过扬声器”；本次分析更没有执行这些验证，后续测试必须保存真实命令、报告、截图与全程产物。

## 回滚与未知项

- 正式实现前以主控保存的阶段 5 已验收提交为回滚点，阶段 6 独立分支；本角色不执行 Git 写操作。
- 新任务/预览独立版本与目录，不原地迁移旧任务/素材库；回滚旧程序后新 schema3 任务可看已有产物但不可编辑，不能承诺旧程序能继续生成转场/60fps。
- 本机六种滤镜历史可用，但新边界小片、不同 fps、短段、4K/60 的准确输出尚未实跑；这是待实施验证，不是阻塞分析的未知需求。
- limiter 的具体参数及 FFmpeg 版本支持须在本地 help/脉冲样例核实；不联网获取新工具。性能、窗口混音听感以及包内 Python 后台资源仍须按本轮实际结果报告，不扩大为阶段 7 安装包交付。
- 本文件是方案分析，不是正式代码完成/质量验收记录。
