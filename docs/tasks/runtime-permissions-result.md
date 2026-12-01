# 本机生成目录拒绝访问：修复结果

日期：2026-12-01；L2 增量修复。依据 `runtime-permissions-brief.md`，独立审查见 `runtime-permissions-review.md`。未提交、推送或合并，未实施阶段 2–5。

## 根因与证据

真实 GUI 两次生成在媒体创建“成片”目录时失败，早于联网配音。任务为 `2026-12-01T06-11-56-598Z-87e12228` 与 `2026-12-01T06-12-07-663Z-7ae9171b`；任务记录/稿件均保留，不修改它们或用户原视频。

- 用户文档任务目录 ACL 给当前用户 FullControl；Windows ControlledFolderAccess 为 0。
- icacls 只读显示工作区内的 Electron、venv Python、引用的 FFmpeg/ffprobe 都继承 `Low Mandatory Level (NW)`。
- 同一终端直接启动项目 venv Python，和通过原 Job 包装器启动，子进程身份均为 `S-1-16-4096`；现有用户安装 Python312 为 `S-1-16-8192`。因此不是 Job 新增降权，而是复制的原生可执行文件位置/标签使后端低于用户文档目录。
- 前一轮 Electron 在项目目录连 `--version` 都异常，原生文件与本地 ZIP 的关键 SHA 一致，同版本解压到正常用户目录可启动。此前工作区内媒体测试漏掉了真实文档目录边界，不能把它们当作此次权限已验证。

## 实施

- 只将本机已有同版本 Electron 41.10.7 本地 ZIP 解压、FFmpeg/ffprobe 9.0.2 原字节保存到本应用 `%LOCALAPPDATA%/short-video-desktop/runtime/`；FFmpeg 两个 EXE SHA256 与源相等。没有下载、升级或安装新依赖，没有修改 ACL、完整性标签或系统防护。
- 本地 `runtime.local.json` 配置现有 Python 3.12.10、原项目 `.venv/Lib/site-packages`、缓存工具/桌面路径。后台实际确认 Edge 7.3.1 与 Pillow 11.3.0，避免使用全局较旧的 Edge 7.2.8。路径配置有备份，不入 Git，不成为公共默认值。
- `runtime-locator.cjs` 补齐本地 `pythonPath`、可选 `pythonModulePath` 与桌面 `electronPath` 的绝对路径校验，保留显式参数/环境优先及失效报错。Python 依赖目录仅前置后台 PYTHONPATH。
- `desktop/start.cjs` 和 npm start 委托原 Electron CLI，读本地运行时路径；原启动批处理继续可用。没有改任务、媒体、Provider 或 Job 的业务算法。

## 实际验证

证据位于项目根 `tests/.cache/runtime-permissions/`，均为隔离测试，不修改真实用户任务。

| 项目 | 结果 |
| --- | --- |
| 先失败后修复 | 新本地配置用例先报 `runtime.electron is not a function`，实施后通过 |
| 全量相关 Node 回归 | 37/37 通过；`node-regression.log`。没有 UI 样式改动，不重复前端构建 |
| 独立审查 | 配置/运行器 10/10 独立通过，无 GUI 拦截探针验证缓存路径及参数透传；Job/runner 与上一通过版相同，未发现阻断项 |
| 真实文档目录 | 普通 Node→原 Job→现有 Python/FFmpeg/Pillow，用合成视频/受控音频/BGM生成实际 MP4/SRT及三平台封面。输出位于用户文档任务根新建的独立 `__runtime-check-762dbfc4-fa69-4abd-b09b-51100d8f55d5/`，不出现在正常任务卡片中；见 `result.json`、`probe.log` |
| 输出和身份 | 当前后台 Medium 8192，Edge 7.3.1/Pillow 11.3.0；MP4 有视频和音轨并完整解码成功；三封面无警告；输入字节不变、锁已释放 |
| 桌面运行时 | `node desktop/start.cjs --version` 正常输出 41.10.7。误用 `npm start -- --version` 曾额外打开 PID7144，已只正常关闭该自有诊断实例，未影响原40492窗口 |
| 正式重启 | 确认旧40492无运行任务后，从终端正常关闭并通过正式 npm start 重启；新主进程46484，标题“短视频工作台”、窗口句柄非零，持久运行时缓存路径正确。未用鼠标键盘，不强杀 |

未执行：自动点击 GUI 重跑用户真实稿件、真实 Edge 合成、冻结后台/安装包与其它电脑环境。此次修复只证明原目录创建权限故障已用真实文档产物消除，不保证网络服务连通或阶段 5 完整时长对齐。

用户可在“我的任务”打开上述失败任务恢复已保存的稿件和设置后重新生成。诊断输出与失败历史保留，未经确认不做清理。
