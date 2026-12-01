# 阶段 1 独立代码审查

- 日期：2026-12-01；审查者：`/root/stage1_code_review`，未参与实现。
- 基线/当前 HEAD：`bb9967cb2e916f5eaf68af635ca2de591cdbfb8f`；分支：`feat/stage1-render-core`。本次审查对象是相对该基线的未提交业务差异与新增测试，不能把 HEAD 当作已包含这些改动的提交。
- 输入：项目规则、`stage1-brief.md`、`stage1-decision.md`、`development-plan.md`、`需求状态.md`，以及软件开发技能的代码审查/质量规则。
- 范围：`desktop/main.cjs`、`desktop/core/*`、`src/App.vue` 逻辑、Provider/字幕与工具定位、平台封面保存、打包脚本及本阶段测试。未启动后续模板/凭据/归档/CLI 阶段。
- 最终结论：**代码审查通过，可进入独立测试**。首轮发现的 P1 进程树取消问题及按需定位建议均已修复并独立复审；当前没有待修阻断项。此结论只针对阶段 1 当前工作树，不代表 GUI/冻结包或五阶段产品全部验收。

## 确证缺陷（已修复）

### R1 / P1：父进程先退出或 taskkill 失败时，取消无法停止已有后台写入（已关闭）

初次审查位置：`src/app/desktop/core/backend-runner.cjs:14`、`:16`，及等待 `close` 的收尾。`stop()` 在 `child.exitCode !== null` 时跳过清理，但 Python 子进程的后代可能仍占有 stdout/stderr 管道；`taskkill` 回调也丢弃全部错误。取消与超时均使用此路径。

用户影响：用户按取消或退出工作台后，实际 worker/FFmpeg 后代可继续写入；后台不自行退出时，`runBackend`、任务锁及退出等待会一直挂起。这不符合阶段 1 已确认的“停止本次进程树并等关闭”条件。该问题没有在首轮只测活动父进程的用例中暴露。

独立实测（只写 `src/app/tests/.cache/stage1/reviewer/`，无 GUI、无网络、后代均有限时自退）：

| 场景/证据 | 实际结果 |
| --- | --- |
| `parent-exit-probe.cjs` + `finite_tree.py`；`parent-exit-result.json` | Python 父进程先退出，后代仍持有 stdio。后代报告 ready 后取消，取消后仍写入 14 次；最后一次在取消后 1415 ms，runner 等待 1535 ms 才以 AbortError 返回。 |
| `kill-failure-probe.cjs`；`kill-failure-result.json` | 独立进程内注入 `execFile` 的 EACCES 回调，模拟 taskkill 拒绝；没有实际发送终止命令。取消后仍写入 14 次，最后一次在取消后 1517 ms，runner 等待 1619 ms 才返回，EACCES 原因丢失。 |

复现入口（工程目录 `src/app/`）：`node tests/.cache/stage1/reviewer/parent-exit-probe.cjs` 与 `node tests/.cache/stage1/reviewer/kill-failure-probe.cjs`。受当前执行环境限制，这两项在受控提升权限后执行；没有访问真实用户素材、任务或外部服务。最初使用 Node 作为中间父进程时未复现；改成实际后台使用的 Python/subprocess 后复现，未将失败的初次实验当作证据。

复审条件：父进程提前退出后仍能收束其后代；taskkill 失败有明确处理/可观察原因；取消或超时结束后不再写入且锁已释放；活动父进程正常取消、超时、启动错误和未取消成功场景保持通过。清理必须限定本次拥有的进程，不扩大为按程序名杀进程。最终修复与实际结果见下文。

## 待证风险与验收缺口

- 最终 Windows 包装器使用 Windows 10+ 的创建时 Job 关联；本次在当前 Windows/Node/Python 环境实测，未把它泛化为其他操作系统、企业限制策略或干净机器的兼容性证明。它使用系统 PowerShell/编译器且每次后台调用增加启动开销，没有安装外部二进制依赖或常驻进程；尚无 GUI 体验延迟实测。
- GUI 视觉、真实窗口交互、真实 Edge 联通、本次冻结后台执行、完整安装包和干净电脑验证未执行。PyInstaller 缺失，静态导入/打包清单只能证明收录路径，没有冻结成功证据。
- 本阶段保留原时长算法；复杂起点/帧率和极端长短比的完整对齐不在本次通过范围。没有把主控短样本的时长检查泛化成全部媒体验证。

## 可选建议（已处理）

- 首轮指出 `backend('platform')` 不应额外要求 ffprobe。当前实现已按 action 只解析必要工具，并新增显式无效 ffprobe 不阻塞 platform 的断言；独立回归通过。当前没有其他需单独处理的可选建议。

## 需求、代码与测试核对

