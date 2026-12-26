# 快速出片 A1：耗时日志与当前基准

## 授权与基线

用户确认 A1→A2→A3→B→C，每阶段完成汇报数据并停止。A1只建立测量，不能提前替换预览、调整编码参数、移除封面或统一标签渲染。

既有字幕修复已按本次明确授权独立提交`76265ee`（18文件）；提交后工作区干净。新建`perf/a1-timing-baseline`从该交付检查点接续；旧main/60ac3fc保持不动。未操作正式窗口、正式profile、安装包或远程仓库。

按软件开发L2办理：主控实施日志，独立Agent编写并执行隔离基准，独立只读审查。旧偏好路径缺失，已读取现行UI个人规范；本轮无UI布局/样式改动。

## 本轮实现

- Node `performance-timing.cjs`：单调时钟、异步JSONL、AsyncLocalStorage追踪嵌套/并发任务；按PID写`<userData>/logs/performance-<PID>.jsonl`，10MiB轮转、保留同PID前一份，避免多进程争用。日志失败不改变业务结果；正常退出最多等待1秒收尾。
- `backend-runner.cjs`：保留stdout JSON和普通stderr，单独收取`@CY_TIMING`协议，不将诊断行变成界面进度/错误；向子进程传递追踪环境，不传额外业务参数。
- Python `performance_timing.py`：perf_counter、ContextVar父子span、同步/异步计时；统计实际FFmpeg编码/音频处理、FFprobe扫描、标签/字幕/封面素材、混音与TTS网络段。
- 服务层记录配音准备/缓存校验、排队、预览初始/二次快照、缓存读取、生成总计、归档复制/校验、封面和交付文件复制。
- 不记录文案、路径、命令行、密钥或错误正文；只保留允许的计数、UUID、截短缓存键、状态和编码器等参数。

## 测量口径

- 全部数据位于`src/app/tests/.cache/a1-performance/<UUID>/`，每次新profile/archive/export目录；不用正式数据，不安装依赖，不调用付费API，不接管桌面。
- 受控素材：320×480/30fps动态诊断图，诊断单音作为音频，不是自然语音；四段、三连续转场，最终1080×1920/30fps。15/30/60秒分开采集；受控配音缓存未命中不称真实网络冷生成。
- 另跑真实Edge自然中文口播，时长以实际PCM为准，不冒充固定15秒。网络失败如实记录，不以fixture替代成功结果。
- “同步试听”现状是固定示例，轨道音频另测；A2将按新确认改变编辑/发布试听语义。本轮不改变。
- 行级wallMs是实际服务完成时间（不含随后独立校验），不是鼠标点击至首声时间；没有进行用户窗口操作或人工听感验收。
- 所有span耗时为inclusive；父子有引用关系，不能将`media.render_video`和其编码/扫描子项再次相加。FFmpeg次数只计实际Python叶子事件及直接调用，不将Node后台进程重复计数。
- `tts.network.logicalRequestCount`统计进入Provider流式请求的逻辑调用；Edge SDK内部的分块/HTTP403重试不冒充已逐次抓包计数。命中时该段调用为0；实际网络段耗时包含SDK内部等待/重试，本地高倍率变速另计。
- 导出生成、三个平台封面、复制到外部交付目录分开计时。保留原异步复制、完整性校验、缓存键、预览缓存和CPU编码参数，A1不能冒充提速。

## 实测结果

机器：i7-12800HX（16核24线程），RTX4060 Laptop可用但A1没有开启硬编；实际仍libx264。FFmpeg9.0.2 essentials，Python3.12.10，edge-tts7.3.1。每个场景各串行测量一次，不冒充多轮中位数或p95。

| 场景 | 受控15秒 | 受控30秒 | 受控60秒 | 真实Edge（14.808秒PCM） |
| --- | ---: | ---: | ---: | ---: |
| 首段TTS缓存未命中/真实冷生成 | 1.451s（无网络） | 1.497s（无网络） | 1.446s（无网络） | 3.913s |
| 首段TTS命中 | 7.2ms | 5.2ms | 5.4ms | 6.8ms |
| 当前固定示例同步试听，首次 | 3.180s | 3.018s | 3.333s | 4.907s |
| 固定示例同步试听，命中 | 18.5ms | 32.9ms | 30.8ms | 24.2ms |
| 实际轨道混音试听，首次 | 1.703s | 1.767s | 1.844s | 1.680s |
| 实际轨道混音试听，命中 | 63.6ms | 80.0ms | 72.9ms | 47.3ms |
| 发布整段预览，首次 | 6.650s | 10.034s | 15.156s | 6.665s |
| 发布整段预览，命中 | 70.3ms | 67.9ms | 85.1ms | 50.8ms |
| 仅改音量后发布预览 | 6.418s | 9.763s | 14.740s | 6.917s |
| 生成链路（配音已就绪，含归档，不含三平台封面） | 28.193s | 52.001s | 90.207s | 29.276s |
| 主片+稿件复制到外部导出目录 | 16.7ms | 18.1ms | 31.7ms | 18.4ms |
| 三平台封面制作合计 | 2.888s | 2.596s | 2.854s | 2.716s |

