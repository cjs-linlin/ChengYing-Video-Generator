分析 A 完成。依据 `stage1-brief.md` 指定基线 `bb9967cb2e91` 独立阅读正式源码；未读取其他分析结论、未修改业务代码、未调用网络 TTS、未控制 GUI。

### 代码证据

- `desktop/main.cjs:466–526` 同时承担校验、读取全局选中项、创建任务、素材快照、启动后台、状态写入和 Electron 进度发送。`selectedVideo` 直到构造后台参数时仍从全局读取（496），应在入口一次性捕获，防止异步准备期间选中项变化。
- `main.cjs:75–83` 已区分开发 Python 与冻结后台，但仅打包版给 PATH 添加 FFmpeg；Python 的 `media_prototype.py:45、138`、`platform_assets.py:23` 均直接调用裸 `ffmpeg/ffprobe`。视频预览与任务缩略图又分别选择可执行路径（`main.cjs:317、561`），目前至少四处存在工具定位规则。
- `media_prototype.py:62–73` 在同一个 `synthesize` 中写音频、收集 Edge 时间事件、构建字幕；`main:118` 无条件调用。故 `--no-subtitle` 仍会因缺少词时间信息失败。`subtitle_timing.py` 对无事件有明确异常，问题不是字幕构建器本身。
- `voice_service.py:25–26` 使用另一条 `Communicate(...).save(...)` 试听路径。已安装 Edge 源码默认 `SentenceBoundary`，正式生成显式要求 `WordBoundary`，两条路径的事件策略确实不同。
- `main.cjs:521` 在 MP4 完成后写 `completed`；随后 `App.vue:302–315、364` 再逐平台生成封面并汇总失败。现有语义是“封面部分失败不使有效成片失败”。
- 平台保存（`main.cjs:675–718`）包含独立任务锁、平台素材副本和 `asset_snapshot`；Python 保留未知编辑字段，并采用临时 JPG 替换正式封面（`platform_assets.py:115–156`）。抽取时不能绕过这些能力。
- 旧任务结果依赖 `status === 'completed' && report && final.mp4`（`main.cjs:610`）。直接新增整体 `partial/cover_failed` 状态会让旧加载逻辑隐藏有效成片。
- `tests/job-integration.test.cjs` 直接执行当前 `start-job`，会触发真实 Edge 请求；它目前不是合规的离线回归入口。`test_subtitle_mask.py:36–42` 则依赖现有 `synthesize(text,voice,folder,rate)` 包装，抽取时须保留或同步调整。

### 推荐方案

保留 Node 编排、Python 媒体处理两层，抽取三个无 Electron 依赖的 CommonJS 模块即可：

1. `core/runtime-locator.cjs`：接收明确配置、应用根和资源根，返回开发 Python／冻结后台及 FFmpeg、ffprobe 的绝对路径。
2. `core/backend-runner.cjs`：统一后台启动、UTF-8 输入输出、进度回调、启动错误、取消与子进程关闭等待。
3. `core/task-core.cjs`：任务创建、现有记录格式、素材快照、媒体合成、自动封面及单平台保存共用逻辑。

建议公共接口：

```text
createTaskCore({ taskRoot, userDataDir, runtime, backendRunner })

runTask(
  { sourceVideo, sourceMusic, script, settings, assets },
  { signal, onProgress }
)
→ { id, folder, report, videoPath, assets, coverResults, coverWarnings }

savePlatform(
  { taskFolder, platform, row, assets },
  { signal, onProgress }
)
→ { coverPath, row }
```

所有路径由调用方显式传入，核心不默认定位真实用户目录。`main.cjs` 保留 IPC 参数形状、选中项状态、媒体 URL、对话框及导出；入口立即捕获选中素材，再调用核心。返回后继续更新 `lastFolder` 和任务素材选中状态，保持编辑体验。

Vue 的自动封面循环移至核心；`initPlatforms` 只加载结果、设置草稿和展示核心返回的封面提示。手动 `save-platform` 调用同一核心保存函数。

### Provider 与工具路径

Python 新增一个 Provider 模块，以 Edge 为默认实现：

```text
list_voices()
synthesize(text, voice, rate, output_path, need_timings)
→ { audio_path, events }
```

事件统一成现有字幕构建器接受的 `text/offset/duration` 结构，保留 Edge 的 100ns 单位；字幕构建只在启用字幕时调用。试听使用同一个 Provider 的音频生成，关闭时间信息需求。无需在阶段 1 引入厂商注册系统、凭据文件或设置页。

RuntimeLocator 优先级建议：显式配置 → 对应环境变量 → 打包资源 → 开发约定/PATH。显式指定路径失效应清楚报错，避免悄悄换工具。Node 将解析后的绝对路径通过环境传给 Python；Python 用小型 `runtime_locator.py` 统一读取，兼容直接运行旧 CLI 的 PATH 回退。

