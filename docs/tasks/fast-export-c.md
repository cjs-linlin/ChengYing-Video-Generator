# 快速出片 C：共享阶段标签 PNG、300ms 实时预览与归档/缓存清洁

## 授权与边界（2026-12-28）

用户确认方案后在 `feat/fast-export-c` 启动阶段 C 编码，要求完成后停在 C 汇报，暂不 push、不合并 main、不打包替换正式安装包。

- 统一渲染：保留 Pillow `label_image` 为唯一渲染源；前后端按统一规范化内容哈希复用 `userData/label-cache/<sha256>.png`；`--probe` 透传 `displayWidth / displayHeight`；前端按 `startFrame / endFrame` 帧边界切标签；删除前端 `stageTagTop` 重复实现及旧 DOM 标签样式。
- 300ms 防抖与实时预览：`StageInlineEdit` 仅对标签启用 `live` 事件（不动口播文本）；`StageEditor` 维护独立 draft label（含 IME 合成期保护、Esc 取消、Enter/失焦单次提交）；异步渲染丢弃乱序旧响应；不阻塞 A2 发布预览首音、不触发播放器重建。
- 归档与缓存清洁：`render_v2` / `render_legacy` 通过 `--label-cache` 复用缓存；`labels.ffconcat` 放缓存临时路径并在 `finally` 清理；新任务 `成片/` 及归档零 `label-*.png` 与 `labels.ffconcat` 残留；导出/渲染期间跳过缓存裁剪防文件占用冲突。
- 严格保护 `archive-service.cjs`、`project-model.cjs`、`timeline-plan.cjs`、`narration-service.cjs` 零改动；不改写旧任务归档字节；不顺手清理阶段 B 遗留的无害旧 CSS；保持 A3 快速导出 5 编码 / 7 ffprobe 轮次不回退。
- 仅新增内部标签缓存与 IPC，不新增用户设置、控件或自由度；完成后本地提交在 `feat/fast-export-c`。

## 实现摘要

- 统一哈希与缓存（Python / Node / 前端三方一致）：
  - 规范化格式 `stage-label-v1\n<width>\n<height>\n<sourceW>\n<sourceH>\n<utf8字节数>\n<trim文本>`；正数尺寸以 `floor(value*1000+0.5)` 统一到千分位，SHA-256 十六进制为缓存键。
  - Python `multistage_media.py`：新增 `label_key` / `validate_label_plan` / `label_cache_dir` / `cached_label_image`（PNG IHDR 尺寸校验、临时文件原子替换、异常清理）；命令行新增互斥 `--label-plan` 与 `--label-cache`；`--probe` 输出补充 `displayWidth / displayHeight`；`render_v2` 的 `labels.ffconcat` 放入缓存目录 `.render-<uuid>.ffconcat` 并在 `finally` 删除；`render_legacy` / `render_v2` 均优先复用缓存 PNG，不再向输出目录写 `label-*.png`。
  - Node 新增 `desktop/core/label-service.cjs`：请求校验（文本、输出尺寸白名单、原片显示尺寸、`draftEpoch` 防过期）、`prepare` 内存/在途去重/磁盘缓存复用、PNG IHDR 校验、原子写入重命名重试、按窗口 owner 引用计数与 URL 回收、`prune` 上限 64 张 / 32 MiB / 14 天 TTL、忙碌时跳过裁剪、清理超过 1 小时的 `.tmp-` / `.plan-` / `.render-` 遗留文件、`close` 关闭拒绝新请求。
  - 主进程/预加载：`main.cjs` 创建 `labelService`，注册 `prepare-stage-label`，窗口关闭调用 `retire`、退出调用 `close`，启动异步裁剪；`preload.cjs` 暴露 `prepareStageLabel`；`preview-service.cjs`、`task-service.cjs` 将 `userData/label-cache` 作为 `--label-cache` 传给 `stage-media`。
  - 源显示尺寸透传：`stage-session.cjs` 的授权源与快照补充 `displayWidth/displayHeight`（回退原宽高）；`frontend-preview-service.cjs` 的 manifest source 透传显示尺寸；`--probe` 输出的显示尺寸进入源对象。
