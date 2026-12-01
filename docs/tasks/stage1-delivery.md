# 阶段 1 实施与验证记录

日期：2026-12-01；分支：`feat/stage1-render-core`；基线：`bb9967cb2e916f5eaf68af635ca2de591cdbfb8f`。
当前状态：阶段 1 代码实施、独立代码审查与授权的独立离线验证完成；GUI/真实 Edge/冻结包未验证。仅本阶段，不代表五阶段全部完成。

用户验收：2026-12-01 用户明确“阶段 1 验收通过”，认可 FFmpeg 截帧 + Pillow 封面方案，确认 0.25 秒尾差留到阶段 5，并授权先做本地阶段检查点提交，再启动阶段 2。用户验收不补造此前未执行的冻结包/真实服务测试。后续本机目录权限修复及 37 项回归见 `runtime-permissions-result.md`，一并纳入阶段 1 检查点。

## 交付范围

| 文件/入口 | 结果 |
| --- | --- |
| `desktop/core/runtime-locator.cjs` | 绝对路径定位开发 Python、冻结后台及 FFmpeg/ffprobe；可用环境变量与本地 JSON 配置，不依赖启动 cwd；语音/字体按需定位 |
| `desktop/core/backend-runner.cjs` | 统一 UTF-8 输入输出、进度、启动/退出错误、超时和单次取消，等待本次后台关闭 |
| `desktop/core/run-owned-backend.ps1` | Windows 自带 PowerShell/.NET 包装器，创建目标时通过 JOB_LIST 纳入本次 Job，父退出/取消时清理后代，避免 venv 中间进程退出后丢失血缘；不新增安装依赖 |
| `desktop/core/task-service.cjs` | 固定请求快照、原任务格式、素材复制、同任务锁、媒体校验、自动三平台编排与手动平台保存；封面失败保留有效视频 |
| `desktop/main.cjs` / `src/App.vue` | 原 IPC 适配公共核心；Vue 删除自动封面循环，展示核心警告；退出等待自己拥有的后台 |
| `tts_provider.py` / `voice_service.py` / `media_prototype.py` | Edge 为唯一实际 Provider，统一列表/试听/合成；Provider 只返回音频和可选时间事件，媒体层按需输出 SRT |
| `runtime_tools.py` / `platform_assets.py` | Python 使用统一工具路径；平台 JSON 在渲染前读取，保留未知字段；公共核心暂存并提交 JPG/JSON，捕获提交失败时回滚 |
| `打包本地应用.ps1` | 复用定位器，允许显式指定本地 FFmpeg 许可证；现有 desktop/** 和后台静态导入覆盖新增模块 |

封面无头渲染方式已明确并实际执行：FFmpeg 读取原片帧，Python/Pillow 绘制平台尺寸、蒙版、标题和 IP。没有使用 GUI 截图、启动窗口或浏览器。

本阶段继续引用原片原路径，不实现阶段 4 的新归档；没有移动/删除原片逻辑。没有 secrets 保存、模板页、配音连接页、第三方厂商、四输入 CLI 或 Skill 安装。用户要求的后续阶段简化保存在需求与开发计划中。

## FFmpeg 环境修复

- 失效项：用户 PATH 中旧 WinGet FFmpeg 8.1.2 目录不存在。
- 处理：仅替换该用户级项，复用本机已有 `D:\AI-Workspace\Projects\录屏剪辑工具\src\app\tools` 的工具，未修改系统级 PATH、未下载软件。
- FFmpeg 与 ffprobe 均为 9.0.2，subtitles/scale 滤镜可用。
- 备份/结果：项目根 `tests/.cache/stage1/ffmpeg-path-before.json`、`ffmpeg-path-result.json`，不入 Git。
- 本机绝对路径仅写入被忽略的 `src/app/runtime.local.json`，没有成为业务默认值。新终端读取更新后的用户 PATH；旧 Codex 进程可能保留旧环境，应用可使用明确运行配置。

## 主控实际验证（首轮及修复回归）

工作目录为 `src/app/`，复用既有依赖，未安装依赖。Node 24.19.0、Python 3.12.10、FFmpeg 9.0.2。

| 验证 | 实际结果与证据 |
| --- | --- |
| `node.exe --test tests/*.test.cjs` | 34/34 通过；项目根 `tests/.cache/stage1/node-selfcheck.log` |
| 独立审查修复后的相关回归 | runner+headless+IPC 11/11 通过，新增字面 argv 断言后运行器 9/9 通过；`atomic-job-selfcheck.log`、`runner-final.log`；最终全量以独立测试 36/36 为准 |
| `.venv/Scripts/python.exe -m unittest discover -s tests -p test_*.py -v` | 27/27 通过；`tests/.cache/stage1/python-selfcheck.log` |
| 普通 Node 直接调用 TaskService | 无 Electron，改变 cwd，中文/空格路径，真实 FFmpeg/Pillow 生成 MP4/SRT/BGM/三平台 JPG；ffprobe 有视频及音频流，原片字节不变；`tests/.cache/stage1/headless-result.json` |
| 封面产物 | 小红书 1080×1440，抖音/视频号 1080×1920；像素统计有内容；主控实际查看小红书测试 JPG，标题可见，属于媒体产物检查，不是 GUI 截图验收 |
| 旧 IPC 集成 | 隔离 Electron mock + 真实后台媒体；素材快照、损坏/缺失素材、平台恢复/独立编辑、重开、导出、旧任务与取消通过；不联网 |
| 失败与取消 | runner 启动错误/非零退出/超时/取消、结束后 PID 与写入稳定；任务媒体取消、封面部分失败/取消、锁冲突、损坏旧 JSON、第二次提交失败回滚通过 |
| Provider 与字幕 | Fake Edge stream 检查音频/100ns 时间单位/rate；关闭字幕+无事件成功，开启字幕缺失/不完整事件失败；原字幕分段及蒙版像素回归通过 |
| `npm.cmd run build` | 通过，Vite 7.3.7；仍有既有的 >500 kB chunk 提示，不影响构建，不在本阶段优化打包拆分 |
| 后台入口 / 打包脚本 | `backend_entry.py font --font C:\Windows\Fonts\arial.ttf` 成功；PowerShell AST 解析通过；desktop/** 收录新核心，Python 静态导入 Provider/runtime helper |
| `git diff --check` | 通过；当前改动未提交，没有合并或推送 |

测试使用隔离合成素材和受控配音。测试 bootstrap 只位于 tests，未向生产 Provider/CLI 增加测试开关。当前受限执行环境中纯 Python asyncio 和 Windows 自有进程树取消会阻滞，相同隔离测试提升执行权限后通过；未修改业务事件循环。

## 独立角色与验证边界

- 分析 A：`/root/stage1_analysis_a`，原件 `stage1-analysis-a.md`。
- 分析 B：`/root/stage1_analysis_b`，原件 `stage1-analysis-b.md`。
- 独立裁决：`/root/stage1_arbiter`，原件 `stage1-decision.md`。
- 开发：主控负责 Node/IPC/Vue，`/root/stage1_python` 负责 Python，分别写入独占范围，主控集成。
- 独立审查：`/root/stage1_code_review`，首轮问题已修复并复审通过，见 `stage1-review.md`。
- 独立测试：`/root/stage1_independent_test`，36 Node/27 Python/构建及 14 项追加探针独立通过，见 `stage1-test.md`。其证据位于工程下 `src/app/tests/.cache/stage1/tester/`，包含最终 16 文件版本锚点、真实媒体、基线比较、取消后文件稳定、旧 IPC 加载导出和四项输入 SHA 不变。不以主控自检替代。

未执行：GUI 启动/视觉与真人交互、真实 Edge 网络连通、冻结后台执行、完整安装包、干净电脑验证。GUI 缺用户授权；冻结后台缺当前 PyInstaller，未自行安装。不能把 mock IPC、静态收录检查或历史安装包成功当作这些验证的替代。

时长方面本阶段保留已有按配音时长计算画面速度的策略。独立补测发现 2 秒/10fps 原片搭配 0.95 秒配音，最终画面 1.20 秒，比配音多 0.25 秒；自设 `<0.2秒` 探针失败，失败证据保留。测试者用 git show 提取原始基线并对相同合成素材实际重跑，基线与当前的速度、报告、音视频流时长完全一致，确认为既有边界，无阶段 1 回归。PTS 归零、明确终点、低帧率/非零起点/极端长短比及完整对齐策略属于阶段 5，不宣称已全部修复。

## 接续与回退

独立审查指出并已修复后台父进程先退出时取消失效的问题。短寿命探针一度因后代自然退出产生假通过，延长为 15 秒并断言 8 秒内完成后确认根因：Windows venv 有已退出的中间启动器，单次进程快照不能完整追踪。最终使用 Windows Job 创建时关联，回归约 1.8 秒完成并检查后代 PID 消失/文件稳定。另保留 taskkill 失败反馈与自有句柄回退。没有采用扫描并终止同名进程或扩大杀进程范围。

实现依据为微软 [创建时关联 Job 的官方说明](https://devblogs.microsoft.com/oldnewthing/20230209-00/?p=107812/) 和 [UpdateProcThreadAttribute](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute)。每次调用增加约半秒至一秒 Windows 包装器启动成本；PowerShell/动态编译被组织策略禁用的环境未验证。

当前没有阶段 1 待修阻断项；独立测试结论限定于已授权的无 GUI 范围。GUI/真实 Edge/冻结与安装包验收需要相应授权和环境，后续阶段启动时仍须保留这些缺口，不能用历史包代替本次代码验证。阶段 2–5 需用户另行启动，按开发规划顺序进行。本次没有数据迁移，回退只涉及该分支相对基线的代码和文档；不要覆盖用户运行数据。PATH 修复为单独环境变更，有备份，不随代码回退自动撤销。
