# 桌面阶段2独立代码审查

- 角色：未参与实现的独立审查 Agent；不修改正式源码，不启动用户桌面或浏览器，不触碰真实素材库、任务、凭据。
- 任务：desktop-v1.0 的 UI-02-01 / UI-02-02；L2 审查。
- 审查基准：`fc7b0023469fadb22c902034d89f6689a6a15d6b`；分支 `feat/ui-stage2-library`。审查对象为当前未提交差异及新增 `src/app/src/library/`，不是仅审查 HEAD。
- 需求依据：`docs/tasks/ui-stage2-brief.md`、`docs/development-plan.md`、`design/studio-v11.md`、V12 Token 和视觉基线。审查规则依据软件开发 Skill 的 `quality/review-rules.md`、`workflows/code-review.md` 及审查结果模板。
- 最终状态：2026-12-02 独立代码审查及复审通过，无剩余阻断项；可交付阶段2用户验收。本结论不代替用户验收、正式质量审查、合并或发布授权。

## 需求与关键交互检查

六类列表共用 LibraryCard、HomeIconButton 与 HomePagination；列表按 8 项分页，预览和标题承接选用，模板角落星标承接默认。保存、另存、删除、默认与套用仍调用原有 IPC，模板保存保留 expectedRevision，默认继续仅由新建空白任务读取。单项套用和整套套用没有新增清稿件、清原片逻辑。

配置页保留原字段和存储格式，改为顶部工具栏及单列 ConfigRow。音乐倍速仅作旧值只读显示，新增默认仍为 1；normalizedSettings 不重置旧 speed，列表/编辑试听都读配置原倍速。保存、资源选择、删除和服务连接管理期间，confirmLeave 拒绝离开；修改后的取消继续经过未保存确认。新增试听请求以计数和组件存活状态丢弃迟到结果。

本次差异未进入封面导出、归档、Python/FFmpeg、任务核心或多阶段制作。未增加依赖、远程调用端、秘密字段或生产数据迁移。

## 独立执行检查

1. 阅读 `git diff fc7b002`、新增组件和局部主题；追查 App 调用方、preload 与 main 的真实 IPC 返回字段及素材库/模板存储校验。
2. 在 `src/app/` 执行：`node --test tests/material-library.test.cjs tests/template-library.test.cjs tests/template-resolver.test.cjs tests/app-draft.test.cjs tests/music-reselection.test.cjs tests/tts-connections.test.cjs`。52/52 通过，0 失败，0 跳过；这些用例在临时目录建立隔离数据。
3. 通过 Node VM 直接执行当前 MaterialLibrary.vue 的实际 setup 脚本，保留 Vue ref/computed/watch/nextTick，mock IPC 和媒体对象，不运行 GUI、不写数据。10 组探针通过：六类 9→8 项删除末页回退；图片筛选回第 1 页；保存 busy 拒绝离开并保留 1.5x；切分类丢弃迟到配音；模板配音/BGM 分别选 URL，并以正确音量/倍速播放。此证据不替代实际 DOM 或音频听感验收。
4. 仅在内存中的源码副本移除分页钳制后，同一实际 setup 探针按预期失败；正式源文件未修改，证明对应探针能检出该边界回归。
5. 复审最新 refresh 实现，直接运行实际 setup 的 3 组探针均通过：成功重读清除旧错误；在途刷新期间的新错误保持；被后发刷新取代的旧响应不覆盖新数据或 loading 状态。
6. 亲自查看最终永久证据中的标准列表、配音编辑及字幕编辑截图，以及成功运行的最小窗口、125%/150%页面缩放截图。9 项列表按四列/两行展示 8 项，分页沉底；编辑为等高浅色双栏及单列表单。最小窗口和缩放下保存按钮可见、无页面横向溢出，长表单在内部滚动。旧全局主题已通过 `.app:not(.library-mode)` 排除新路线，两项反馈均已关闭。
7. 重新读取范围证据并直接执行 Git 只读比对：受保护路径无差异；App 从原成品页模板开始的后续模板与 styles 和基准逐字相同。`scope-check.json` 内全部 9 项记录的 SHA256 与当前工作树一致；另核对 3 个新增 library 文件，产品源码快照见文末。

## 最终构建与交互证据复核

永久入口为 `docs/tasks/evidence/ui-stage2/verification.json`，审查者已实际读取相应原始报告和构建/回归日志，未只依赖主控口头结论。