- 前端共享 PNG 预览与实时编辑：
  - 新增 `src/stages/label-key.mjs`（与 Node/Python 相同规范与 WebCrypto SHA-256）、`useStageLabelImage.mjs`（300ms 仅 live 防抖、renderer `Map` 缓存、串行序号丢弃乱序/过期响应、失败保留状态、能力切换即时/缓存回退）、`StageLabelImage.vue`（透明 PNG `<img>` 叠层，`pointer-events:none`，不参与交互）。
  - `StageEditor.vue` / `FrontendPlaybackView.vue`：使用共享 PNG 叠层替代旧 DOM 标签；按 `settings.videoAspect + outputResolution` 取输出尺寸；`FrontendPlaybackView` 按工程帧边界 `startFrame <= frame < endFrame` 选择当前标签阶段并取显示尺寸；`StageLabelImage` 在 `showTags` 关闭、转场边界预览与前端播放接管时隐藏；删除 `stageTagTop` 及旧 `.stage5-phone-tag*` 5 条 CSS 规则。
  - `StageInlineEdit.vue`：新增 `live` 仅对标签启用输入事件，IME 合成期间不触发，`compositionend` 触发一次；`StageEditor.vue` 维护独立 draft label，`live` 只更新预览草稿，不进入历史/TTS/播放器重建，Esc 取消恢复原提交值，Enter 或失焦通过 `save` 单次提交；`StageInlineEdit` 在取消时发出 `cancel` 清理草稿。
  - `FrontendMediaPreview.vue` / `App.vue` 透传 `draftEpoch`，发布页 A2 预览与编辑器前端预览共用标签 PNG 与缓存。
- 测试与验收：
  - 新增 `tests/stage-label.test.cjs`（跨语言哈希一致性、请求校验、去重/磁盘命中/引用回收/关闭、忙碌跳过裁剪与过期/超限清理、真实 Python 后台生成 PNG）；新增 `tests/test_label_cache.py`（规范哈希、计划校验、缓存目录、损坏缓存修复与不重写、CLI `--label-plan`、`--probe` 显示尺寸）；新增 `tests/ui-fast-export-c.cjs`（无头 Electron 全链路验收）。
  - 适配既有测试：`caption-presentation.test.cjs` 移除已删除的 `stageTagTop` 对比；`ui-caption-layout.cjs` / `a2-ui-compatibility.cjs` 由 DOM 标签文本/矩形改为校验共享 PNG 与缓存键/显示尺寸映射；Python `test_caption_presentation.py`、`test_stage5_media.py`、`test_stage6_plan.py`、`stage6_media_evidence.py`、`test_a3_fast_export.py` 改为缓存目录语义并断言输出/归档零标签残留；测试 harness 记录 `prepare-stage-label` IPC facts。

## 复杂度账本（相对 main / B 后基线）

