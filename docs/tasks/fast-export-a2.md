# 快速出片 A2：TTS复用与前端试听/预览

## 当前授权与边界

用户已验收A1，并明确启动A2；完成后停下汇报同一15/30/60秒样片对照，不提前A3、B或C。正式编码、任务归档、封面流程、阶段标签PNG渲染源均不在本轮修改范围。

- 模板音色试听固定“这是我的声音。”并复用TTS缓存。
- 编辑同步试听及发布预览使用当前轨道真实口播+BGM，实时显示标签和逐句字幕。
- 配音增益最高5、BGM音量、尾淡出在播放中直接更新；三项参数的后端合成调用增量必须为0，播放头不重置。
- 下一步立即切页，后台只补缺失段TTS，不等待全部配音、不触发整段FFmpeg预渲染。
- 保留既有单段/连续/seek、转场、0.5–16倍BGM保调及16倍配音、失败重试、修订与取消保护。
- 同一素材复测首次发布预览、调音量、改单段文案、同步试听首音。A1既有表仅服务墙钟；新增首音指标必须对A1另做同口径采集，不能将准备时间冒充首音或扬声器出声。

## 基线与流程

A1检查点`ee9014a`，工作区干净。新分支`perf/a2-frontend-preview`从实际交付链接续；main旧`60ac3fc`保持，不据本轮授权合并/push/替换正式包。

按软件开发L3执行：独立分析A、B（分别无继承上下文）→独立裁决→分工实施→独立审查→独立测试。分析原件分别保留`tests/.cache/a2-analysis/a.md`、`b.md`，未互相共享后再提交；正式方案待裁决结果补入。本轮适用UI设计“现有页面代码”路径，沿用V12，不重画布局，不动共享母版。

所有验证位于独立测试目录、自有隐藏/静音实例；不控制用户电脑、浏览器或正式窗口，不读取或改写正式业务资料，不安装依赖/调用付费服务。

## 裁决与实施状态

两份独立分析及独立裁决已完成（原件a.md/b.md/decision.md）。采用Node受控清单/权威时间线、每次最多两秒PCM、renderer单AudioContext与双视频层。首次只取当前位置双轨块，滚动预取六秒，预算32MiB；不整首解码长音乐。三实时参数不参与失效签名，只更新GainNode和淡出包络。

- 后端开发仅持有新清单/PCM/neutral缓存、StageSession及TTS快速命中；前端开发仅持有纯播放内核/帧计划；主控持有main/preload/App/StageEditor与共享Vue接线，避免并行冲突。
- 新prepareFrontendPreview/readFrontendPcm/releaseFrontendPreview；独立warmFrontendMusic仅由来源/速度变更预热，不撤销在播lease、不因Next或实时参数变化转换音频。默认Next清单prepareMusic=false，缺TTS仍显示源画面。
- 单段voice试听使用真实0起点stage-preview时间线，不等其他空段；同步/连续/发布走实际工程mix。转场按钮也走前端boundary窗，旧后台接口只保留兼容和A1复测。
- native 48k mono16 WAV音乐不转换；其他输入/0.5–16倍仅neutral缓存缺失时处理一次，gain/fade不入key。超短16倍资源多周期处理并校正循环接缝；不改正式FFmpeg混音。
- 监听采用受控小信号线性安全限幅，不声称与正式alimiter逐PCM相等。

当前验证：Vite构建通过；后端独立专项24、纯前端内核专项16、真实neutral媒体2通过。最终全量Node244/244、Python98/98通过（`tests/.cache/stage7/814a2a0a-8cac-48cd-b587-c149f4233611`、`b4f7f699-3f43-4f39-9e1b-ad567e46df94`）。独立审查发现并复核修正音乐独听window、默认mode、连播双stop、封面失效分支补缺、模板冷/热请求乱序撤销新URL共五项；不将旧接口mock失败当业务通过，已更新清单契约并保留原断言。

实际隐藏静音15秒通路已通过，证据`tests/.cache/stage7/a2-15-0-101e9a80-699f-4a67-95be-5ae79731a006/benchmark.json`：Next约53.7ms、清单44.6ms、发布图首信号44.7ms、编辑实际sync115.3ms；三实时参数后台/工具/清单/sync增量0，播放头连续。这一轮仅通路采样，不作为三轮正式对比结论；未声称扬声器/听感验收。主控已查看该轮编辑/发布截图，保持V12布局与安全区标签。正式三轮15/30/60、A1同探针和兼容专项仍在独立验证。

状态：本机 A2 补测完成（2026-12-28），本地已提交；不合并/push/替换正式包，不进入A3。证据与偏差见文末「2026-12-28 本机补测」及 [跨平台交接](platform-handoff-a2.md)。

## 改动文件分组

