# 阶段 2 独立代码审查

- 日期：2026-12-01；角色：独立代码审查者，未参与本阶段分析、裁决或业务实现。
- 基线：`56806ae`；分支：`feat/template-bundles`；范围为该基线到当前未提交生产差异及新增源文件。已读工作空间/项目规则、软件开发技能审查规则、`stage2-brief.md`、`stage2-decision.md`、`design/stage2-ui.md`。
- 审查期间生产代码冻结。主控只调整 UI 自检脚本和状态文档；审查者未修改正式代码、未提交、未使用 CUA 或用户真实数据。仅本报告与经主控要求保留的忽略目录探针为本角色写入。
- 冻结版 Git blob：`main.cjs=de6dca53bff1d9d108e02077ad28543e2ae8988e`；`App.vue=43ff3a05442ffe9a9f3a9d0ac0c42da3a17d7135`；`MaterialLibrary.vue=6f3f03756abda874fe543b38f7e4fb341ebd0b05`。后续修复须另行复审，不自动继承本轮结论。
- **当前结论：代码审查通过。原 R1–R4 及追加 R5、R6 均已修复并通过独立复审，可由独立测试者完成受影响复验及其余运行检查。初轮问题和各轮证据保留在下文；阶段 2 整体完成仍需独立测试结论。** 本结论不能由作者自检通过替代。

## 需求与工程核验

完整五项快照、独立修订、默认仅新草稿、素材引用保护和快照生成链路已接通。`material-library.cjs` 共用原串行/跨进程锁；迁移先独占保存原 Buffer 再写 v2，未知字段保留；模板与单项分离，图片/字体固定 ID 并核验登记摘要，音乐复制到唯一受管文件。模板解析在一个库锁内获取完整修订，主进程一次准备并提交路径、摘要与来源，失败不留下半套选中路径。TaskService 对任务副本和初始平台素材副本核验摘要，初始失败不启动 runner，后期平台失败保留有效视频。现有任务格式和手动平台编辑路径保留。

下面的问题集中于新增草稿协议与原有异步界面的衔接。当前测试可证明存储、正常 IPC 和媒体闭环，但不能证明这些时序安全。

## R1：P1，普通刷新后草稿代次无法恢复

- 位置：`src/app/src/App.vue:18`、`:218`、`:273`；`src/app/desktop/main.cjs:143`、`:151`（本轮冻结版行号）。
- 首次挂载将 renderer 的 `draftEpoch=0` 发送给 `new-draft`，main 成功后变成 1。普通 renderer Reload/F5 保留 main，但 App 重建为 0，并再次发送 `newDraft(0)`。main 严格比较后始终返回 `STALE_DRAFT`，响应又没有当前代次，renderer 无法重新同步。`finally` 仍解锁页面，此后“新建空白任务”和模板套用均持续失败。
- 独立探针执行真实 main IPC handler 和真实 App setup 的两次挂载：首次 `{epoch:1,error:''}`；第二次 `{epoch:0,error:'无法初始化空白任务：当前草稿已改变，请重试。'}`；再次新建仍相同。直接套用 epoch 0 也返回 `STALE_DRAFT`。没有可打开历史任务的新用户只能重启程序恢复。这属于正常刷新后的可恢复性回归，无需引入跨进程事务恢复机制。
- 复审条件：增加安全的首次挂载同步/握手，在保留严格 expected epoch 检查的前提下恢复当前协议；重复刷新及刷新后新建/套用可成功，过期在途请求仍被拒绝；初始化失败不要留下界面与 main 的选择错配。

## R2：P1，较早的单项预设响应会覆盖已套用模板

- 位置：`src/app/src/App.vue:225`–`:253`，尤其 `:233`–`:235`、`:247`–`:252`。
- `applyLibraryConfig` 仅在入口检查 `draftLocked`，既不占用前端在途门禁，也不捕获/检查 `uiRevision`。配音预设可以等待慢 `loadVoices()`；封面预设可以等待 `FontFace.load()`。等待期间用户可以套用整套模板，模板成功后旧方法继续赋值，覆盖新快照并重新选中旧单项来源。
- 独立 VM 探针先选旧配音预设（Xiaoxiao / 0.8），延迟音色目录，然后套用新模板（Yunxi / 1.2）。模板完成时显示 Yunxi / 1.2；旧音色目录返回后变回 Xiaoxiao / 0.8，`chosenConfigs.voice='old-voice-preset'`，但 `appliedTemplateRef` 仍是新模板。封面路径还会产生 main 已提交模板素材、界面迟到显示旧素材和旧样式的错配。
- 复审条件：单项应用与模板/新建/加载共用前端短门禁，跨 await 检查代次；封面业务赋值同步提交后将字体作为独立预览增强，迟到预览不得写回业务值。补测慢音色目录、延迟 FontFace，以及单项自动刷新与模板并发。

