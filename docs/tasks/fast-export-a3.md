# 快速出片 A3：硬件编码回退链、编码轮次与探针/读盘去重

## 授权与边界（2026-12-28）

用户确认 A3 方案后启动开发，要求完成停在 A3 汇报，不自动进入 B（封面/平台选择），不替换正式安装包。

- 在现有本机推进，不以等待 RTX4060 机器为前提；完整实现 `h264_nvenc → h264_qsv → h264_amf → libx264` 回退链并强制 `-pix_fmt yuv420p`。
- 架构采用 12→5 次视频编码（4 段生产导出：每阶段 core 各 1 次 + 最终合成 1 次，去掉了逐 chunk 的二次编码层；超过 `DIRECT_CORE_LIMIT = 16` 个所需阶段时仍走逐 chunk 兜底）和 17→7 次探针（同源 `video_facts` 缓存、core 走容器 `nb_frames` 轻量校验、final 保留完整 `-count_frames` 以及全部音频/尾差断言不放松）。
- 合并冗余音频读盘：Python 混音事实、配音 PCM 校验、Node 混音文件校验各自改为单次顺序读盘。
- 画质/体积验收口径：相对改造前 CPU 基线，最终体积不超过 +15%，VMAF 平均不低于 95；不达标先调参并如实汇报。
- 必测对照：改造前 15/30/60 秒基线、改造后默认链（本机 h264_qsv）、改造后 CPU veryfast 回退链三组同口径墙钟耗时、体积与 VMAF。
- 仅修改 A3 相关编码/探测/读盘与测试；不触碰 B/C；Node/Python 全量回归通过后本地提交在 `feat/fast-export-a3`。

## 硬件环境与基线

- 本机：Intel Core i7-13700H（14C/20T）、Intel Iris Xe Graphics；无 NVIDIA GPU / `nvcuda.dll`，无 AMD AMF runtime。
- 软件：Node 24.15.0、Python 3.14.2、FFmpeg/ffprobe 8.1.2 full build（含 nvenc/qsv/amf/libvmaf/libx264）。
- 与 A1 文档（作者机 i7-12800HX + RTX4060）不同：本机无法做 NVENC 真机成功与 AMF 真机成功核验；这两项明确标记为「仅完成代码/回退单测、待真机核验」。

改造前基线由现有 `tests/a1-performance-baseline.cjs --provider=fixture --durations=15/30/60` 在本机补跑，全部 `passed=true`：

| 时长 | 基线证据根（`src/app/tests/.cache/`） | export.multistage 墙钟 | ffmpeg.encode | ffprobe.scan | final.mp4 字节 |
| ---- | ---- | ----: | ----: | ----: | ----: |
| 15 秒 | `a1-performance/4a84b1a2-d771-44d0-b53e-1eb58f46aa98/fixture-15` | 234.785s | 12 次 / 123.976s | 17 次 / 89.330s | 7,833,136 |
| 30 秒 | `a1-performance/aef0741f-21cb-4eb8-b2f9-54b7cb5e3195/fixture-30` | 173.640s | 12 次 / 103.682s | 17 次 / 57.813s | 15,596,141 |
| 60 秒 | `a1-performance/c5aaeac3-8dd7-4bc6-b45b-47d6643c12cf/fixture-60` | 245.848s | 12 次 / 173.552s | 17 次 / 61.577s | 30,852,569 |

## 实现摘要

- 新增 `src/app/video_encoder.py`：
  - 固定链 `h264_nvenc → h264_qsv → h264_amf → libx264`，每个候选参数均带 `-pix_fmt yuv420p`。
  - NVENC：`-preset p4 -rc vbr -cq 19 -b:v 0`；QSV：`-preset veryfast -global_quality 18`；AMF：`-quality 2 -rc 4 -qvbr_quality_level 19`；CPU：`libx264 -preset veryfast -crf 18 -threads 2`。
  - `VideoEncoderSession` 只对编码器初始化/设备类错误回退；成功选择在本次渲染内缓存，后续 core/final 不再重复尝试失败编码器；report 记录最终 `video_encoder`、完整 `video_encoder_attempts`、`video_pixel_format`。
  - 内部受控诊断覆盖 `STUDIO_VIDEO_ENCODERS`（仅允许固定白名单，去重），供回退链路实测与单测使用。