| 检查 | 核对结果与证据 |
| --- | --- |
| 最终构建 | `src/app/tests/.cache/ui-stage2-build.log`：Vite 构建通过，16.86 秒；产物 `index-DzV_WTvM.css` / `index-D5vEBHrm.js`。保留既有整包超过 500 kB 的提示，本轮未扩范围拆包。 |
| 素材库真实桌面链路 | 永久 `library-report.json`，最终 run `122b184c-df68-48b3-be4f-cb940ee77248`：7 组通过，覆盖六类列表/分页、空名及同名拒绝、保存/另存/重开、未保存离开、两路试听、旧 speed、新配置 1x、默认仅新建、套用保留稿件/原片、删除取消及末页回退、图片筛选/预览/缺失、缩放与重启持久化。 |
| 隔离与退出 | 上述报告错误为空；`audit.errors`、`outsideWrites`、`blockedNetwork` 均为空；窗口不可见且静音；关闭和重开后的最终退出均 code 0。 |
| 既有制作/模板/连接回归 | `src/app/tests/.cache/ui-stage2-regression.log` 明确包含 `PASS ui-smoke.cjs`、`PASS ui-templates.cjs`、`PASS ui-tts.cjs`；原始 IPC、模板修订/独立快照、未接入服务限制及密钥保持/清除/替换链路通过。 |
| 首页回归 | 永久 `home-regression-report.json`，run `dd88f002-aa4c-4cc5-89f1-9f17b3006389`：5 组通过，错误/越界写入/网络均为空，退出 code 0。按正式 `node tests/ui-home.cjs` 入口重跑成功。 |
| 相关单测 | 独立运行 52/52 通过；主控最终同组 52/52 通过记录在 `verification.json`。 |
| 修改范围 | 永久 `scope-check.json` 及独立 Git 比对一致：desktop、Python、创建页/成品页 CSS、依赖与锁文件无差异；旧主题仅排除新素材库路线，未改其他页面主题。 |

配音使用受控离线文件，未验证真实 Edge 网络服务或人工听感。125%/150%为实际 Electron 页面缩放，没有切换系统 DPI。以上边界与本阶段授权及验证方式一致，不将静音播放状态当作扬声器听感通过。

## 问题与建议

| 问题或建议 | 影响和优先级 | 文件／复现证据 | 复审条件 | 当前状态 |
| --- | --- | --- | --- | --- |
| 旧全局主题覆盖 V12 列表及预览的风险 | 原视觉风险已消除 | `src/app/src/studio-theme.css` 的旧 `.app .library…` 规则均限定 `.app:not(.library-mode)`；独立查看上列标准截图确认浅色列表/预览生效 | 最新源码与标准截图已核对 | 已修复并复审关闭 |
| 模板分组、封面分组和预览平台的选中状态只靠 class 表示 | P3 可选建议已采纳 | template-sections、preview-platform、editor-tabs 均补充 aria-pressed，与素材分类一致 | 最新模板源码已核对 | 已修复并复审关闭 |

## 最终结论与视觉检查

最终版本未发现 P0/P1 或剩余 P2 阻断项。首轮主题风险及可访问性建议已处理，受影响源码、成功交互报告和截图已复审。后续若继续修改产品源码，需按影响范围复审；阶段3未审查、未授权启动。

- 窗口控制分层：本轮未改原生窗口控制，独立隐藏桌面截图中业务工具栏保持分层。
- 底部无死白：列表满高及分页距底 24 px 由真实测量确认；编辑双栏填满剩余工作区。
- 卡片/分栏等高：四列两行统一卡片；标准、最小及缩放下编辑和预览顶底一致。
- 表单单列对齐：实际配音/字幕测量为 44 px 行高、16 px 行间距，控件区右边缘一致。
- 冗余说明清理：提示进入问号帮助，异常明确显示；无独立计数行和成排文字卡片动作。
- 列表/图标/分页统一：六类复用 LibraryCard、HomeIconButton、HomePagination；未新增演示记录进入生产数据。

## 审查通过的产品源码 SHA256

下表对应本次未提交工作树，基准提交仍为 `fc7b0023469fadb22c902034d89f6689a6a15d6b`。仅文档、测试记录后续补充不改变这些产品源码哈希。

| 文件 | SHA256 |
| --- | --- |
| `src/app/src/App.vue` | `3be82801f07375eb5e0d529729373758ada356775ba3d4ae63dc0d5fc1e732a5` |
| `src/app/src/LibraryConfigFields.vue` | `935d5db908dd65888366b1e6a4b1d3749427bf9ea4ee59d328d80a5871004504` |
| `src/app/src/MaterialLibrary.vue` | `0f23ca51bb001d81ffb03f717b227c7bc92a4bd80bce30eb171efbae5c53910f` |
| `src/app/src/StudioIcon.vue` | `1321112071af8156695020d7113db0a21be67177d6b4f37c35ee9db226a8e65d` |
| `src/app/src/TtsConnectionsDialog.vue` | `be2eadf7681f992ef0b3f7523f053bcaefd228eaf8fb558b89d15724f6461b7e` |
| `src/app/src/desktop-home.css` | `25d18e1a16c5721ae08aa744adb8211e0dc2c4c894bd6a6168fd2eb179d5feaa` |
| `src/app/src/home/HomePagination.vue` | `382effeaf7e204bae710a2bc8be4a8c4f6218b112aa6700f8135435a503b61d4` |
| `src/app/src/studio-theme.css` | `f251c524e74b2a429261c3cd6c0f6ae8e273365b70a88030706636d2864d7ef6` |
| `src/app/src/library/ConfigRow.vue` | `def5205e60d294fdcd192ff213e83f704bcfe0b9748c55929288c46339e69529` |
| `src/app/src/library/LibraryCard.vue` | `ba3319eb952636e0cfa2eff113be1a178e80057d7a08f33fc1b6a490999e11a9` |
| `src/app/src/library/library-theme.css` | `5b9d50bc355b11824ab4c3fc39cde660a0d424dc4f18240d0a4970cd8d46eae1` |