## R3：P2，套用或新建后旧配音试听仍会重新播放

- 位置：`src/app/src/App.vue:51`–`:56`、`:171`–`:177`、`:288`–`:289`。
- `stopDraftAuditions` 只暂停当前播放器并清 URL；在途 `previewVoice` 仅比较 voice/rate，没有草稿/请求代次。套用相同音色和语速的模板（常见默认值）或新建空白时，旧请求返回仍会写入 URL，`listenToVoice` 随后自动 `play()`。换音色/语速也未暂停正在播放的旧音频。
- 独立 VM 探针：旧试听请求在途，模板成功后 `{plays:0,pauses:1,url:''}`；释放旧响应后变为 `{plays:1,url:'old-pending-audition'}`。这违背裁决中“停止旧试听”和迟到响应隔离要求。
- 复审条件：独立试听请求代次结合 uiRevision；在每个 await 后及 play 前核对。新建/模板/任务切换和音色/语速变化时使旧请求失效并暂停旧音频；旧错误也不能覆盖当前提示。覆盖相同值模板和新建的迟到响应。

## R4：P2，预览区继承全局 section 背景造成文字近乎不可读

- 位置：`src/app/src/MaterialLibrary.vue:244`、`:249` 及其 `.preview-block` / `.live-heading` 样式；App 的全局 `section` 背景规则。
- 新预览容器使用 `<section class="preview-block">`，继承暖白背景，而 `.live-heading strong` / 提示文字沿用深色 `.live-sample` 中的浅色文字。主控先指出后，本审查者独立查看实际截图确认：字幕“画幅与字幕 · 9:16”标题及底部说明近乎白底白字，封面同一结构受影响。
- 实看证据：`src/app/tests/.cache/stage2/ui/ad5d9ec6-7779-4cf3-abb7-6d99961f8b4b/screenshots/template-subtitle.png`。这是主控运行产生的截图，本角色只做了独立图像复核，不将其记为本角色独立 UI 操作测试。
- 复审条件：消除不适用的全局 section 继承或显式配套背景/前景；重新实际查看字幕、比例、封面截图，检查 1300×900 与 840×650 下文字、主要操作和滚动。

## 独立执行的检查

1. `node --test tests/material-library.test.cjs tests/template-library.test.cjs tests/asset-integrity.test.cjs`：34/34 通过。包含 v1 原字节备份、并发迁移、备份/rename 故障原库不变、五项保存/修订隔离、失效素材与受管音乐、引用保护、摘要源/目标改写及 runner 零调用。
2. 通过 `require_escalated` 使用现有私有运行时执行 `node --test tests/template-integration.test.cjs tests/task-service.test.cjs tests/video-selection.test.cjs`：9/9 通过。真实 IPC + 本地离线配音媒体闭环、MP4 与三平台封面、历史记录字节不变、任务冻结/取消/平台失败回归均通过。全程临时隔离数据，不调用真实 TTS、不修改运行配置或依赖。
3. 可重复故障探针：工程根 `src/app` 执行 `node tests/.cache/stage2/review-probes.cjs`。探针读取当前 App setup，用轻量 Vue refs VM 和真实 main IPC mock，无桌面/网络。当前三个结果 `epochReload.stale`、`presetRace.stale`、`previewRace.stale` 均为 true，因此预期退出 1。主控要求保留该入口供修复复验；探针在忽略目录内。
4. 完整阅读新增 `template-resolver.cjs`、`asset-integrity.cjs`、`LibraryConfigFields.vue` 及修改调用链和相关测试；本次未自行重建 dist，避免与主控 UI 自检并发构建。

## 局限与下一步

本角色未独立驱动完整模板 UI 流程，也未验证系统听感或真实在线 TTS；这些不在上述通过项中。独立测试角色应在修复及代码复审后运行真实隐藏 Electron 的完整五项编辑/另存/删除/重开、默认两个入口、旧任务前后文件树、失效反馈、两尺寸截图及原片/稿件保留场景。

