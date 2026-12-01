# 阶段 1 独立实际测试

- 日期：2026-12-01；角色：`/root/stage1_independent_test`，未参与本阶段实现和代码审查。
- 受测目录：`D:\AI-Workspace\Projects\短视频工具\src\app`；分支：`feat/stage1-render-core`；HEAD/原始基线：`bb9967cb2e916f5eaf68af635ca2de591cdbfb8f`。受测对象是当前未提交差异，HEAD 本身不包含阶段 1 实现。
- 输入：项目 `AGENTS.md`、`stage1-brief.md`、`stage1-decision.md`、`stage1-delivery.md`、已通过的 `stage1-review.md`，以及软件开发技能的独立测试角色、操作测试和测试规则。
- **结论：阶段 1 已授权的无 GUI 测试范围通过，未发现新增阻断缺陷。** 全量 Node 36/36、Python 27/27、前端构建通过；独立追加探针 14 项通过。另保留一次时长断言失败及基线对照证据，确认它是既有时长边界。GUI、真实网络 TTS 和冻结包等未执行项见下文，不能据此宣称完整产品或安装包验收完成。

## 环境、数据与版本锚点

Windows 11 `10.0.26300`，Node `24.19.0`，Python `3.12.10`，FFmpeg/ffprobe `9.0.2`，Vite `7.3.7`。实际列出 FFmpeg 滤镜确认 `subtitles`、`scale` 可用。没有安装依赖、联网请求 Edge、控制用户电脑、打开 GUI、提交、推送或合并。

本测试者新增探针、日志、合成输入与结果统一位于 **工程下** `src/app/tests/.cache/stage1/tester/`，该目录已由 Git 忽略；不是项目根 `tests/.cache/stage1/tester/`。TEMP/TMP 指向其 `tmp/` 子目录。既有 headless 测试另外写入项目根 `tests/.cache/stage1/headless-*/` 与 `headless-result.json`；旧 IPC 集成的临时数据受 TEMP/TMP 隔离并由既有测试清理。本轮没有访问真实用户任务或素材库。

自建输入为 2 秒、384×216、10 fps 的 testsrc2 视频，0.95 秒正弦配音、0.4 秒背景乐和 RGBA 标记图；Provider 仅在 tester 缓存中的 Python bootstrap 内替换，生产 Provider/CLI 没有增加测试模式。真实执行当前媒体代码、FFmpeg、Pillow 和 Windows Job 包装器；IPC 检查用 Electron mock，不会启动真实 Electron 窗口或执行 shell.openPath。

`tested-version.json` 保存 16 个业务/测试文件的 SHA-256，测试结束再次核对 16/16 未变。关键锚点如下：

| 文件（相对工程根） | SHA-256 |
| --- | --- |
| `desktop/core/backend-runner.cjs` | `46AB10539D077FA1BD2CB55E69D284E291AE32FB51A44570589D84B831EC1451` |
| `desktop/core/run-owned-backend.ps1` | `AEF965C4EB98539168D1AE5115F3F70329A853484EF799D657FF93675490DAAD` |
| `desktop/core/runtime-locator.cjs` | `20B2C488C9D674165CCF5AB70137BD3EDD58737B4EA39885CDDA05E8A46D9F8B` |
| `desktop/core/task-service.cjs` | `BA2CEC4DE709235A1C5E0F1D0CD2AA004EC0357C0E840D4B26D2C3B9C2B89652` |
| `tests/runtime-runner.test.cjs` | `D03587A084104C8E72E110C76D3FC2C40F32C208DDB4A7B23148C24B3997370E` |

运行器测试文件较初版审查报告多了主控追加的字面 argv 断言，当前独立全量测试包含这些断言；上述三个运行器业务文件哈希与最终代码审查一致。完整锚点见 tester 缓存 `tested-version.json`，不将文档更新时间当成业务版本。

## 执行命令与权限

工作目录均为 `src/app/`。实际媒体、asyncio 和自有后台取消验证使用受控提升权限，规避本执行环境已知的受限 asyncio/taskkill 阻滞；前端构建、读取、静态检查使用普通权限。没有修改业务事件循环。

测试前设置：