- `src/app/stage6_transitions.py`：
  - `render_video_layers()` 默认直接模式：每阶段只编码 `core-###.mp4`，最终单次 ffmpeg 用 `split/trim/tpad/xfade/concat` 直接合成 plain + transition 片段，再叠加标签/遮罩/字幕；不再生成 `chunk-###.mp4`。
  - `DIRECT_CORE_LIMIT=16`，超过时走保留的 `render_chunks_fallback()` 逐 chunk 兜底；兜底同样使用统一编码器会话与 yuv420p。
  - `assert_frame_count()` 优先读取 MP4 容器 `nb_frames`，缺失时才回退 `-count_frames`；final 仍完整 `-count_frames`。
- `src/app/multistage_media.py`：
  - `validate_plan()` 按源文件路径缓存 `video_facts`，同源多段只探测一次；final 校验新增 `pix_fmt == yuv420p` 硬断言，`report.json` 写入编码器/合成模式；`chunks` 证据结构改为 `plannedFrames` + `verification`（direct 由 final `-count_frames` 验证）。
  - `load_artifact()` 的配音 WAV 样本数与摘要合并为 `wav_io.scan_wav()` 单次顺序读盘。
- `src/app/wav_io.py`、`src/app/stage6_audio.py`：流式 WAV 扫描一次读出样本数、峰值与整文件 SHA-256；`pcm_facts()` 返回语义不变。
- `src/app/desktop/core/narration-service.cjs`、`task-service.cjs`：新增 `wavFacts()` 单次顺序读盘同时得到样本数与 SHA-256，替换 task-service 原先 `wavSamples()` + `hashFile()` 两次读取；`mediaReport` 透传新编码器诊断字段（白名单化）。
- 测试：新增 `tests/test_a3_fast_export.py`（编码器链/回退/缓存/错误分类/env 白名单/yuv420p 契约、单次 WAV 扫描、同源事实缓存、direct 2 编码/3 探针、chunked 兜底含 xfade）、`tests/a3-fast-export.test.cjs`（Node `wavFacts`）；更新 `tests/test_stage6_plan.py` 的 chunks 证据断言为 `plannedFrames` 总和 + final 实测帧数双校验。

## 三组实测对照（同受控夹具：4 段 / 3 连续转场 / 1080×1920@30）

证据根均在 `src/app/tests/.cache/a3-benchmark/` 下；体积与 VMAF 对比对象为改造前对应时长基线 `final.mp4`（`tests/a3-quality-compare.cjs`，libvmaf）。

