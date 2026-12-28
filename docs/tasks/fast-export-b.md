# 快速出片 B：轻量导出确认、移除封面/平台选择与旧任务兼容

## 授权与边界（2026-12-28）

用户确认方案后在 `feat/fast-export-b` 启动阶段 B 编码，要求完成后停在 B 汇报，不自动进入 C，不 push、不合并 main、不替换正式包。

- ① 收敛当前 `publish` 页为轻量导出确认：保留左侧 A2 发布预览，右侧仅画幅/分辨率/帧率、`同时导出口播稿` 勾选和「确认并生成」；结果页精简为单栏成片预览与「继续编辑 / 导出成片 / 返回任务」。
- ② 删除已不可达的 `platform` / `font` CLI 动作、映射及 `platform_assets.py` / `font_service.py`；删除前核对字幕字体由 `media_prototype.py` 的 `SUBTITLE_FONTS` + Pillow 独立渲染，不依赖 `font_service.py`。保留 `cover-mask.cjs` / `cover-fonts.cjs` 与五项模板快照的不可见兼容槽位，不迁移、不删除用户磁盘上的旧封面与旧模板数据。
- 旧任务兼容底线：不改写旧任务目录字节；`load-task` 不再因旧封面缺失/损坏阻断打开；旧任务导出 `bundle` 时若归档中已有旧封面 JPG 可继续附带复制，新任务不生成 `平台素材/**`。
- 严格保护 `archive-service.cjs`、`project-model.cjs`、`timeline-plan.cjs`、`narration-service.cjs`：原片仅复制，`final.mp4`、`口播稿.txt`、`meta.json` 及恢复快照/缓存引用零回归。
- 退役的封面专用测试按新流程改写或转为旧任务兼容断言，不以 skip 换绿灯。

## 实现摘要

- 前端界面（`src/app/src`）：
  - `App.vue`：`publish` 页保留 `FrontendMediaPreview`（A2 预览），右侧只保留「视频参数」（视频比例/分辨率/帧率）、「导出选项」（`同时导出口播稿`）与「确认并生成」；移除封面标题/样式、平台选择、封面来源与封面样式弹窗。新任务请求不再携带 `coverTitle`/`coverStyle`/`platforms`/`coverSource`，保留 `exportScript`。
  - 结果页 `.stage3-workspace-single` 单栏显示成片 `MediaPreview`，工具栏仅「继续编辑 / 导出成片 / 返回任务」；导出失败时保留重新选择目录入口；导出一律调用 `export-deliverables`（`bundle`）。
  - `MaterialLibrary.vue` / `LibraryConfigFields.vue`：隐藏封面标签、封面配置、封面预览/编辑、字体/LOGO/IP 图片入口；图片素材仅保留背景图上传与「全部 / 背景图」筛选；模板编辑仅保留配音、字幕、背景音乐、视频比例四组，但模板保存/解析仍保留不可见五项快照兼容槽位（含 `settings.cover`）。
  - `TaskReadOnlyView.vue`：只读任务页改为视频单栏预览，导出只发 `{taskId, kind:'bundle'}`；`stage3.css` 增加单栏布局；`StorageSettings.vue` 归档示例去掉「平台素材 / 各平台封面」。
- 主进程/预加载（`src/app/desktop`）：
  - `main.cjs` / `preload.cjs`：删除 25 个封面/字体/平台相关 IPC 与 preload API；`inspectTask` 不再返回平台封面数据；`library-import-image` 仅允许背景图；旧素材库/模板的字体、IP 图片、封面配置数据保留在磁盘但不暴露新入口。
  - `load-task`：忽略旧 `assets.logo/mask/font`，只恢复 `subtitleMask`；不再读取、规范化或写回 `coverSource`，不改写旧任务 `meta.json`/`task.json` 字节；旧封面缺失/损坏或旧封面参数非法均不阻断打开。`load-task` 设置仅补 `exportScript: data.settings?.exportScript === true`。
  - `exportSaved` / `export-service.cjs`：只接受 `kind === 'bundle'`；导出 `成片.mp4`，若旧归档存在 `平台素材/<平台>/封面.jpg` 则继续按字节附带复制，`settings.exportScript === true` 时附加 `口播稿.txt`；不再生成或要求封面。
  - `task-service.cjs`：设置白名单移除封面/平台字段并保留 `exportScript`；任务素材只归档音乐与 `subtitleMask`；不再生成 `平台素材/**`，不再写 `coverWarnings`/平台结果；旧任务快照/归档流程不变。
  - `backend_entry.py` / `runtime-locator.cjs` / `backend-runner.cjs`：移除 `platform`/`font` 动作与映射；删除 `platform_assets.py`、`font_service.py`。确认字幕渲染使用 `media_prototype.py` 的 `SUBTITLE_FONTS`（Microsoft YaHei / SimHei / SimSun）与 Pillow，不依赖 `font_service.py`。
  - 保留 `desktop/cover-fonts.cjs`、`desktop/core/cover-mask.cjs`、`desktop/core/cover-source.cjs`、`src/cover-mask.mjs` 与 `desktop/assets/fonts/**`，仅作为旧任务/旧模板不可见兼容槽位；删除仅服务旧封面倒计时的 `src/cover/publish-clock.mjs` 与对应测试。