```powershell
$testRoot = Join-Path (Get-Location) 'tests/.cache/stage1/tester'
New-Item -ItemType Directory -Force -Path (Join-Path $testRoot 'tmp') | Out-Null
$env:TEMP = Join-Path $testRoot 'tmp'
$env:TMP = $env:TEMP
$env:PYTHONUTF8 = '1'
$env:PYTHONDONTWRITEBYTECODE = '1'
$runtimeConfig = Get-Content -LiteralPath 'runtime.local.json' -Raw | ConvertFrom-Json
$env:STUDIO_FFMPEG_PATH = $runtimeConfig.ffmpegPath
$env:STUDIO_FFPROBE_PATH = $runtimeConfig.ffprobePath
```

执行入口（完整输出分别保存到对应日志）：

```text
node.exe --test tests/*.test.cjs
.venv/Scripts/python.exe -m unittest discover -s tests -p 'test_*.py' -v
npm.cmd run build
node.exe tests/.cache/stage1/tester/independent-probe.cjs
.venv/Scripts/python.exe -B tests/.cache/stage1/tester/baseline-compare.py
.venv/Scripts/python.exe -B backend_entry.py font --font C:\Windows\Fonts\arial.ttf
git diff --check
```

基线对照命令还将配置中的 FFmpeg 目录前置到该测试进程的 PATH，以运行旧版仅按命令名查找工具的代码；没有再次修改用户/系统 PATH。PowerShell AST 检查分别解析 `desktop/core/run-owned-backend.ps1` 与 `打包本地应用.ps1`，均为 0 个解析错误。

## Node 全量回归

**通过：36/36，失败/跳过/取消均为 0，约 21.55 秒。** 证据：tester `node-full.log`。

覆盖共享无 Electron 入口的真实 MP4/SRT/三封面、旧 IPC 的合成/素材快照/平台恢复与草稿/独立编辑/重开/导出/旧任务/取消；既有素材库并发、任务删除边界、导出名称与同名不覆盖、视频选择回归。运行器包含工具绝对路径、无效覆盖报错、按需定位、UTF-8/字面 argv、进度回调异常、启动错误、非零退出、启动前/活动取消、超时、父退出后代清理与 taskkill 失败回退。任务服务包含请求快照、部分封面失败、媒体/封面取消、同任务锁、损坏编辑 JSON 不改原封面及第二次提交失败回滚。

其中任务服务的纯单元用例使用替身 runner，只作为状态/存储边界证据；真实媒体证据来自本次独立重跑的 headless/IPC 回归和下列追加探针。

## Python 全量回归

**通过：27/27，约 11.07 秒。** 证据：tester `python-full.log`。

覆盖真实封面字体/透明度/IP 位置尺寸/标题效果/UTF-8、旧平台记录损坏保护与未知字段保留、Runtime 工具优先级与缺失提示、字幕分段/数值 token/缺字拒绝、实际字幕蒙版像素，以及 Provider 音频/100ns 事件/rate/语音列表/试听契约。关闭字幕且无时间事件成功；开启字幕缺失或不完整事件清楚失败；有效事件生成真实 SRT。受控 Fake Edge stream 不构成真实 Edge 服务联网测试。

## 前端构建

**通过。** `npm.cmd run build` 实际完成，1620 个模块，约 20.84 秒；证据：tester `build.log`。仍有既有的压缩后 chunk 超过 500 kB 提示，本阶段没有改变拆包策略。构建成功不替代桌面界面交互或视觉验收。

## 独立 Job 与取消边界探针

本测试者自行新增 `finite-tree.py` 和 `independent-probe.cjs`，没有复用审查者探针。writer 原定有限运行 15 秒，每 40 ms 写一次文件；全过程另启动一个无关同程序 Node，并在四种终止场景后检查它仍存活。探针最终主动终止自己的无关对照进程。

