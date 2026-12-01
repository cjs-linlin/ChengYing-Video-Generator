# 阶段 1 任务说明

日期：2026-12-01。基线提交：bb9967cb2e91。分支：feat/stage1-render-core。
类型：核心流程重构与运行环境修复，L3。

## 已获授权

用户已确认整体方案并明确启动阶段 1，要求先解决终端 FFmpeg 路径。最终简化：仅复制归档，无原片移动/删除及对应恢复协议；不用 keyring，后续凭据保存在用户数据目录独立 secrets.json，绝不进入模板/meta；模板样式预览+分别试听；CLI 默认三平台封面、设置可调整。第三方厂商未定，只预留 Provider 接口。封面使用现有 Python/Pillow，FFmpeg 截帧，无 GUI 依赖。

## 本轮目标

1. 定位可用 FFmpeg/ffprobe，修复终端路径并让应用/后台统一获得可配置工具路径。
2. 抽出不依赖 Electron/Vue 状态的公共任务/后台调用核心，现有桌面入口接入，保留对外行为和旧任务数据兼容。
3. Edge Provider 作为默认实现，让配音试听和生成共用 Provider；音频合成与字幕生成解耦，关闭字幕时不要求词时间信息。
4. 把自动封面编排从 Vue 下沉到共享核心，实际封面仍使用现有 Python/Pillow 实现。保持旧 UI/IPC 行为可用，不做新模板页、TTS 设置页、全新归档/meta 或完整四参数 CLI/Skill。
5. 对公共核心执行不打开 GUI 的真实合成/封面验证和旧测试回归。使用生成的测试视频与隔离数据目录，不读写真实用户素材或任务。

## 约束

- 工作区规则：D:\AI-Workspace\AGENTS.md；项目规则：项目根 AGENTS.md。盘符以当前 D 为准，技能中 E 路径为历史值。
- 不使用 Computer Use/CUA、鼠标键盘控制、不激活或关闭用户应用，不安装依赖，不使用付费服务，不修改共享技能/模板，不提交/推送/合并。
- 业务源码唯一根：src/app。旧目录 D:\VScode\02项目\短视频工具 保留不改。
- 当前已有未提交文档 docs/项目状态.md 和 docs/需求状态.md 为主控上一轮分析记录，不得覆盖或删除。开发规划将由主控按用户确认定稿。
- 分析 A/B 只读同一源码和此说明，互不读取对方结论，不写正式代码；可在自己独立的 tests/.cache 子目录做受控验证。分别返回主控，不将结论存到对方可见的共用材料。

## 中性调查问题

- 从实际 main.cjs/App.vue/media_prototype.py/voice_service.py/platform_assets.py 调用链，确定阶段 1 最小可用且不过度扩张的公共接口与写入文件集合。
- 如何保持桌面进度、取消、失败后的有效视频/封面、旧任务/素材快照、平台编辑与导出兼容？
- Edge Provider 如何统一音频和时间事件、试听与正式生成，并在不发起真实网络请求的测试中验证？
- 终端工具路径、开发版/冻结后台和打包资源如何共用 RuntimeLocator？
- 需要哪些针对实际副作用的测试及可以延后的能力？

## 已知事实（供独立核实）

- main.cjs 的 start-job 在 466 附近；直接依赖 selectedVideo/selectedMusic 等模块全局变量，并通过 event.sender 发进度。
- App.vue 的 initPlatforms 在 302 附近，在视频完成后循环调用 savePlatform；封面 Python 渲染在 platform_assets.py。
- media_prototype.py 已有 CLI、FFmpeg 渲染和 speed_for；TTS 和 SRT 在同一 synthesize 函数；voice_service.py 是另一处直接 Edge 调用。
- material-library.cjs 自带 JSON 与目录锁；task-safety.cjs 管理回收站删除边界。
- 终端 PATH 含 WinGet FFmpeg 条目但此前命令查找失败。发现的候选工具包括 D:\AI-Workspace\Projects\录屏剪辑工具\src\app\tools\ffmpeg.exe 和 ffprobe.exe，主控正在定位稳定工具目录。

## 验收与回退

- 原有 Node/Python 用例与构建按影响运行；新增核心入口可在没有 Electron 的 Node 进程里执行媒体和三平台封面流程。
- 生成测试视频、使用可控配音数据，检查真实 MP4/JPG 与 ffprobe 报告；字幕关闭缺时间戳仍可合成，启用字幕缺时间戳应清楚失败。
- 覆盖取消、进程启动错误、封面部分失败、运行目录改变与工具缺失；不把测试替身视作真实 GUI 交互验收。
- 回退以当前基线与独立分支差异为依据；不改真实用户数据，无移除原片代码。