上述为初轮留存结论。四项修复后由本审查者对当前差异复审；验证探针的预期状态、查看新增回归测试并确认没有放宽 main 的草稿冲突保护，再更新结论。初轮结果不得用于标记阶段 2 已完成。

## 修复后独立复审（2026-12-01）

**原四项修复复审结论：R1–R4 均已关闭。该结论绑定下述版本与范围；随后追加检查发现 R5，当时须先完成其修复复审再启动独立运行测试。R5 的当前关闭结论见文末。阶段 2 整体完成仍需独立测试结论。**

复审目标为原四项及受影响调用链。重新读取当前 App setup、main/preload 新 IPC、预览容器、两份新增测试和 UI 报告；未修改正式代码。已核对素材库、TaskService、模板解析器、摘要模块及共享字段组件的 blob 与初轮相同，因此保留初轮 43 项独立检查证据，不声称本轮重跑了所有存储/媒体检查。

当前复审版本 Git blob：

| 文件（相对 `src/app`） | Git blob |
| --- | --- |
| `desktop/main.cjs` | `63a0aa14e76c5e24e2b2a06392c702c39f1022d7` |
| `desktop/preload.cjs` | `6febb23e14481302c7397f355ff21486e462308c` |
| `src/App.vue` | `0c3c78b218b1c2c84587f4f37fde385a81428e2b` |
| `src/MaterialLibrary.vue` | `3d2bf456bd5535d1aa213fe04f3fc1d8e30357d5` |

### 草稿刷新恢复复查

R1 关闭。新增 `get-draft-state` 只返回当前 epoch，不变更 main 草稿；preload 暴露该读取；挂载收敛后先读取 epoch 再严格 `newDraft`。`library-use-template` 与 `new-draft` 的过时代次检查、main 短门禁和提交前再次检查均保留，没有采用无条件忽略 epoch 的方式。

重跑独立 `review-probes.cjs` 的真实 main IPC + 两次 App VM 挂载：首次 epoch 1，第二次 epoch 2，再次新建 epoch 3，全程 error 为空，`epochReload.stale=false`。新增真实 Vue refs 测试还从 main epoch 3 模拟两次 renderer 重建，均创建成功。独立测试者应补一个真实隐藏 Electron Reload/F5 后的新建与套用场景，核对实际 preload/renderer 生命周期。

### 单项预设与模板并发复查

R2 关闭。`configApplying` 纳入统一 `draftLocked`；单项入口同步占门禁并取得 uiRevision，在音色/字幕/音乐/封面响应后核验当前操作，finally 释放；封面五项业务赋值不再等待 FontFace，字体仅做独立且带 uiRevision/fontRevision 的预览增强。

原独立慢音色探针现表现为：单项请求在途时模板请求被前端门禁拦下，旧请求完成后没有任何模板来源错配，`presetRace.stale=false`。新增真实 Vue refs 测试额外确认门禁释放后再次套用模板确实生效，并确认迟到 FontFace 不加入新草稿预览、不覆盖 titleFont/customFont。因此不是通过永远禁用模板规避问题。

### 迟到试听复查

R3 关闭。试听具有独立 request 和 uiRevision，在后端响应、nextTick、play 前及播放/错误回写处核验；模板/新建/卸载使旧请求失效，音色与语速变化使用同步 watcher 暂停旧试听并清状态。

原独立相同音色模板探针现为：模板后 URL 为空，旧响应到达后仍为空，自动 play 次数维持 0，`previewRace.stale=false`。新增真实 Vue refs 测试覆盖相同值模板、新空白及改语速暂停；迟到错误回写也受 current 检查约束。

### 预览可读性复查

R4 关闭。四个 `.preview-block` 容器由 section 改为 div，消除 App 的全局 section 背景/边框继承。本角色独立实际查看下述修复后截图：字幕/封面预览标题、说明均恢复为深底浅字；窄屏为纵向排布，截图内字段与分组没有横向裁切。窄屏页面允许正常纵向滚动，不将当前截图未包含下方保存按钮误判为按钮被删除或不可达。

实看证据根：`src/app/tests/.cache/stage2/ui/d083a874-4267-432a-a912-3e98f94917f2/`；文件为 `screenshots/template-subtitle.png`、`screenshots/template-cover.png`、`screenshots/template-editor-small.png`。本角色还读取了 `templates-ui-report.json`：840×650 检查无横向溢出，隐藏静音窗口、`outsideWrites=[]`、`errors=[]`。这些 UI 操作与截图由主控生成，本角色只作独立图像及报告复核，仍不冒充独立操作测试。