| 时长 | 方案 | 证据根 | export.multistage 墙钟 | 成功视频编码 | ffprobe 总数 | final.mp4 字节 | 相对基线体积 | VMAF 平均 |
| ---- | ---- | ---- | ----: | ----: | ----: | ----: | ----: | ----: |
| 15s | 改造前 CPU 基线 | `a1-performance/4a84b1a2-…` | 234.785s | 12 | 17 | 7,833,136 | — | — |
| 15s | 改造后默认链（本机 QSV） | `after-default-15-final-f9c50e74/fixture-15` | 75.331s | 5（另 1 次 NVENC 失败） | 7 | 8,709,444 | +11.19% | 97.69 |
| 15s | 改造后 CPU veryfast 回退 | `after-cpu-15-final-31ad3f0e/fixture-15` | 75.157s | 5（另 NVENC/AMF 各失败 1 次） | 7 | 7,546,365 | -3.66% | 98.73 |
| 30s | 改造前 CPU 基线 | `a1-performance/aef0741f-…` | 173.640s | 12 | 17 | 15,596,141 | — | — |
| 30s | 改造后默认链（本机 QSV） | `after-default-final-c7294bab/fixture-30` | 81.036s | 5（另 1 次 NVENC 失败） | 7 | 17,819,378 | +14.26% | 97.60 |
| 30s | 改造后 CPU veryfast 回退 | `after-cpu-final-4d0ca640/fixture-30` | 88.550s | 5（另 NVENC/AMF 各失败 1 次） | 7 | 15,050,928 | -3.50% | 98.74 |
| 60s | 改造前 CPU 基线 | `a1-performance/c5aaeac3-…` | 245.848s | 12 | 17 | 30,852,569 | — | — |
| 60s | 改造后默认链（本机 QSV） | `after-default-final-c7294bab/fixture-60` | 97.972s | 5（另 1 次 NVENC 失败） | 7 | 33,562,139 | +8.78% | 97.49 |
| 60s | 改造后 CPU veryfast 回退 | `after-cpu-60-final-ca19d01f/fixture-60` | 113.040s | 5（另 NVENC/AMF 各失败 1 次） | 7 | 29,543,474 | -4.24% | 98.70 |

要点：

- 三组均满足体积 ≤ 基线 +15%、VMAF 平均 ≥95；所有成片实测 `yuv420p`，帧数/音轨/AAC 尾差断言全部通过（15/30/60 基准 `passed=true`）。
- 默认链在本机实测真实执行 `h264_nvenc` 失败（`Cannot load nvcuda.dll`）→ `h264_qsv` 成功，随后 4 个 core 和 final 均复用 QSV；CPU 回退链实测 `h264_nvenc` 失败 → `h264_amf` 失败（`amfrt64.dll` 不可用）→ `libx264` 成功并复用；报告中的 attempts 与 timing 日志均可核对。
- 60 秒 QSV 墙钟 97.972s，明显快于 CPU veryfast 回退 113.040s（快 15.07s，约 13.3%）；30 秒亦快 7.51s（8.5%）。15 秒复测两者接近（75.331s vs 75.157s，属于短样本系统启动波动；首轮诊断运行 default 54.012s / CPU 70.556s）。本机未出现核显 QSV 在 60 秒长片仍慢于 CPU veryfast 的情形，维持既定顺序 `NVENC → QSV → AMF → CPU` 不需要改排序。
- 30 秒 CPU 回退的 60 秒兄弟场景首次运行在 archive 提交重命名处遇到本机已知瞬时 `EPERM`（未进入渲染，见 `after-cpu-final-4d0ca640/fixture-60/benchmark.json` 的失败记录）；以 `after-cpu-60-final-ca19d01f/fixture-60` 重跑通过，失败记录保留未删除。
- 探针/编码计数：每个 4 段生产导出为 7 次 ffprobe（task-service 1 + validate_plan 同源缓存 1 + 4 个 core 轻量容器检查 + final 完整 `-count_frames` 1）和 5 次成功视频编码（4 core + final 1）；性能 timing 中 `ffmpeg.encode` 事件数含失败尝试，因此默认链显示 6 条、CPU 回退显示 7 条。

## 回归与验证状态

