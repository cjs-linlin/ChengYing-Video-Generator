阶段 1 独立分析 B，基线为 `bb9967cb2e916f5eaf68af635ca2de591cdbfb8f`。未修改业务源码，未读取其他分析结论，未调用 GUI、网络 TTS 或真实用户数据。隔离试验目录已清理。

### 代码证据与问题判断

1. **任务核心可以直接从现有主进程抽出，无需先实现完整 CLI。**  
   [main.cjs](D:/AI-Workspace/Projects/短视频工具/src/app/desktop/main.cjs:466) 已集中承担参数验证、任务目录和稿件写入、素材快照、后台启动、报告保存。耦合来源是 `selectedVideo/selectedMusic/selectedLogo…` 全局变量、`app.getPath()`、`event.sender.send()` 和 `mediaUrl()`。  
   特别是选中路径在多个 `await` 后才使用，抽取时应在入口固定本次输入快照，避免处理中被另一 IPC 修改。

2. **关闭字幕仍依赖时间事件，是已确认缺陷。**  
   [media_prototype.py](D:/AI-Workspace/Projects/短视频工具/src/app/media_prototype.py:62) 无条件调用 `build_cues()` 并写 SRT；`--no-subtitle` 只影响后面的 FFmpeg 滤镜。  
   本轮以仅产生音频的本地 Fake stream 驱动现有协程，得到“未返回可用词级时间信息”异常，且 `voice.mp3` 已存在。没有发出网络请求。

3. **试听和正式生成只需共用一个 Provider 实现。**  
   [voice_service.py](D:/AI-Workspace/Projects/短视频工具/src/app/voice_service.py:29) 使用 `Communicate.save()`；正式生成使用 `.stream()`。本地安装的 edge-tts 7.3.1 源码证实，`save()` 也是消费同一 `stream()`、写音频并可选写时间事件，不需要保留两条 Edge 调用路径。

4. **自动封面目前只有 Vue 入口。**  
   [App.vue](D:/AI-Workspace/Projects/短视频工具/src/app/src/App.vue:302) 在媒体成功后逐个平台调用 `savePlatform()`，收集错误但保留视频。  
   [main.cjs](D:/AI-Workspace/Projects/短视频工具/src/app/desktop/main.cjs:675) 的单平台保存已包含锁、素材快照和后台调用；[platform_assets.py](D:/AI-Workspace/Projects/短视频工具/src/app/platform_assets.py:121) 保持实际渲染与旧编辑数据合并，适合复用。

5. **工具路径目前确实分散。**  
   `backendCommand()` 只给打包版追加 PATH；开发版 Python 固定从 `.venv/Scripts/python.exe` 启动。Python 的探测、合成、封面截帧都直接写 `'ffmpeg'/'ffprobe'`；主进程视频预览和任务缩略图另有两套 FFmpeg 选择。打包脚本也单独 `Get-Command`。  
   主控提供的用户 PATH 修复可解决新终端，但旧进程继承旧 PATH，因此业务仍需显式 RuntimeLocator。

### 推荐方案与接口

采用**无 Electron 依赖的 Node 任务服务 + 现有 Python 媒体后台**：

- `createRuntimeLocator(options)`：接受工程根、资源根、打包状态及显式工具路径；提供后台命令、绝对 FFmpeg/ffprobe 路径和子进程环境。显式参数/配置优先，其次环境变量，再查打包资源或 PATH。不得把录剪器项目路径写入业务默认值。
- `runTask(input, { signal, onProgress })`：输入包含源视频、完整设置及本次素材路径；输出普通文件路径、报告、平台结果和警告。注入任务根及用户数据根，不在核心调用 Electron。
- `savePlatform(input, options)`：输入明确的任务目录、平台、样式和素材路径。自动封面与原 IPC 共用此服务；桌面侧继续负责选中文件、草稿状态和媒体 URL。
- 公共后台执行器统一处理 stdout/stderr、JSON、启动失败、取消、进程关闭和 Windows 子进程树终止。
- Python Provider 至少提供 `list_voices()` 和 `synthesize(request, output, need_timings)`；返回音频路径及可空时间事件。Edge 为唯一实际实现。时间单位必须写进接口约定，保持现有 `build_cues()` 的 100ns 输入兼容即可。
- 正式生成仅在启用字幕时构建 SRT；无时间事件且字幕开启时清楚失败。字幕关闭时报告的 `subtitle_events` 保持数字 `0`。
- Vue 不再执行自动生成循环，仅加载共享核心已经产出的平台结果并显示警告；单平台编辑 IPC 名称和返回结构保持。

**合理备选：**把全部编排移进 Python，再让 Node 只转发。它也可行，但会同时迁移现有 JSON、任务锁、资产快照与旧格式处理，阶段 1 改动和兼容风险更大，不推荐。

### 精确改动范围

建议必要新增模块：

- `desktop/core/runtime-locator.cjs`
- `desktop/core/backend-runner.cjs`
- `desktop/core/task-service.cjs`，包含共享单平台/自动封面编排
- `tts_provider.py`
- `runtime_tools.py`，供直接 Python CLI 和冻结后台使用

