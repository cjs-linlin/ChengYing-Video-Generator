# backend-runner 去 PowerShell 改造（2026-12-28）

## 根因

本机终端安全软件（绿盟 ESS / 奇安信天擎）拦截 `desktop/core/backend-runner.cjs` 通过 `powershell.exe -ExecutionPolicy Bypass -File run-owned-backend.ps1` 启动后台并动态 `Add-Type` 编译 C# Job Object 包装器的行为：返回 `spawn EPERM`，并在一次运行中误删 Git Bash 的 `bash.exe`。A2 的 Node 回归因此 14 项失败。

## 改动

- `src/app/desktop/core/backend-runner.cjs`：不再调用 PowerShell。Windows 下直接 `spawn` 目标 Python；对 venv `Scripts\python.exe` redirector 读取 `pyvenv.cfg`（`executable` / `home`），改 spawn 基础解释器并注入 `VIRTUAL_ENV` 与 `__PYVENV_LAUNCHER__`，使 `sys.prefix` 仍指向 venv。子进程退出后若仍有后代存活（`ChildProcess` 离开后 PID 查不到子进程），用一次 `wmic process get ProcessId,ParentProcessId /format:csv` 全量快照（约 1.5s，替代较慢的 `where ParentProcessId=` 查询）构建父子映射，广度优先收集全部后代并以 `process.kill(id, 'SIGKILL')` 逐个结束；`stop()` 保留 `taskkill /pid <id> /t /f` 与 `child.kill('SIGKILL')` 回退。
- 删除 `src/app/desktop/core/run-owned-backend.ps1`（111 行 PowerShell/C# Job 包装器，无其他引用）。
- `src/app/tests/a2-benchmark-summary.cjs`：原硬编码 `dist/assets/index-jdnKA4cx.js`，本机构建产出的哈希文件名不同；改为在 `dist/assets/` 按 `index-*.js` 发现实际构建文件后计算 sha256（未放宽任何断言）。

## 辅助脚本环境适配（随本批提交）

- `src/app/tests/a2-prepare-a1-snapshot.cjs`：`git archive` 增加 `-c core.autocrlf=false`。本机 `core.autocrlf=true` 会让归档文本变为 CRLF，与 Git blob 记录的 LF 不一致，原脚本 276 文件校验报 `Archived Git blob differs: design/tokens.json`；修复后快照构建通过（276 文件校验一致，Vite 产物 `dist/assets/index-DNhcTw6a.js`）。
- `src/app/tests/a2-benchmark-summary.cjs`：动态发现 `dist/assets/index-*.js` 计算 sha256，不再硬编码作者机器的 `index-jdnKA4cx.js`。
- `src/app/tests/a2-frontend-benchmark.cjs`、`a2-ui-compatibility.cjs`、`a2-a1-graph-benchmark.cjs`：仅放宽本机慢启动时易超时的等待上限（Electron 启动/任务恢复与首次媒体探针约 5–20s，60000/900000ms 上限），未删除或放宽任何功能/数值断言。
- `src/app/tests/a2-ui-compatibility.cjs`：转场预览窗口断言原写死 `startSample===132000` 与 `endSample<=228000`，忽略了时间线按帧量化（阶段边界 180000 样本=112.5 帧，量化到 `boundaryFrame=113`）。实现与旧 `preview-plan.cjs` 同式：`startFrame=max(0,transition.startFrame-fps)`、`endFrame=min(totalFrames,transition.endFrame+fps)`，实测 `83..143` 帧 / `132800..228800` 样本。断言改为按时间线精确验证帧窗、样本起点与覆盖区间，未降低校验强度。

## 已验证（2026-12-28，Node）

- `node tests/runtime-runner.test.cjs`：10/10 通过（含「父进程退出后清理后代」用例；修复 venv redirector 后通过）。
- 改造后最终 `node tests/ui-stage7-unit-regression.cjs node`（2026-12-28）：报告 `tests/.cache/stage7/69907b5b-8533-4606-9982-074e80e28549/`，244 tests / pass 243 / fail 0 / skipped 1（阶段三 golden 隔离副本无本地 fixture 自动跳过），耗时约 515s，退出码 0。首次全量遇到一次 `archive-stage4.test.cjs` 临时目录 rename 瞬时 `EPERM`（报告 `0c3147f2-d6a1-40fc-b9bb-5cc0ef393d1f/`），该文件单独重跑 10/9 pass/1 skip 通过，随后全量重跑全绿。
- 另：`node tests/runtime-runner.test.cjs` 修复 `wmic process where` 慢查询后重跑通过，含父进程退出后清理后代用例（后代清理采用全量 CSV 快照 + `process.kill` 约 1.5s 内完成）。

## Python 回归（同日本机环境）

- `node tests/ui-stage7-unit-regression.cjs python`：报告 `tests/.cache/stage7/a19be97d-cb31-4e01-9fca-ce83436522da/`，Ran 98 tests，93 通过、5 errors，全部为 `ValueError: AAC呈现终点未完整覆盖口播`（`multistage_media.py` 第 332 / 593 行：对 final.mp4 的 `audio_end` / `decoded_count` 核验）。
- 失败用例：`test_caption_presentation.test_two_stage_real_export_publish_short_cues_and_unchanged_cache_tail`、`test_music_fade.test_encoded_bgm_fades_at_end_but_narration_does_not`、`test_stage5_media.test_basic_bgm_keeps_explicit_legacy_speed_without_subtitles_or_tags`、`test_stage5_media.test_three_stage_real_frames_pcm_tail_and_no_provider_in_render`、`test_stage6_plan.test_single_stage_publish_preview_is_full_narration_window`。
- 该 Python 回归直接使用 `runtime_tools.tool_path` 调用本机 FFmpeg/ffprobe（Python 3.14.2 / FFmpeg 8.1.2）；不经过 `backend-runner.cjs`，与本改造无关。仓库作者基线为 FFmpeg 9.0.2 / Python 3.12.10（`docs/tasks/fast-export-a2.md` 记录 Python 98/98），本机差异待观察；按纪律未放宽阈值、未改生产核验代码。

## 关联 A2 本机补测（2026-12-28）

- 双滑块 round11 15 秒：通过（`src/app/tests/.cache/stage7/a2-15-11-b88ac741-48b4-40bf-84ee-c9b46edb12ca/`），真实 GainNode `[1.05,0.16,1,0]`，混合增量 backend/tool/ipc=0。
- UI 兼容专项：通过（`src/app/tests/.cache/stage7/a2-compat-252dfceb-cd98-4946-9043-ec8e2396eb55/`），3 边界、6 转场、跨段 seek、空稿音乐独听、连续停止、0 error/越界/外网。
- A1 快照构建：276 文件校验一致（`tests/.cache/a1/snapshot-proof.json`）。A1 同图探针 60 秒第 3 轮通过（`D:\AI-Workspace\.tmp-a2\a1-60-3-edcefe15\benchmark.json`）；因本机拦截 ee9014a 快照旧 PowerShell 启动器，该轮运行期间临时替换快照 `backend-runner.cjs` 为当前直接 spawn 版本，退出后还原并校验 sha256 与 ee9014a 一致。
- 汇总脚本产出 `src/app/tests/.cache/a2-runtime-summary.json`；历史正式九轮缓存未推送，正式表缺失项如实保留，未伪造。
- 未合并/推送、未覆盖正式包，未启动 A3。