- Python 全量回归（`node tests/ui-stage7-unit-regression.cjs python`，报告 `tests/.cache/stage7/0121bfd1-f8be-410b-832e-933aecaeb896/`）：107 tests / 102 pass / 5 errors，5 项与 A2 验收确认的本机环境差异完全一致（`test_caption_presentation` 1、`test_music_fade` 1、`test_stage5_media` 2、`test_stage6_plan` 1，均为 `AAC呈现终点未完整覆盖口播`，FFmpeg 8.1.2 本机差异）；生产尾差/AAC 断言未放松。新增 A3 9 项测试全部通过（含真实 ffmpeg 直连/回退合成与 xfade 兜底）。
- Node 全量回归（`node tests/ui-stage7-unit-regression.cjs node`，报告 `tests/.cache/stage7/49834477-796d-4dcf-af75-f8b989e10e71/`）：退出码 0，245 tests / 244 pass / 0 fail / 1 skip（沿用既有 stage3 黄金夹具缺失 skip），耗时 517.6s。
- 真实转场/标签核对：60 秒默认链（QSV）与 CPU 回退成片各实测 3 个连续转场 `fade` / `slideleft` / `zoomin`，每个 `effectiveFrames=15`，边界帧 450/900/1350；`inspect_label_boundaries` 核对帧 0/449/450/899/900/1349/1350/1799 全部 `expected_stage == matched_label_stage`，证据写入各自 `fixture-60/boundary-check.json`。
- 编码器参数实测：`tests/.cache/a3-encoder-options/` 用同一 FFmpeg 直接执行三套参数，`h264_qsv` 退出 0 并产出 360×640 yuv420p MP4；`h264_nvenc` 失败原因为 `Cannot load nvcuda.dll` + `Error while opening encoder`；`h264_amf` 失败原因为 `DLL amfrt64.dll failed to open` + `Failed to create hardware device context (AMF)`，均非选项解析错误。
- 待真机核验：RTX4060 真机 NVENC 成功编码（仅本机验证了 NVENC 失败回退；NVENC 参数、yuv420p 与错误分类由单测/代码保证）；AMD AMF 真机成功编码（仅验证了 AMF 不可用失败回退到 CPU）。

## 改动文件清单

- 生产代码：`src/app/video_encoder.py`（新增）、`src/app/wav_io.py`（新增）、`src/app/stage6_transitions.py`、`src/app/stage6_audio.py`、`src/app/multistage_media.py`、`src/app/desktop/core/narration-service.cjs`、`src/app/desktop/core/task-service.cjs`。
- 测试与基准：`src/app/tests/test_a3_fast_export.py`（新增）、`src/app/tests/a3-fast-export.test.cjs`（新增）、`src/app/tests/a3-fast-export-benchmark.cjs`（新增）、`src/app/tests/a3-quality-compare.cjs`（新增）、`src/app/tests/test_stage6_plan.py`（更新 chunks 证据断言）。
- 文档：本文件、`docs/development-plan.md`。

## 复测入口

工作目录 `src/app`，复用现有依赖与 `runtime.local.json`，不安装依赖：

```powershell
# 改造前/后同口径对照（串行执行，不与全量回归并跑）
node tests/a1-performance-baseline.cjs --provider=fixture --durations=15,30,60
node tests/a3-fast-export-benchmark.cjs --durations=15,30,60 --label=after-default
node tests/a3-fast-export-benchmark.cjs --durations=15,30,60 --label=after-cpu --chain=h264_nvenc,h264_amf,libx264
node tests/a3-quality-compare.cjs --before=<基线final.mp4> --after=<对照final.mp4> --label=<label>
# 全量回归
node tests/ui-stage7-unit-regression.cjs node
node tests/ui-stage7-unit-regression.cjs python
```

## 遗留与边界

- `render_legacy`（version 1 兼容计划）、`media_prototype.py` 旧单阶段路径及 `desktop/main.cjs` 预览转码直连 FFmpeg 未纳入 A3 硬件回退链；A3 修改生产 v2 导出与共用预览链路。
- 超过 16 个所需阶段仍走逐 chunk 兜底（保留原有二次编码层与分段文件）；常规 4–5 段走 direct 单次最终合成。
- RTX4060 / AMF 真机成功路径未在本机核验，详见上节。
- 不触碰 B（封面/平台选择）与 C（共享标签 PNG）；本次仅在 `feat/fast-export-a3` 本地提交，不合并到 main，不替换正式安装包。