必要修改：

- `desktop/main.cjs`：接入服务，统一两处直接 FFmpeg 调用；保留现有 IPC 适配。
- `src/App.vue`：移除自动封面循环，接收并展示核心警告。
- `media_prototype.py`、`voice_service.py`、`platform_assets.py`：Provider/工具路径接入及字幕解耦。
- `打包本地应用.ps1`：工具定位与复制规则对齐。
- `README.md` 及项目状态/开发计划：记录配置方式、行为和验证限制。
- 对应 Node/Python 测试。

放在 `desktop/core/` 可直接由现有 `desktop/**` 打包规则收录。Python 新模块仍需核实 PyInstaller 实际收集结果。`preload.cjs`、素材库、任务删除和现有导出模块原则上无需改动；新模板页、第三方 Provider、凭据功能、归档/meta、完整 CLI 均延后。

### 关键兼容与取消风险

- **视频完成后封面失败，任务仍必须保持 `completed + report`。**现 [load-task](D:/AI-Workspace/Projects/短视频工具/src/app/desktop/main.cjs:610) 只为 `completed` 任务返回成片；若下沉后把封面错误写成 `failed`，有效视频会从 UI 消失。
- **视频完成后取消封面，不宜返回顶层 `cancelled: true`。**现 Vue 会先判断该字段而跳过结果页。应返回正常视频结果，附“封面已取消/部分失败”警告；视频完成前取消才保持现有取消结果。
- 当前取消只跟踪媒体 `worker`，封面 child 不受控。新执行器要覆盖所有阶段、等待 owned child 关闭，并检查阶段间取消，避免后台仍在写文件时释放锁。
- 子进程 `error` 和 `close` 可能连续到达；收尾只能执行一次。stdout 分块不能直接逐块 JSON.parse，进度回调异常也不应让任务失去终态记录。
- 旧任务的 `settings/assets/report`、`任务素材/...`、平台 `编辑数据.json`、`asset_snapshot` 及文件名保持。旧任务没有平台快照时的回退分支不要删除。
- 自动封面应从任务快照取素材，继续使用原视频截帧；保留已保存封面，避免重新打开任务时自动覆盖。
- Python 已原子替换 JPG，但 JPG 与编辑 JSON 两文件并非完整事务。需要针对保存中途失败验证旧有效封面；若改造该段，采用局部暂存和失败回滚即可，无需扩成归档恢复协议。
- RuntimeLocator 应惰性验证工具，避免仅打开素材选择就启动媒体进程，破坏现有无媒体选择测试。

### 必要验证

1. **真实公共入口闭环：**在普通 Node 进程导入任务核心，生成自己的测试视频、音频、图片和字体快照；注入无网络 Provider，但真实运行 Python、FFmpeg 和 Pillow，检查 MP4 可解码、音视频流、时长和三平台 JPG 尺寸。
2. **字幕：**无时间事件且关闭字幕成功；同样输入开启字幕清楚失败；有效事件生成 SRT，原字幕分段测试继续通过。
3. **取消及异常：**媒体处理中取消、封面处理中取消、阶段间取消、spawn ENOENT、后台非零退出、损坏 JSON；检查进程结束、锁释放、任务终态和有效结果保留。
4. **封面兼容：**单平台失败不影响其他平台及视频；重新编辑一个平台不改变其他封面；快照缺失清楚提示；旧无快照任务可读。
5. **路径与打包：**任意 cwd、中文/空格路径、显式工具覆盖、工具缺失、开发/冻结资源目录。检查新模块在打包产物中实际存在。
6. **旧用例：**Node 素材库、删除边界、导出、选择视频，Python 字幕和封面用例，以及前端构建。

现有 `tests/job-integration.test.cjs` 直接读 `output/sample`，并会真实发起 Edge 请求，**不能原样作为本轮回归执行**；需先改成自生成素材和 Provider 替身。GUI 交互验收仍未执行，也不能由这些测试替代。

另有环境未知项：本分析的两次 `asyncio.run()` 纯替身试验停滞，已终止自身测试进程；直接驱动同一无等待协程可完成。尚未证明原因，应把它作为验证环境现象调查，不应直接归因 Edge 或业务代码。

### 回退

保留现有文件格式，不做数据迁移。按基线逐文件回退核心接入、Python Provider 和 Vue 自动封面改动即可恢复旧入口；保留新生成任务与素材文件。用户级 PATH 修复属于独立环境修复，不应随业务代码回退撤销。回退不涉及提交、推送、合并或删除原片。

### 事实修正：asyncio 受限执行环境

原文交付后，主控已独立确认：同一 `.venv` Python 运行 `asyncio.run(asyncio.sleep(0))`，在受限执行中停于 `loop-start`；停止该测试进程后，以 `require_escalated` 权限运行同一命令，0.42 秒内输出 `loop-ok` 并以退出码 0 结束。因此，原文中的 asyncio 停滞未知项现已收敛为受限执行环境导致的现象。后续涉及 asyncio 的隔离测试应申请相应执行权限，不应修改业务事件循环来规避此限制。