### 本轮独立运行结果

- `node --test tests/app-draft.test.cjs tests/template-resolver.test.cjs`：7/7 通过；实际执行当前 setup 与真实 Vue refs，另核验失效默认保留旧个人素材、离线音色不替换、旧默认损坏整体基础回退。
- `node tests/.cache/stage2/review-probes.cjs`：退出 0；原三个 `stale` 全为 false。该探针未改生产代码，也没有网络、真实 UI 或用户数据操作。
- 主控构建和完整隐藏 UI 自检通过的陈述作为补充证据；本轮未自行重建 dist 或重跑主控 UI 套件。后续独立运行测试继续按原范围执行，真实在线 TTS、系统听感和冻结包等未执行项须如实保留限制。

## R5 追加检查：P1，新增模板内容挤压创建页四项配置卡片

初次记录状态：待主控局部修复及增量复审；现已修复关闭，见下节。该项由主控追加指出后，本角色独立实际查看 `d083a874-4267-432a-a912-3e98f94917f2/screenshots/template-applied-create.png` 确认：四张制作配置卡片压成近零高度，配音/音乐和字幕/封面两行相互重叠，文字与选择控件不可辨认，管理入口也与卡片重叠。

位置：`src/app/src/creation-page.css:53`、`:54`、`:90`。原创建表单使用固定高度及分数行，卡片 `min-height:0`；第二卡新增模板选择、说明和套用通知后，`config-selects` 的 `flex:1;min-height:0` 加 `minmax(0,1fr)` 行允许网格收缩到零。新增模板区域触发了原布局约束，本阶段必须解决。

复审条件：创建表单与卡片按内容保留足够高度，在 1300×900、840×650 的已套用通知存在时，四卡及内部选择、试听、管理入口不重叠且可操作；允许页面正常纵向滚动，生成入口仍可达。新增真实 DOM 几何断言应检查卡片有合理正高度、两行边界不相交、子控件未挤出卡片，并实际查看两尺寸截图，不能仅依赖 document 无横向溢出。

## R5 修复后增量复审（2026-12-01）

**结论：R5 关闭，代码审查通过，可按 L3 顺序进入独立运行测试。本轮没有新增阻断问题。** 唯一生产增量为 `src/app/src/creation-page.css`，blob 为 `84d5a25038bca08b106d8b1d4fcf7581bd8fa7af`；App/main/MaterialLibrary 的 blob 与上一轮一致。测试附带调整 `src/app/tests/job-integration.test.cjs`，blob 为 `90260fb4516adda5b1c5487f22314e3aa45ed2bf`。

### 创建页布局复查

重新读取 CSS 相对基线的全部差异及上下文：表单由固定分数行改为内容行，原素材/平台卡保留最小高度；配置卡按内容布局，四卡网格取消 flex 收缩且各行保留最小高度，管理入口改最小高度。侧预览依据视口高度 sticky，避免因左侧内容变高而把生成入口推到长面板底部。没有隐藏模板通知或配置控件来规避高度问题。

本角色独立实际查看最终证据根 `src/app/tests/.cache/stage2/ui/94df82fa-17e2-48ae-83ec-59ac1a6b008d/` 下的 `screenshots/template-applied-create.png` 与 `screenshots/template-create-small.png`：模板通知存在时四卡均清晰成两行，未再出现文字/选择控件重叠；窄屏保留试听和生成入口，页面正常纵向滚动。读取 `templates-ui-report.json`，并单独运行 Node 对其中记录的 DOM 几何重新断言，全部通过：

尺寸口径：正常场景是 BrowserWindow 外尺寸 1300×900，实际 viewport 约 1286×864；本轮小图使用 `setContentSize`，内容/viewport 为 840×650，并不等同于系统最小外窗口。独立测试还须以外尺寸 840×650（预计 viewport 约 826×614，以实测为准）复验布局与控件可达性。

| 检查 | 1300×900 测试窗口 | 840×650 内容尺寸 |
| --- | --- | --- |
| 四卡高度 | 均 56.07 CSS px | 均 47.51 CSS px |
| 两行间距 | 14.23 CSS px | 8.64 CSS px |
| 最下卡至管理入口间距 | 20.09 CSS px | 11.51 CSS px |
| 管理入口距父卡底部 | 17.41 CSS px | 10.74 CSS px |
| 卡片子元素垂直边界 | 全部在卡内 | 全部在卡内 |
| 横向溢出 | 无（记录视口 1286，scrollWidth 1271） | 无（视口及 scrollWidth 均 840） |