| 验收条件 | 步骤与预期 | 实测结果 | 证据与结果 |
| --- | --- | --- | --- |
| 后台父进程先退出 | Python 父进程创建 writer 后提前正常退出；应主动关闭后代而不等 15 秒自然结束 | 1678 ms 完成，父/writer PID 均不存在；返回后 600 ms 标记文件稳定，无关 Node 存活 | `independent-result.json`，通过 |
| 活动取消 | writer 报 ready 后 AbortController 取消；应以 AbortError 返回且清理后代 | 1152 ms 完成，父/writer 均不存在；返回后 600 ms 无新写入，无关 Node 存活 | 同上，通过 |
| taskkill 失败回退 | 仅在独立进程内对 taskkill execFile 注入 EACCES；真实包装器与后台照常执行 | 708 ms 完成，保留注入错误进度，父/writer 均不存在，600 ms 文件稳定，无关 Node 存活 | 同上，通过 |
| 超时 | 活动父/writer 不自然退出，配置 2500 ms 超时 | 3112 ms 收束，BACKEND_TIMEOUT；父/writer 均不存在，600 ms 文件稳定，无关 Node 存活 | 同上，通过 |
| 字面 argv 与 UTF-8 | 通过真实包装器传空串、中文空格、双引号、尾反斜杠、换行和命令符；发送大 JSON | 6 个参数逐项相等，200043 字节 stdin JSON 完整回传，没有把参数解释为 shell 命令 | 同上，通过 |

这里只终止本次持有的进程/Job，没有扫描或按程序名终止其他进程。600 ms 稳定观察加 PID 消失是本次实际证据，不宣称穷尽任意系统策略、其他操作系统或所有启动竞态。

## 独立真实媒体与兼容链路

最终追加探针 **14/14 通过**。证据：tester `independent-probe.log`、`independent-result.json`。最终数据根为 tester 下 `independent-run-1796103893990/`。

| 验收条件 | 步骤、输入与预期 | 实测 | 结果 |
| --- | --- | --- | --- |
| 无 Electron 公共入口 | 改 cwd 到独立根，直接调用 TaskService，启用字幕/BGM/三平台 | 真实 H.264 1920×1080 + AAC MP4；ffprobe 报告和磁盘 report 一致；FFmpeg 完整解码到 null 成功；SRT 含输入全文 | 通过 |
| 三平台封面 | FFmpeg 原片截帧 + 当前 Pillow 逻辑，带独立 RGBA 标记 | 均为可解析 JPEG，小红书 1080×1440，抖音/视频号 1080×1920；像素方差和分别约 12666/12559/12559 | 通过 |
| 媒体内容查看 | 本测试者查看小红书、抖音 JPG 及实际 MP4 的 0.3 秒帧 | 标题“独立测试封面”、右下标记可见；视频画面与字幕“独立测试真实视频”可见，无空白/损坏 | 通过；这是媒体产物查看，不是 GUI 截图验收 |
| 单平台失败 | 抖音后台返回受控非零退出，其他平台仍运行实际封面后台 | 小红书/视频号成功；仅返回抖音警告；task.json 仍 completed；没有顶层 cancelled | 通过 |
| 封面阶段取消 | 先生成实际无字幕视频和首个平台；第二平台运行可写后代后取消 | 无时间事件仍成功输出真实视频，subtitle_events=0 且无 SRT；保留首封面，coverCancelled=true，task.json 仍 completed，无顶层 cancelled；后续平台未制作 | 通过 |
| 取消收尾 | 媒体 Provider 等待期间取消；封面取消亦核对 | 媒体返回 AbortError、记录 cancelled；后台 PID 消失，任务锁可重新获取；两类取消返回后 600 ms 对任务树的文件集合、mtime、size、SHA-256 均稳定 | 通过 |
| 启用字幕缺时间事件 | 使用同一无网络 Provider 返回真实音频和空事件，通过 Node→实际 Python 链路 | 明确拒绝字幕生成，没有将其当无字幕成功 | 通过 |
| 封面异常后旧 IPC 可见 | 用真实 main.cjs + Electron mock 分别 load-task 打开部分失败、封面取消任务，再 export-deliverables | 两者 result.video 可用且保留警告；实际导出的 MP4 SHA-256 等于任务成片；只导出已有封面 | 通过 |
| 旧任务/旧导出 | 建 completed 旧 task.json，无 assets/platforms，实际成片沿用合成产物 | 原 load-task 正常打开，taskAssets 缺省保持；export-deliverables 实际写出同字节 MP4 | 通过 |
| 原片和输入素材不变 | 全部追加链路前后比较视频、配音、BGM、标记图 SHA-256 | 四项字节一致；没有移动或删除源文件。原片 SHA-256 为 `e89535dba634834662dcf1e46fe05f2d3c0f13fd4ad467bdc63c1d5e6c66a09e` | 通过 |