- 公共核心没有 Electron/Vue 依赖，任务根/数据根/runtime/runner 从入口注入；IPC 在异步工作前固定本次源路径及深层设置，Vue 自动封面循环已移除。
- 旧 task.json、素材快照、平台配置素材与未知编辑字段、原 IPC 字段仍有兼容链；自动封面部分失败/取消保留 completed+report，不返回会隐藏已有视频的顶层 cancelled。
- Node 单平台保存先读旧 JSON、暂存生成的 JPG/JSON，再提交，第二次提交失败有局部回滚；本次没有发现需要新增归档事务框架的依据。
- Provider 统一试听/正式生成，SRT 留在媒体层；关闭字幕不调用字幕构建，开启字幕无/不完整时间事件明确失败。测试 bootstrap 只在 tests，没有生产测试开关、真实第三方适配或凭据写入。
- Node 新模块位于既有 desktop/** 收录范围；Python helper/Provider 由业务静态导入。打包脚本复用定位器与本地许可证参数，没有下载、安装依赖或修改工具来源。

## 本审查者实际执行

- 检查相对基线的业务差异、全部新增核心与 Provider/工具模块、相关调用方与新增/迁移测试；`git diff --check` 通过。
- 普通 Node 定位器实际返回本机可用 FFmpeg/ffprobe 绝对路径；该路径来自本机运行配置，不是业务硬编码默认值。
- `node --test tests/task-service.test.cjs` 独立重跑 7/7 通过，涵盖冻结请求、部分封面失败、封面/媒体取消、同任务锁、损坏旧记录和提交回滚。此组用替身 runner，不作为真实 MP4/JPG 证据。
- 上述两项有限子进程探针独立复现 R1；未修改业务代码或既有测试。仅新增本报告和被忽略的 reviewer 隔离探针/结果。旧结果数字保留在本报告与审查工具记录；同名短探针结果在复审时重新执行，最终修复证据使用另外命名的结果文件。
- 主控报告的 34 Node、27 Python、build 通过另见 `stage1-delivery.md`，本报告没有将它们冒充审查者重跑结果。修复后这些证据需要和新的业务版本关联。

## 复审记录

### 第一次修复：未通过

第一次修复在父进程退出或 taskkill 失败时读取 Win32_Process 快照。将探针自然退出时限延长至 10 秒后，父退出探针仍等到自然结束，未满足 `<8000 ms` 的断言；不能把旧短探针返回或未限时的绿色测试当作成功终止证据。

`direct-tree-snapshot.json` 实测：Node 拿到的启动根 PID 为 39568，实际脚本父 PID 为 24948；仍运行的 python 42324 的父 PID 为 24948，后代脚本 42896 的父 PID 为 42324。根 39568 与脚本父 24948 均已消失，单次快照无法还原中间链。PID 复用也限制了仅按 ParentProcessId 清理的安全性，微软的 [Win32_Process](https://learn.microsoft.com/en-us/windows/win32/cimwin32prov/win32-process) 明确说明此字段可能指向复用的编号。该方案已从业务代码移除。

### 最终修复：通过

复审覆盖 `backend-runner.cjs`、新增 `run-owned-backend.ps1`、`runtime-locator.cjs` 和新增两项运行器回归。短生命周期包装器创建独立 Win32 Job，设置 KILL_ON_JOB_CLOSE，并通过 STARTUPINFOEX/PROC_THREAD_ATTRIBUTE_JOB_LIST 在目标创建时关联 Job；没有“创建挂起目标后、加入 Job 前被取消”的普通窗口。Job 句柄不继承；stdin/stdout/stderr 继续传给实际后台。系统 taskkill 使用绝对路径，失败时通过自己持有的包装器句柄终止，Job 清理后代，不扫描或按程序名杀进程。创建时 Job 属性与适用版本已核对微软 [UpdateProcThreadAttribute](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute) 和 [创建时关联说明](https://devblogs.microsoft.com/oldnewthing/20230209-00/?p=107812)。

本审查者在最终文件上的实际复核：

| 验证 | 实际结果/证据 |
| --- | --- |
| `atomic-job-probe.cjs`，后代原定运行 15 秒 | 1214 ms 主动收束；父/后代 PID 均不存在，返回后 300 ms 文件稳定；另一个同程序自有进程继续存活。`atomic-job-result.json`。 |
| 参数与通道 | 空串、中文空格、内嵌引号、末尾反斜杠、换行与命令符均按字面 argv 到达；大 UTF-8 stdin JSON 完整回传。与上项同一结果文件。 |
| 仅对 taskkill 注入 EACCES，允许包装器真实执行 | 取消后 12 ms 返回，后代 PID 不存在，取消后零次写入，返回后 300 ms 文件稳定，进度保留原错误。`kill-failure-fixed-result.json`。 |
| `node --test tests/runtime-runner.test.cjs` | 独立重跑 9/9 通过；父退出回归 1472 ms 完成，小于自然退出 15 秒。启动错误、非零退出、UTF-8、进度异常、活动取消、超时和按需工具定位保持通过。 |
| 差异检查 | 最终 `git diff --check` 通过；没有修改共享技能、业务源码、既有测试、真实素材或用户任务。 |

探针目录均为 `src/app/tests/.cache/stage1/reviewer/`。这些检查验证本次后台生命周期与通道，不替代独立测试者的完整真实媒体回归或尚未授权的 GUI 验收。

最终关键文件 SHA-256（未提交工作树版本锚点）：

| 文件 | SHA-256 |
| --- | --- |
| `desktop/core/backend-runner.cjs` | `46AB10539D077FA1BD2CB55E69D284E291AE32FB51A44570589D84B831EC1451` |
| `desktop/core/run-owned-backend.ps1` | `AEF965C4EB98539168D1AE5115F3F70329A853484EF799D657FF93675490DAAD` |
| `desktop/core/runtime-locator.cjs` | `20B2C488C9D674165CCF5AB70137BD3EDD58737B4EA39885CDDA05E8A46D9F8B` |
| `tests/runtime-runner.test.cjs` | `D03587A084104C8E72E110C76D3FC2C40F32C208DDB4A7B23148C24B3997370E` |

追加复核：主控仅增强原 UTF-8 用例，使结果同时回传 `input/args`，并断言空串、中文空格、双引号、Windows/UNC 路径末尾反斜杠按字面传输；保留分块输出与进度回调异常断言。审查者核对该增强无问题，三个业务文件哈希与最终复审相同；此处更新测试哈希，不将本次静态复核称为重跑整套测试。

主控后续仅写交付文档时，无须重复代码审查；如果这些业务文件或取消/进程包装契约再次变化，应对受影响差异复审。