预览、缩略图、媒体合成、封面截帧及打包脚本均复用相同结果。主控已确认的录剪器工具目录可作为当前配置，不能把跨项目绝对路径硬编码为永久应用默认值。

### 精确改动范围

必要业务文件：

- 新增上述三个 `core/*.cjs`。
- 新增 `tts_provider.py`、`runtime_locator.py`。
- 修改 `desktop/main.cjs`、`src/App.vue`。
- 修改 `media_prototype.py`、`voice_service.py`、`platform_assets.py`。
- 修改 `electron-builder.yml`，包含 `core/**`；同步检查另一安装配置的继承方式。
- 修改打包脚本，使其使用统一解析的工具并保留许可证复制。
- 新增核心、Runner、Runtime、Provider 测试；调整现有网络集成测试与依赖旧包装的 Python 测试。

`material-library.cjs`、`task-safety.cjs`、`preload.cjs` 无必要改变其对外契约；原有目录、任务字段、平台目录、导出文件名和安全删除边界均可保持。

### 关键风险与处理

- **取消必须覆盖全部阶段。** 当前只跟踪媒体 `worker`，平台子进程不在取消链内。Runner 应使用每次调用自己的进程句柄，处理取消发生在启动前、启动后、错误与 close 之间的竞态；Windows 结束进程树，并等关闭后才结束任务。
- **取消封面不能吞掉成片。** 媒体后台成功返回并确认有效后，封面失败或取消应保留 `completed`、report 和成功封面，通过附加 `coverWarnings/coverCancelled` 返回结果。若返回顶层 `cancelled:true`，当前 Vue 会直接丢弃有效结果。
- **旧状态枚举继续沿用。** 视频生成前失败或取消仍为 `failed/cancelled`；封面不新增旧 UI 不认识的任务总状态。运行期间持有任务锁，避免写完媒体状态后被另一实例删除。
- **快照来源固定。** 自动封面使用此次任务的 logo/mask/font 快照；手动平台编辑仍生成各自 `配置素材` 与 `asset_snapshot`，防止后续换库素材影响已保存封面。
- **样式需要补默认值。** 旧任务及现有集成用例可能只有部分 `coverStyle` 字段；核心必须使用当前 UI 默认值补全，不能突然要求全部字段齐全。
- **有效封面保护。** 渲染失败不应覆盖旧 JPG；现有 JPG 与编辑 JSON 为分别提交，至少应先校验、合并旧 JSON，再渲染与提交，防止损坏 JSON 导致封面已换但保存报错。
- **进度回调不属于业务结果。** Electron 窗口关闭、回调抛错不应改变媒体结果；核心输出文字进度，适配层负责发送。

### 必要验证

- 无 Electron 的 Node 入口，使用生成视频、合成音频和隔离目录，真实输出 MP4 与三平台 JPG；ffprobe 校验流、时长和尺寸。
- 关闭字幕且 Provider 无时间事件：成功；开启字幕且无事件／事件不完整：明确失败。
- Fake Edge 流同时包含音频、时间事件，核对试听与正式生成确实共用 Provider，且均无网络访问。
- 启动错误、无工具、任意工作目录、中文及空格路径、开发／冻结命令构造。
- 配音、FFmpeg、平台生成阶段分别取消；断言进程关闭后不再写文件。
- 某平台封面失败或取消：成片和已完成封面仍可加载、编辑、导出。
- 旧任务无 assets、无 platforms、缺素材，以及平台素材恢复、导出不覆盖、原素材字节不变。
- 既有 Node 安全／素材／导出测试与 Python 字幕／蒙版／封面测试，再执行前端构建。

动态边界：尝试过仅替换 Edge 流的无网络复现，但本子进程环境中的 `.venv` Python 两次启动无输出，均已停止；因此不声称动态复现通过。上述问题由源码直接支持。FFmpeg 环境更新采用主控后续确认的信息。

### 备选与回退

备选是将整个编排移入 Python，再由 Node 仅做桥接；但需重做任务 JSON、快照、锁及平台编辑接口，阶段 1 成本和兼容面明显更大，不推荐。仅在 `main.cjs` 内重构函数虽更省改动，却不能提供真正独立于 Electron 的入口，不满足验收。

按独立分支差异回退代码即可；新增任务仍沿用旧结构，无需批量迁移或回滚用户数据。整个阶段不应添加原片移动、删除、凭据、归档/meta、新模板页或完整 CLI。

### 事实修正：asyncio 执行环境

分析交付后，主控通过隔离对照确认：同一 `.venv` Python 执行 `asyncio.run(asyncio.sleep(0))`，受限执行停在 `loop-start`；停止该测试进程后，以 `require_escalated` 执行同一命令，0.42 秒输出 `loop-ok` 并以退出码 0 正常结束。因此，上文动态验证无输出的边界应归因于已确认的执行权限限制，不能据此认定项目 Python 或 asyncio 本身损坏。后续涉及 asyncio 的隔离测试应使用相应执行权限，不应修改业务事件循环来规避环境限制。本分析 A 未另外补做动态验证。