| 度量项 | C 前 | C 后 | 变化 |
| --- | ---: | ---: | ---: |
| 阶段标签渲染源 | 2（Pillow PNG + 前端 DOM/CSS） | 1（Pillow 共享 PNG） | -1 |
| 前端重复定位函数 `stageTagTop` | 1 | 0 | -1 |
| 旧 DOM 标签 `.stage5-phone-tag*` CSS 规则 | 5 | 0 | -5 |
| 新任务归档内临时标签文件（每任务阶段数 N） | N + 1（`label-*.png` + `labels.ffconcat`） | 0 | -(N+1) |
| 新增用户设置 / 控件 / 自由度 | — | 0 | 0 |
| 标签预览 IPC / preload API | 0 | 1（`prepare-stage-label`） | +1（内部必需：共享缓存 PNG 需跨进程返回受控 URL） |
| 内部标签缓存目录 | 0 | 1（`userData/label-cache`，不进入归档；上限 64 张 / 32 MiB / 14 天，忙碌跳过裁剪） | +1（内部有界缓存，替代每任务归档临时文件，非用户设置） |
| 生产代码行数（受控文件 diff，含新增文件） | — | — | +551 / -104，净 +447（新增 `label-service.cjs` 180、`useStageLabelImage.mjs` 61、`label-key.mjs` 23、`StageLabelImage.vue` 11） |
| 受保护核心文件差异 | — | — | 0 |
| A3 4 段导出轮次（15s 基准） | 5 成功编码 / 7 ffprobe | 5 成功编码 / 7 ffprobe | 0 |
| Node 全量回归断言 | 237 tests / 236 pass / 0 fail / 1 skip | 242 tests / 241 pass / 0 fail / 1 skip | 用例 +5，失败 0，skip 沿用既有黄金夹具缺失 |
| Python 全量回归断言 | 94 tests / 89 pass / 5 env errors | 100 tests / 95 pass / 5 env errors | 用例 +6，5 项仍为既有 FFmpeg 8.1.2 AAC 尾帧环境差异 |

说明：新增 IPC 与缓存目录均为内部机制而非用户可配置项；共享缓存避免每个任务重复生成/归档临时标签，准入两问：①不能合并进已有设置或预设——标签渲染是制作链路内部需求，且现有预览 IPC 返回 manifest/音频不返回图片 URL，独立小 payload 接口最直接；②用户过去未要求新增标签自由度——本轮未新增任何设置/控件。其余账本项均下降或持平。

## 回归与验证状态

- 前端构建：`npm.cmd run build` 成功（Vite 7.3.7，1680 modules，`dist/assets/index-C-a1SwL0.js` 1,221.22 kB、`index-Dcue92sm.css` 520.28 kB，仅保留既有大 chunk 警告）。
- Node 全量回归：`node tests/ui-stage7-unit-regression.cjs node` 退出码 0，报告 `src/app/tests/.cache/stage7/e0d33d78-8d59-4846-9a37-7438ea319963/`；242 tests / 241 pass / 0 fail / 1 skip（沿用既有 stage3 黄金夹具缺失 skip），耗时 293.679s。含新增 `stage-label.test.cjs` 5 项（Node/Python/前端哈希一致与标签缓存服务/真实后台生成）。
  - 说明（如实记录）：上述全量绿灯通过后，仅对 `label-service.cjs` 的过期临时文件匹配追加 `.render-` 清理、并恢复 `task-service.cjs` 一行原有换行，随后对最终代码再次跑全量 Node 时，环境并发负载下 2 次重试各出现 1 例与本轮无关的 Windows 原子重命名瞬态错误（`material-library.test.cjs:14` / `tts-connections.test.cjs:172` 的 `EPERM` / `CONNECTIONS_WRITE_FAILED`，均发生在未改动的既有模块；单独复跑 `material-library.test.cjs` 12/12 通过，`tts-connections.test.cjs` 单测此前 13/13 通过）。最终代码上的 `stage-label.test.cjs`、`ui-fast-export-c.cjs`、`a2-ui-compatibility.cjs`、`ui-caption-layout.cjs` 均已复跑通过；未通过放宽既有测试或重试逻辑掩盖该环境瞬态问题。