部分失败、封面取消任务分别为 `2026-12-01T05-45-10-509Z-4df0cdf3`、`2026-12-01T05-45-16-740Z-7822e772`。正常成片任务为 `2026-12-01T05-45-04-346Z-69e06a0e`，其媒体/封面路径完整记录在 JSON 中。实际查看的成片帧另存 tester `video-frame.jpg`。所有产物均为本轮隔离数据。

## 时长断言失败与基线复核

第一次独立追加运行自行设置了“输出容器时长与配音差小于 0.2 秒”的探测断言，**实际失败**：2 秒/10 fps 视频配 0.95 秒音频，成片视频/容器为 1.20 秒，音轨 0.95 秒，差 0.25 秒。失败未删除，见 tester `independent-first-failure.json`、`independent-first-failure.log` 和首轮 `independent-run/` 产物。

随后从 Git 原始基线提取 `media_prototype.py` 到 tester 缓存，在内存替换其原 synthesize 为相同本地音频/事件，其他旧媒体流程不改，使用相同视频、BGM、比例与参数真实合成。基线与当前的 `source_seconds=2`、`voice_seconds=0.95`、`speed=1.9047619047619047`、`output_seconds=1.2`、视频/音轨时长、宽高全部相等。证据为 `baseline-compare.py`、`baseline-media.py`、`timing-baseline-comparison.json`、`timing-baseline-comparison.log`、`baseline-output/`。

因此它属于已确认保留的 speed/PTS/帧率策略边界，没有阶段 1 新增回归。没有通过扩大容差宣称时长问题解决；后续追加验收改为核对报告与实际流信息、实际解码和本阶段行为。该 0.25 秒样本应交给阶段 5 对齐工作，不再扩测其他极端长短比，也没有更改业务算法。

## 新 PowerShell 包装器与打包边界

`run-owned-backend.ps1` 已在本次每个真实 Windows runner 调用中实际执行，并通过独立 Job、字面参数、UTF-8 通道探针和 AST 解析。它位于现有 `electron-builder.yml` 的 `desktop/**` 收录范围；`asar:false` 保持，安装配置继承基础配置。当前 `backend_entry.py` 静态导入业务模块，业务模块静态导入新增 `tts_provider.py`/`runtime_tools.py`。

开发 Python 的 `backend_entry.py font --font C:\Windows\Fonts\arial.ttf` 实际以 0 退出，日志为 `backend-font.log`。检查 `importlib.util.find_spec('PyInstaller')` 为 false；没有安装它，没有将静态导入/文件收录或开发 Python 入口冒充冻结成功。

## 未执行与不适用

| 项目 | 状态 | 原因与影响 |
| --- | --- | --- |
| 真实 Electron GUI、视觉布局、鼠标键盘交互、真实窗口关闭体验 | 未执行 | 用户未授权电脑控制；本次仅改核心及 Vue 编排逻辑。mock IPC 和媒体产物查看不替代 GUI 验收 |
| 真实 Edge 网络连通、真实音色服务质量 | 未执行 | 本轮禁止联网 TTS，使用受控 Provider/Fake stream；不能据此保证服务在线或真实网络取消表现 |
| 冻结后台、完整安装包、干净机器 | 未执行 | 当前 PyInstaller 缺失且禁止安装依赖；包装器在其他系统/组织策略下的兼容性仍须相应环境实测 |
| 完整时长对齐、复杂起点/帧率/极端长短比 | 本轮不适用 | 已明确在阶段 5；本报告保留一个基线一致的 0.25 秒边界样本 |
| 新模板页、secrets、第三方厂商、归档/meta、完整 CLI/Skill | 本轮不适用 | 未获阶段 1 实施授权，没有以测试名义扩展 |

## 资源与接续

本测试者只新增本报告和被忽略的 tester 缓存探针/日志/合成产物；未修改业务源码或既有测试。`git diff --check` 通过，仅有仓库既有 LF→CRLF 提示，没有空白错误。最终 manifest 16 个文件在测试期间没有变化。没有提交或修改 Git 历史。

后续若业务文件、取消/Job 契约变化，应对受影响版本复测；若只更新交付文档，可引用本报告的当前工作树锚点。正式 GUI 验收、冻结包验证与阶段 2–5 由用户授权后分别开展。