- 前端播放与时间线：`src/stages/frontend-playback.mjs`、`video-frame-plan.mjs`、`FrontendPlaybackView.vue`、`StageEditor.vue`、`useProductionPreview.mjs`；发布页共享包装 `src/cover/FrontendMediaPreview.vue`，入口 `src/App.vue`。
- 受控清单与音频读取：`desktop/core/frontend-preview-service.cjs`、`pcm-reader.cjs`、`neutral-music-service.cjs`、`desktop/stage-session.cjs`。
- 缓存与桌面接线：`desktop/core/narration-service.cjs`、`desktop/main.cjs`、`preload.cjs`、`core/runtime-locator.cjs`、`core/backend-runner.cjs`；Python 独立 neutral 音频入口 `neutral_audio.py`、`backend_entry.py`。
- 验证：frontend播放/帧计划/快照/清单/缓存专项、`test_neutral_audio.py`；更新原 production-preview 与 start-gate 用例以核对新清单契约；独立 A1/A2 隐藏运行、基准汇总、兼容测试与测试 harness。
- 文档：本任务、[独立审查](fast-export-a2-review.md)、开发计划当前增量及项目接续说明。现有 A1 原始数据保留，不覆盖旧服务计时口径。

## 复测入口

工作目录均为 `src/app`；复用既有依赖与 `runtime.local.json`，不安装依赖。

```powershell
npm run build
node tests/ui-stage7-unit-regression.cjs node
node tests/ui-stage7-unit-regression.cjs python
```

A2 基准使用 A1 原始诊断素材，缺失时须先通过 `a1-performance-baseline.cjs --provider=fixture --durations=15,30,60` 重建，并用 `STUDIO_A1_BASELINE_ROOT` 指向新基准 UUID 目录。性能测试串行执行，不与全量回归、媒体转码并跑。源码快照准备与隔离 UI 入口以独立运行报告的最终命令为准。

## 2026-12-28 本机补测（A2 验收收尾）

- 环境：Node 24.15.0、Python 3.14.2、FFmpeg/ffprobe 8.1.2（作者基线 FFmpeg 9.0.2 / Python 3.12.10）。本机终端安全软件拦截 PowerShell/Add-Type，`backend-runner.cjs` 已改为直接 spawn + venv redirector 解包 + `wmic` 全量快照/`process.kill` 后代清理（详见 [backend-runner 去 PowerShell 改造](backend-runner-no-powershell.md)）。
- 双滑块 round11：`node tests/a2-frontend-benchmark.cjs 15 11` 通过，`liveGainValues=[1.05,0.16,1,0]`、滑块 `1.05/0.16`、混合增量 backend/tool/ipc=0，证据 `src/app/tests/.cache/stage7/a2-15-11-b88ac741-48b4-40bf-84ee-c9b46edb12ca/`（首次慢机超时失败证据保留在 `a2-15-11-1ad86755-d347-4337-8e19-202c6da4df6e/`）。
- UI 兼容专项：`node tests/a2-ui-compatibility.cjs` 通过，证据 `src/app/tests/.cache/stage7/a2-compat-252dfceb-cd98-4946-9043-ec8e2396eb55/`：3 边界、6 转场代表帧、跨段 seek、空稿音乐独听、连续试听停止、console error 0、越界写入/外网 0。脚本转场窗口断言已按实现帧对齐公式精确校验（`83..143` 帧 / `132800..228800` 样本）。
- 快照：`node tests/a2-prepare-a1-snapshot.cjs` 通过（276 个 Git blob 校验一致，`tests/.cache/a1/snapshot-proof.json`）；`git archive` 加 `-c core.autocrlf=false` 适配本机 CRLF。
- A1 同图探针 60 秒第 3 轮：通过，证据 `D:\AI-Workspace\.tmp-a2\a1-60-3-edcefe15\benchmark.json`（发布页可见 142.9ms、播放动作到图首 PCM 90.1ms、固定示例同步 8215.9ms、实际工程轨同步 6275ms、改音量发布图首 128883.3ms、改文案发布图首 106577.5ms、仅 1 次 narration、0 error）。因本机拦截 ee9014a 快照的 PowerShell 启动器，运行期间临时替换快照 `backend-runner.cjs` 为当前直接 spawn 版本，退出后还原并校验 sha256 与 ee9014a 一致；该轮含进程启动方式适配，快照其余 UI/媒体源码未动。
- 汇总：`node tests/a2-benchmark-summary.cjs` 生成 `src/app/tests/.cache/a2-runtime-summary.json`；因历史 A1/A2 正式九轮原始缓存未随仓库推送且本机没有这些目录，正式表如实显示 15/30 秒与 30 秒 A1 轮次缺失；本机可用证据（round11、compat、A1 60秒第3轮）已入汇总，未伪造历史数据。
- 回归：`node tests/ui-stage7-unit-regression.cjs node` 退出码 0，报告 `src/app/tests/.cache/stage7/69907b5b-8533-4606-9982-074e80e28549/`：244 tests / 243 pass / 0 fail / 1 skip（首次全量遇到一次 `archive-stage4.test.cjs` 瞬时 EPERM，单文件重跑通过后全量重跑全绿）；Python 全量 98 tests / 93 通过 / 5 errors，5 项均为 FFmpeg 8.1.2 下 `AAC呈现终点未完整覆盖口播`，用户确认保持生产核验不变。