实际生成均为12次视频编码、2次音频处理、17次FFprobe；冷发布预览及改音量后均为14次FFmpeg/16次FFprobe，热预览为0次。三平台各多1次抽帧/1次探测，没有再生成三份视频。

60秒生成的叶子耗时：视频编码68.200s、媒体探测18.274s、音频处理0.254s；归档总计92.7ms（含复制64.4ms、校验20.0ms），四张标签贴图128.0ms、字幕素材17.2ms。父子计时不可相加。当前小诊断文件下，主要瓶颈确实是多轮编码/扫描和预览重建；不能将小文件复制数据外推至多GB原片。

真实Edge：四段+固定示例共5次逻辑合成请求，网络段合计10.842s；首段首次3.913s含启动、网络、解码/校验，不能与网络子项重复相加。热缓存无Provider调用。四段PCM共710784样本（14.808s），视频445帧（14.833333s），尾差25.333ms<1帧；试听混音与归档混音逐PCM样本一致。

所有四组均23/23通过，共**92项服务/媒体验证**，0失败/跳过；包括输出帧数/尺寸/音轨、四段三连续转场、试听与成片混音、主片/稿件及三封面外部复制SHA256核对。没有进行人工听感或桌面点击延迟测试。

证据：

- 可版本化精简数据：[a1-baseline.json](../performance/a1-baseline.json)。不包含任务文案、密钥、绝对用户profile路径或媒体文件。
- 最终受控15/30/60秒：`src/app/tests/.cache/a1-performance/cd9dda41-a92e-483d-b14d-2e73bdf05cd6/summary.json`。
- 真实Edge：`src/app/tests/.cache/a1-performance/55626883-3375-4524-8518-26521e969cfe/summary.json`。
- 完整统一对照：受控root下`comparison.json`；各样本`baseline.json`含场景墙钟与日志区间，profile/logs/PID文件保留原始span。
- 初测15秒root`29567417-56d2-4330-8afd-c199fc445651`仅用于测量闭环，不和最终数据混算。

## 回归、审查与收尾

- Python最终全量96/96通过：`src/app/tests/.cache/stage7/888901ba-73ac-455a-80c0-83e0b6e6df0b/unit-regression-report.json`。
- Node最终全量214/214通过：`src/app/tests/.cache/stage7/e8f935ba-17c6-46f7-92ed-d19fb7cbd1c9/unit-regression-report.json`。
- Node日志专项5/5、Provider与Python日志专项9/9通过。独立审查另核验真实Python→Node父子追踪、日志写失败、无效配置不计网络，证据`tests/.cache/a1-performance/review-04a2330a-1610-467c-aa88-1a95693444d6`。
- 初次全量Node214中212通过、2项在测试销毁profile时与异步日志竞争导致ENOTEMPTY。未修改生产热缓存/返回路径去同步等待日志，也不加删除重试掩盖；测试共享清理先结束服务、无超时flush再删profile。原失败专项9/9通过，最终全量214/214通过。
- 默认沙箱曾限制测试自身进程树终止，运行器按仅清理自有测试子进程方式复跑10/10通过。上次全量重跑还曾因自动审批服务额度不足未执行；用户要求继续后已正常重启同一验证。
- 独立审查与收尾复审通过：逐项核对92行数据和原JSONL重聚合一致；确认未改变业务参数、返回产物、缓存键或编码策略。最终Node全量也已通过，A1完成并停止，不提前进入下一阶段。

## 修改文件分组

- 日志/协议：`desktop/core/performance-timing.cjs`、`backend-runner.cjs`、`performance_timing.py`、`encoder_progress.py`。
- 服务观测：`desktop/core/{narration-service,preview-service,task-service,archive-service,asset-integrity,export-service}.cjs`、`desktop/stage-session.cjs`、`desktop/main.cjs`。
- Python计时接点：`multistage_media.py`、`media_prototype.py`、`stage6_audio.py`、`narration_prepare.py`、`tts_provider.py`、`audio_tempo.py`、`platform_assets.py`。
- 测试：`tests/a1-performance-baseline.cjs`、`performance-timing.test.cjs`、`test_performance_timing.py`、`helpers/timing-cleanup.cjs`；实际使用计时profile的服务/IPC测试只调整销毁收尾，不改原断言。
- 文档：项目`AGENTS.md`、`docs/development-plan.md`、本任务记录及精简JSON基准。

## 自检与后续入口

- [x] 字幕修复独立留档；A1在独立分支，未合并main或push。
- [x] 基准数据与生成/导出目录完全隔离，未替换正式包或操作正式窗口。
- [x] 不记录稿件/密钥/路径；日志失败不改变生产结果，退出刷盘有上限。
- [x] 缓存命中、真实Edge、重复编码/探测与复制实测可追溯；六项界面检查本轮无UI修改，均不适用。
- [x] 最终Node214/214、Python96/96、服务/媒体92/92通过；下一项为A2，等待用户启动，不自动执行。

## 保留的后续约束

A2模板音色试听固定示例，编辑同步试听/发布预览必须实际轨道+BGM。A3 NVENC需yuv420p并核对体积与兼容，不能只测可初始化。B同时移除发布平台选择、保留口播稿导出。C标签PNG输入防抖300ms/失焦，禁止逐键请求。