- 严格保护的四个文件 `archive-service.cjs`、`project-model.cjs`、`timeline-plan.cjs`、`narration-service.cjs` 在 `git diff main` 中零差异。

## 复杂度账本（相对 main / B 前基线）

| 度量项 | B 前 | B 后 | 变化 |
| --- | ---: | ---: | ---: |
| Python 封面/字体后台模块 | 2（`platform_assets.py`、`font_service.py`） | 0 | -2 |
| 退役封面前端辅助模块 | 1（`publish-clock.mjs`） | 0 | -1 |
| CLI 后台动作 | 7 | 5 | -2 |
| 封面/字体/平台 preload + IPC 接口 | 25 | 0 | -25 |
| 导出交付类型 | 3（bundle / covers / cover） | 1（bundle） | -2 |
| 新任务设置持久化封面/平台键 | 4（coverTitle / coverStyle / platforms / coverSource） | 0 | -4 |
| 素材库标签数 | 6 | 5 | -1 |
| 模板可视化分组 | 5 | 4 | -1 |
| 图片素材筛选分类 | 3 | 2 | -1 |
| 生产代码行数（受版本控制文件，diff） | — | — | +166 / -1493，净 -1327 |
| 受保护核心文件差异 | — | — | 0 |
| Node 全量回归断言 | 245 tests / 244 pass / 0 fail / 1 skip | 237 tests / 236 pass / 0 fail / 1 skip | 用例 -8，失败 0，skip 沿用既有黄金夹具缺失 |
| Python 全量回归断言 | 107 tests / 102 pass / 5 env errors | 94 tests / 89 pass / 5 env errors | 用例 -13，5 项均为既有 FFmpeg 8.1.2 AAC 尾帧环境差异 |

没有新增设置项、控件或自由度；账本各项只降不升。

## 回归与验证状态

