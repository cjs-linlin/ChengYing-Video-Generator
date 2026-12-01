# 短视频工具

固定项目简称：短视频。

## 项目简介

面向 Windows 用户的本地短视频工作台，现有 Electron、Vue 3、Element Plus 和 Python 工程，支持口播配音、视频合成、字幕、素材配置、任务管理及小红书、抖音、视频号封面制作与导出。现有版本为 0.2.0；配音通过在线 Edge TTS 完成。

## 当前阶段

已完成复制归类、初始化，以及核心升级阶段 1 的代码实施与独立离线验证：统一 FFmpeg 定位、抽离无 Electron 依赖的任务/封面核心、统一 Edge Provider 并解除音频与字幕的耦合。GUI 和冻结包尚未验收。原目录 `D:\VScode\02项目\短视频工具` 保留；后续开发使用本目录。最新状态与验证边界见 [项目状态](docs/项目状态.md)，已确认的五阶段方案见 [开发规划](docs/development-plan.md)。后续模板页、配音设置、复制归档与完整 CLI/Skill 尚未启动。

## 使用说明

完整运行工程位于 `src/app/`，其内部目录结构和已有源码保持原样。当前复制包含既有依赖、Python 虚拟环境及前端构建文件；本次初始化不安装依赖。

在新目录启动开发版：

```powershell
Set-Location -LiteralPath 'D:\AI-Workspace\Projects\短视频工具\src\app'
.\启动工作台.bat
```

也可在该运行工程目录执行 `npm.cmd start`。前端修改后需先执行 `npm.cmd run build`。完整功能与开发说明见 [原工程说明](src/app/README.md)，安装和重新打包要求见 [换电脑开发与安装说明](src/app/换电脑开发与安装说明.md)。原安装包保存在 `releases/短视频工作台 Setup 0.2.0.exe`，本次不重新打包。

开发版需要 Node.js、Python、FFmpeg/ffprobe，以及现有 Node/Python 依赖。配音需要网络。FFmpeg 支持明确路径配置，见 [运行工程说明](src/app/README.md)；当前机器的绝对路径保存在被 Git 忽略的 `src/app/runtime.local.json`。复制时的历史环境检查见 [复制验证记录](tests/复制验证记录.md)。

用户素材库位于 `%APPDATA%\short-video-desktop`，任务位于当前用户的“文档\短视频工作台\任务”。本次仅复制项目目录，没有复制或改写上述用户数据；两个项目副本正常启动时仍会访问同一用户数据。已有任务中的原视频、音乐等绝对路径仍需保持可用。

Codex 侧边栏原项目条目仍指向历史目录。磁盘归类已完成；侧边栏项目路径需改为本项目根，后续从旧条目打开的聊天仍需核对工作目录。本次不接管桌面修改界面。

## 目录说明

- `docs/` 存放项目状态、重要决策及 `history/项目交接文档/` 中的原始交接资料。
- `design/` 存放设计说明；现有设计规范和历史截图保留在 `src/app/DESIGN_SYSTEM.md` 与 `src/app/output/ui-reconstruction/`。
- `src/` 存放完整运行工程 `app/`，包括源码、原测试、依赖、构建及历史缓存。
- `tests/` 存放复制文件清单、SHA256 核验结果和本次验证记录；原功能测试保留在 `src/app/tests/`。
- `releases/` 存放已有 Windows 安装包。