- Python 全量回归：`node tests/ui-stage7-unit-regression.cjs python`；报告 `src/app/tests/.cache/stage7/f2cf85dd-33c3-418b-bd5d-f8bf5ca46810/`；100 tests / 95 pass / 5 errors（`FAILED (errors=5)`，命令因既有环境差异退出码 1，无新增失败）；5 项与 A3/B 验收确认的本机 FFmpeg 8.1.2 AAC 尾帧环境差异完全一致：`test_caption_presentation` 1、`test_music_fade` 1、`test_stage5_media` 2（`test_basic_bgm...`、`test_three_stage...`）、`test_stage6_plan` 1，全部为 `ValueError: AAC呈现终点未完整覆盖口播`；生产尾差/AAC 断言未放松；新增 `test_label_cache.py` 6 项全通过。
- 新增 C 阶段无头 Electron UI 验收：`node tests/ui-fast-export-c.cjs` 通过（9/9 checks，报告 `src/app/tests/.cache/stage7/fast-export-c-0460153c-6555-4e0c-88c9-47280608afde/fast-export-c-report.json`，5 张截图均非空）：
  - 编辑器预览使用共享透明 PNG（无旧 DOM 标签）：`1080×1920` 原尺寸、alpha bbox 居中、≥14% 顶部安全区、横向画面标签位于主画面上方；`showTags` 关闭立即隐藏，重新开启复用 renderer 缓存无新增 IPC/后台渲染。
  - 标签 300ms 防抖：连续输入期间 0 新增 IPC/后台渲染，防抖后仅 1 次请求且为最后文本；live 草稿在失焦前即更新 PNG、保持焦点、不提交历史/不重跑配音/不重建视频播放器；Esc 取消恢复旧 PNG 且无新增提交。
  - IME 合成期 400ms 无 live 请求，`compositionend` 后 300ms 仅渲染 1 次；Enter 单次提交历史并复用刚生成 PNG；失焦单次提交并取消未触发防抖。
  - 口播输入不触发任何标签 IPC/缓存渲染；发布页 A2 预览复用同一哈希 PNG（`cacheHit=true`，无新增 `--label-plan`/视频渲染），首音图信号 `1312.6ms` 出现（阈值 `<5000ms`），播放位置前进且未重建预览播放器。
  - 导出真实 task-service 1 次 `--plan` 渲染并显式传入 `--label-cache`；归档递归零 `label-\d+.png` / `labels.ffconcat` / `.render-*` 残留；缓存目录仅 4 张合法 64 位哈希 PNG、无 `.tmp-/.plan-/.render-`，最终标签缓存复用后 mtime/SHA-256 未改写；成片 `0.3s` 帧标签字形 5,602/5,602 像素与底色 24,614/24,614 像素命中缓存 PNG（100%）。
  - 自有隐藏静音 Electron 窗口、真实 IPC/FFmpeg/Pillow、无 console error 或越界写入；截图均 1899×1073 非空。
- A2 兼容：`STUDIO_A1_BASELINE_ROOT=...tests/.cache/a1-performance/4a84b1a2-d771-44d0-b53e-1eb58f46aa98 node tests/a2-ui-compatibility.cjs` 通过（报告 `src/app/tests/.cache/stage7/a2-compat-5b4e8bcc-937a-4bf6-800b-60ec00824cff/compatibility.json`；说明：本机既有 A1 基线目录为 `4a84…`，脚本默认硬编码的 `cd9d…` 目录不在本机缓存中，故通过既有环境变量指定；脚本标签断言已改为 PNG 缓存键/URL 与 1080×1920 原尺寸映射）。`ui-caption-layout.cjs` 通过（报告根 `tests/.cache/stage7/277f98b3-88ec-4e2e-95fd-9e8dff34ac03/`）。
- A3 基准核验：`node tests/a3-fast-export-benchmark.cjs --durations=15 --label=after-c` 通过，证据根 `tests/.cache/a3-benchmark/after-c-bb11064e/fixture-15/`；4 段 15s 导出 `passed=true`，墙钟 `66.607s`（A3 对照记录 15s 默认链 75.331s，本次略快，属同机运行波动范围，不宣称为 C 收益），成功视频编码 5 次（4×QSV core + 1×QSV final，另有 1 次既有 NVENC 失败尝试）、ffprobe 7 次（6 轻量 + 1 完整 count_frames）、`final.mp4` 8,709,444 字节（SHA-256 `f2cb448d…`，与 A3 同夹具对照体积一致）、归档零标签临时残留、缓存目录含 4 张哈希 PNG。
- 受保护四个文件 `archive-service.cjs`、`project-model.cjs`、`timeline-plan.cjs`、`narration-service.cjs` 对 `main` 零差异；`git diff --check` 通过；阶段 B 遗留无害旧 CSS 未改动。