- 前端构建：`npm.cmd run build` 成功（Vite 7.3.7，1676 modules，`dist/assets/index-B1bij0Ue.js` 1,217.83 kB、`index-D7ijD2eP.css` 520.62 kB，仅保留既有大 chunk 警告）。
- Node 全量回归：`node tests/ui-stage7-unit-regression.cjs node` 退出码 0，报告 `src/app/tests/.cache/stage7/19690d1e-d079-454a-a548-a151900651f1/`；237 tests / 236 pass / 0 fail / 1 skip（沿用既有 stage3 黄金夹具缺失 skip），耗时 387.1s。
- Python 全量回归：`node tests/ui-stage7-unit-regression.cjs python`，报告 `src/app/tests/.cache/stage7/a89d98b8-5406-4d0c-aa53-8415f5f2f56c/`；94 tests / 89 pass / 5 errors（`FAILED (errors=5)`，命令因既有环境差异退出码 1，无新增失败）。5 项与 A3 验收确认的本机 FFmpeg 8.1.2 AAC 尾帧环境差异完全一致：`test_caption_presentation` 1、`test_music_fade` 1、`test_stage5_media` 2（`test_basic_bgm...`、`test_three_stage...`）、`test_stage6_plan` 1，全部为 `ValueError: AAC呈现终点未完整覆盖口播`；生产尾差/AAC 断言未放松。
- 新增 B 阶段无头 Electron UI 验收：`src/app/tests/ui-fast-export-b.cjs` 通过（7/7 checks，报告 `src/app/tests/.cache/stage7/8d20b057-717d-4758-a98d-708d988b850d/fast-export-b-report.json`，7 张截图均非空）：
  - 素材库标签仅保留成套模板/配音/字幕/背景音乐/图片素材；图片仅上传背景图与「全部/背景图」筛选；模板分组无封面。
  - 发布页保留左侧 A2 预览；右侧仅画幅/分辨率/帧率、`同时导出口播稿` 与「确认并生成」；无封面/平台节点与文字；口播稿勾选可切换。
  - 新任务原片按字节复制归档；`成片/final.mp4`、`口播稿.txt`、`meta.json` 齐全；`settings` 无封面/平台字段且不生成 `平台素材` 目录。
  - 结果页单栏成片预览，工具栏为「继续编辑 / 导出成片 / 返回任务」；导出仅生成 `成片.mp4` + `口播稿.txt`，字节与归档一致且无平台封面文件。
  - 「继续编辑」恢复稿件；首页重开进入单栏只读预览，继续编辑回到结果页，「返回任务」回首页。
  - 旧任务封面缺失/损坏归档均不阻断预览与 `load-task` 打开，`task.json` 字节不变；旧任务 `bundle` 导出附带已有 `小红书-封面.jpg` 且不改写归档原文件。
  - 自有隐藏静音 Electron 窗口、真实 IPC/FFmpeg、无 console error 或越界写入；截图均非空。
- 定向重写验证：Python 六个退役封面测试文件按新流程/旧任务兼容改写，移除被删模块导入；Node `stage5-task.test.cjs` 等定向断言通过。

## 改动文件清单

- 生产代码：`src/app/backend_entry.py`、`src/app/desktop/core/{backend-runner.cjs,export-service.cjs,runtime-locator.cjs,task-service.cjs}`、`src/app/desktop/{main.cjs,preload.cjs}`、`src/app/src/{App.vue,LibraryConfigFields.vue,MaterialLibrary.vue}`、`src/app/src/cover/stage3.css`、`src/app/src/settings/{TaskReadOnlyView.vue,StorageSettings.vue}`、`src/app/scripts/build-acceptance.cjs`。
- 删除文件：`src/app/platform_assets.py`、`src/app/font_service.py`、`src/app/src/cover/publish-clock.mjs`、`src/app/tests/publish-clock.test.cjs`。
- 测试改写：`src/app/tests/{app-draft,asset-integrity,cover-mask-modes,cover-stage3,export-stage3,headless-core,ipc-stage3,job-integration,runtime-runner,stage5-start-gate,stage5-task,task-inspect-fast,task-service,template-integration,tts-integration,video-selection}.test.cjs`；Python `src/app/tests/test_{platform_assets,cover_fonts,cover_mask_modes,builtin_cover_fonts,stage3_cover_sources,stage5_media}.py`；`src/app/tests/ui-stage7-packaged.cjs` 更新退役后台动作与只读预览断言。
- 新增验收脚本：`src/app/tests/ui-fast-export-b.cjs`。
- 文档：本文件、`docs/development-plan.md`。

## 复测入口

工作目录 `src/app`，复用现有依赖与 `runtime.local.json`，不安装依赖：

```powershell
npm.cmd run build
node tests/ui-stage7-unit-regression.cjs node
node tests/ui-stage7-unit-regression.cjs python
node tests/ui-fast-export-b.cjs
```

## 遗留与边界

- 本机 Python 全量回归中 5 项 FFmpeg 8.1.2 AAC 尾帧环境差异沿用前序阶段已知结果，不代表生产断言放松；详情见验证节。
- `ui-fast-export-b.cjs` 为自有隐藏静音 Electron 窗口 + 离线配音 fixture + 真实 FFmpeg；不验证人工扬声器听感或真实联网 TTS。
- 历史阶段专用 UI 脚本不在全量回归入口；本次以新增 `ui-fast-export-b.cjs` 验证 B 新流程与旧任务兼容，仅同步修正 `ui-stage7-packaged.cjs` 中直接依赖已删除后台动作/旧封面元素的断言。
- 仅本地提交在 `feat/fast-export-b`；未 push、未合并 main、未进入 C、未替换正式安装包/用户数据。