已读 `tests/ui-templates.cjs` 新增断言：正卡高、子元素上下边界、两行不交叉、管理入口上下边界，以及真实 renderer reload 后默认初始化、手动模板套用和再次新空白。报告的两个自有隐藏 Electron 进程退出码均 0、`outsideWrites=[]`、`errors=[]`。上述 UI 操作由主控执行，本角色实看截图并独立核算已记录几何，未把它记为本角色独立 UI 驱动；完整独立操作仍交下一角色。

### 媒体测试运行时调整复查

`job-integration.test.cjs` 仅将三个位置中硬编码的 `.venv/Scripts/python.exe` 改为 fixture 已有的 `runtime.backend('platform').command/env`，并设置 `windowsHide:true`。原图片创建、尺寸断言及整个业务断言均保留，没有放宽失败条件，也不修改产品运行时配置、依赖或权限。

本角色通过 `require_escalated` 独立执行 `node --test tests/job-integration.test.cjs`：1/1 通过，34.15 秒；隔离合成、素材快照恢复、封面、导出与取消链路完成。主控全量 Node 首次 66/67 及定向修正的说明作为来源背景，不冒称本轮独立重跑了全量 67 项。

最终代码审查门槛已满足。下一独立测试角色继续验证完整真实操作与缺失/失败场景，保留在线 TTS、系统听感、冻结包等未执行限制；本报告不等同于用户验收、正式发布或生产部署授权。

## R6 音乐同路径重选增量复审（2026-12-01）

**结论：R6（P2）已关闭，代码审查继续通过；交由原独立测试者完成受影响复验。**

问题由独立测试者确认：原 `handleDraft` 仅在路径字符串发生变化时建立新摘要。外部音乐被修改后，用户通过选择器明确再次选择同一个路径，主进程仍携带旧摘要，实际 TaskService 在任何 runner 前拒绝，用户无法通过“重新选择”恢复。这与未重选时应当拒绝改写文件属于不同操作。

本轮唯一生产增量为 `src/app/desktop/main.cjs:86`–`:87`，当前 blob `57b1c87f6aec3a64c67195a7f3fc265d203b39b6`。已重新核对包装器及三个调用方：仅 `select-music`、`select-project-music`、`library-use-music` 返回成功 URL 时，允许音乐路径相同也重新计算该角色摘要；取消/null/错误不刷新。短门禁覆盖重新摘要的 await，异常仍恢复原路径/摘要/来源。其他角色按原路径变化逻辑处理，未显式选择音乐的模板和旧任务来源不会因本次改动自动重登记；库中模板快照摘要没有写入变化。

新增 `src/app/tests/music-reselection.test.cjs`（blob `7f2ea76af54851a8a8414413e659d9a740824f51`）执行真实 main IPC 捕获请求，再交给真实 TaskService 和受控 runner，覆盖未重选、主动重选、取消三条链路，保留摘要及 runner 次数断言。本角色独立执行：

- `node --test tests/music-reselection.test.cjs tests/asset-integrity.test.cjs`：7/7 通过。未重选的源文件改写在 runner 前拒绝；显式同路径重选携带新摘要并通过任务副本核验到达 runner；后续改写再取消选择仍携带上次摘要且不增加 runner；既有源/目标校验和未使用角色等测试同时通过。
- `node tests/.cache/stage2/reselect-probe.cjs`：`stale=false`，capturedHash 等于 newHash，受控 runner 次数 1；保存本轮独立输出至 `src/app/tests/.cache/stage2/reselect-y29Ljj/report.json`。探针用 `unexpected media runner` 主动中断到达 runner 的调用，这次该消息表示摘要验证已经通过，并不表示执行了真实媒体或发现新异常。
- `node tests/.cache/stage2/review-probes.cjs`：退出 0，刷新/单项预设/试听三个旧故障仍全部 `stale=false`。

TaskService、摘要模块及 App/preload/MaterialLibrary/创建页 CSS blob 与上一轮相同；本轮不重复声称已执行完整真实媒体或 UI 套件。后续独立测试应保留“未经主动重选仍拒绝”的受影响复验，避免将修复变成自动接受模板素材改写。