## 改动文件清单

- 生产代码（Python/Node/前端）：
  - `src/app/multistage_media.py`
  - `src/app/desktop/core/label-service.cjs`（新增）、`src/app/desktop/core/preview-service.cjs`、`src/app/desktop/core/task-service.cjs`、`src/app/desktop/core/frontend-preview-service.cjs`
  - `src/app/desktop/main.cjs`、`src/app/desktop/preload.cjs`、`src/app/desktop/stage-session.cjs`
  - `src/app/src/App.vue`、`src/app/src/cover/FrontendMediaPreview.vue`
  - `src/app/src/stages/FrontendPlaybackView.vue`、`StageEditor.vue`、`StageInlineEdit.vue`、`stage-editor.css`、`subtitle-presentation.mjs`
  - `src/app/src/stages/StageLabelImage.vue`（新增）、`label-key.mjs`（新增）、`useStageLabelImage.mjs`（新增）
- 测试：
  - 新增：`src/app/tests/stage-label.test.cjs`、`src/app/tests/test_label_cache.py`、`src/app/tests/ui-fast-export-c.cjs`
  - 适配：`src/app/tests/a2-ui-compatibility.cjs`、`caption-presentation.test.cjs`、`helpers/electron-ui-harness.cjs`、`ui-caption-layout.cjs`、`stage6_media_evidence.py`、`test_a3_fast_export.py`、`test_caption_presentation.py`、`test_stage5_media.py`、`test_stage6_plan.py`
- 文档：本文件、`docs/development-plan.md`。

## 复测入口

工作目录 `src/app`，复用现有依赖与 `runtime.local.json`，不安装依赖：

```powershell
npm.cmd run build
node tests/ui-stage7-unit-regression.cjs node
node tests/ui-stage7-unit-regression.cjs python
node tests/a2-ui-compatibility.cjs
node tests/ui-fast-export-c.cjs
node tests/ui-caption-layout.cjs
node tests/a3-fast-export-benchmark.cjs --durations=15 --label=after-c
```

## 遗留与边界

- 本机 Python 全量回归中 5 项 FFmpeg 8.1.2 AAC 尾帧环境差异沿用前序阶段已知结果，不代表生产断言放松；详情见验证节。
- `a2-ui-compatibility.cjs` 在本机需通过 `STUDIO_A1_BASELINE_ROOT` 指向现有 A1 基线（`.../a1-performance/4a84b1a2-d771-44d0-b53e-1eb58f46aa98`），因为脚本默认硬编码 UUID 的本地缓存不存在；未改动该默认基线逻辑。
- `ui-fast-export-c.cjs` 为自有隐藏静音 Electron + 真实 FFmpeg/Pillow + 离线配音 fixture；不验证人工扬声器听感或真实联网 TTS。
- Node 全量回归在当前多进程高并发本机环境下，偶发未改动模块的 Windows 原子重命名 `EPERM` / `CONNECTIONS_WRITE_FAILED` 瞬态失败（见验证节）；本批首次全量绿灯报告已保留，最终代码相关单元与全部 UI 验收均单独复跑通过，未修改无关模块的写入逻辑。
- 阶段 B 遗留的无害旧 CSS 按本轮边界保持原状；如需清理请作为独立可选项处理，不在 C 提交内。
- 旧任务归档字节不重写；历史阶段专用 UI 脚本不在全量回归入口，本轮已重跑受标签影响的 `ui-caption-layout.cjs`、`a2-ui-compatibility.cjs` 与新增 `ui-fast-export-c.cjs`。
- 仅本地提交在 `feat/fast-export-c`；未 push、未合并 main、未打包替换正式安装包/用户数据。
