# 阶段 2 独立操作测试

- 日期：2026-12-01；任务：成套模板阶段 2；角色：全新独立测试者，未参与业务实现、双分析、裁决或代码审查。
- 结论：**阶段 2 在约定范围内通过独立测试。** 初轮确认的音乐同路径重选缺陷已由主控修复、原审查者关闭 R6，本角色完成受影响复验。当前无遗留阻断项。该结论不等同于用户人工验收、发布或生产部署。
- 依据：工作空间/项目 AGENTS、软件开发 Skill 的 tester/testing、`stage2-brief.md`、`stage2-decision.md`、`design/stage2-ui.md` 与 `stage2-review.md`（含 R1–R6 关闭记录）。不实施阶段 3/4/5。

## 受测版本与环境

项目 `D:\AI-Workspace\Projects\短视频工具`，工程 `src/app`，分支 `feat/template-bundles`，基线 `56806aebf14b44f459c28b5f66f10431b6fbb37a`。受测工作区含阶段 2 未提交修改；本角色不提交、不修改生产代码。

最终关键文件 Git blob：

| 文件（相对 `src/app`） | Git blob |
| --- | --- |
| `desktop/main.cjs` | `57b1c87f6aec3a64c67195a7f3fc265d203b39b6` |
| `src/App.vue` | `0c3c78b218b1c2c84587f4f37fde385a81428e2b` |
| `src/MaterialLibrary.vue` | `3d2bf456bd5535d1aa213fe04f3fc1d8e30357d5` |
| `src/creation-page.css` | `84d5a25038bca08b106d8b1d4fcf7581bd8fa7af` |
| `desktop/material-library.cjs` | `8566463dade0e826efc4a6040297f8c75abb935f` |
| `desktop/core/task-service.cjs` | `9c46b7b60886d0d8537f5a9064bc5edbe07c7528` |

Windows，PowerShell、Node、项目已安装依赖；媒体及隐藏 Electron 通过 `require_escalated` 使用既有 `runtime.local.json` 指向的正常私有运行时，不修改运行配置、权限或依赖。复用已构建 dist；本角色没有重新构建，避免并发产物覆盖。

UI 工具为 `tests/helpers/electron-ui-harness.cjs`。每次只启动自己的隐藏静音 Electron，使用真实 production main/preload/Vue，操作测试窗口的 DOM 和截图；appData/documents/temp/Chromium 均隔离，文件选择与 shell 被拦截，网络请求禁止，配音列表/试听使用本地受控后台。没有 CUA、鼠标键盘模拟、用户窗口操作、真实 TTS 或真实用户素材/任务访问。

## 实际执行的自动检查

所有命令工作目录均为 `src/app`。

| 命令 | 实际结果 | 范围 |
| --- | --- | --- |
| PowerShell：`$stage2TestFiles = @(rg --files tests -g '*.test.cjs')` 后 `& node --test @stage2TestFiles` | **67/67**，0 failed/skipped，35.48 秒 | R6 修复前独立完整重跑；含迁移原字节备份、并发/故障回滚、模板五项/revision/另存、来源预设独立、图/字体引用、BGM 副本、秘密/伪路径拒绝、源/目标 hash、IPC、实际媒体、导出/取消及旧功能 |
| `node tests/ui-templates.cjs` | 退出 **0** | 本角色独立执行真实 UI 完整链路；见下节 |
| `node tests/.cache/stage2/review-probes.cjs` | 退出 **0**，三个 stale 均 false | main epoch 刷新、慢单项预设、相同音色迟到试听，未改探针断言 |
| `node tests/.cache/stage2/independent-ui.cjs` | 最终退出 **0** | 本角色另写边界探针，真实两尺寸、取消/未保存、默认失效、旧单项、历史与真实产物 |
| `node tests/.cache/stage2/independent-minimum.cjs` | 退出 **0** | R6 后当前 main 下追加真实最小外窗四卡集中截图、封面预览及可达性 |
| `node --test tests/music-reselection.test.cjs tests/template-integration.test.cjs tests/app-draft.test.cjs tests/video-selection.test.cjs` | **7/7**，0 failed/skipped，14.88 秒 | R6 后独立增量复验：主动同路径重选、未重选/取消不接受改写、真实模板 IPC/媒体、慢单项/FontFace/迟到试听/刷新及原片取消 |
| `node tests/.cache/stage2/reselect-probe.cjs` | R6 后 stale=false；capturedHash=newHash；到达受控 runner=1 | 本角色原始故障探针复测，见 R6 节 |

以上计数不相加为完整 74 项。R6 后新增 1 个 Node 用例，执行的是受影响 7 项增量，并未冒称重新完整执行新增后的全部 68 项。R6 唯一生产变化是 main 的音乐显式重选摘要分支，无前端或媒体核心变化；保留未受影响的全量与 UI 证据。

独立边界探针开发中修正了上传 fixture 同名、确认框/下拉框关闭动画等待、旧任务 fixture 缺少显示名称三类测试自身问题；这些重试目录保留在忽略 cache，未将其计为产品缺陷，也未修改生产以绕过断言。

## 模板完整链路

标准 UI 本角色运行证据根：

`src/app/tests/.cache/stage2/ui/dbdad3b2-e884-49f2-a1e5-eb555130d968/`

原始数据与步骤保存在 `templates-ui-report.json`，截图在 `screenshots/`。本角色实际查看了模板列表、配音/字幕/BGM/封面/比例五组、已套用创建页截图。

| 验收条件 | 实际操作与结果 | 结果 |
| --- | --- | --- |
| 五项完整保存/编辑/另存 | 真实 UI 保存配音 1.05 倍、黄字、音乐开启、加粗封面、16:9；磁盘记录恰含五项。原模板更新 r2 为 1:1，另存不同 ID/r1 为 4:3，原模板不被另存修改 | 通过 |
| 分别试听和轻预览 | 配音/BGM 各点击试听，audio readyState≥2 且进入播放；BGM volume/playbackRate 与配置相同。字幕、画幅和封面在真实 DOM 显示；无整段视频预览生成 | 通过；系统听感未验证 |
| 默认只用于新空白 | 设置/更换默认后返回创建页，当前 9:16 或已复制的 16:9 草稿不被覆盖；明确新空白才使用默认。模板更新不自动重套已复制 r1。重开使用持久默认 | 通过 |
| 手动套用与真实刷新 | 创建页选择 r2 后比例为 1:1，稿件和原片保留；取消新建保留内容。实际 renderer reload 后仍能默认初始化、手动套用，再次新建成功，无 STALE_DRAFT | 通过 |

## 独立补充边界与真实结果

本角色新探针证据根：

`src/app/tests/.cache/stage2/ui/167ca74c-1d70-48f9-8144-c70af1e903ae/`

完整步骤数据：`independent-ui-report.json`；最小窗补充：`independent-minimum-report.json`。以下为本角色操作与产物校验，不是复述作者自检。

| 验收条件 | 步骤与实测 | 结果 |
| --- | --- | --- |
| 未保存退出 | 修改模板名称，导航离开后选“继续编辑”，值保留；再取消编辑确认“放弃修改”，库中名称/revision不变 | 通过 |
| 删除/取消/默认取消 | 删除取消保留记录；删除默认模板提示同时取消默认，删除后列表无该模板、defaultTemplateId=null；手动取消默认不重套当前草稿 | 通过 |
| 原四类单项可用 | 创建页分别选择配音、字幕、BGM、封面旧单项；随后再套完整模板。稿件、原片、封面文字和三平台选择逐值相等 | 通过 |
| 模板素材引用保护 | 模板独有 logo/background/font 通过真实 IPC 删除，均拒绝并返回引用模板名称 | 通过 |
| 默认资源失效 | 临时移走本隔离模板的受管音乐；新空白整体回 9:16 基础配置、清稿件并明确警告，默认指针保留；列表显示缺失原因，选用被禁用；之后恢复测试文件 | 通过 |
| 旧任务兼容/不改写 | 放入不含 templateRef/assetHashes 的旧 failed task，真实任务列表恢复为 3:4/旧稿件；手动套模板只改当前草稿。旧任务和刚生成任务的整个文件树逐文件 SHA-256 前后相同 | 通过 |
| 真实媒体 | 通过创建页“开始生成视频”，真实生成本地 MP4 和三平台 JPG，结果页显示三封面成功；核对 task.settings、templateRef/r1、五类任务副本 hash，原片 hash 不变 | 通过 |

实际保留任务目录（相对补充证据根）：

`documents/短视频工作台/任务/2026-12-01T07-59-14-161Z-d4bccc38/`

| 产物 | 实际校验 |
| --- | --- |
| `成片/final.mp4` | 310,515 字节；ffprobe 可解析，1920×1080、16:9、1.500000 秒，含视频与音频流 |
| `平台素材/小红书/封面.jpg` | 94,981 字节，Pillow verify 成功，1080×1440 |
| `平台素材/抖音/封面.jpg` | 121,639 字节，Pillow verify 成功，1080×1920 |
| `平台素材/视频号/封面.jpg` | 121,639 字节，Pillow verify 成功，1080×1920 |
| `task.json`/任务副本 | completed；配音1.2倍、黄字幕/图片横带、BGM音量0.25/1.5倍、自定义字体与图、16:9及三平台保存一致；logo/mask/font/music/subtitleMask 五个副本 SHA-256 均等于记录 |

本角色还实际查看结果页及小红书/抖音 JPG：标题、蒙版/IP 与合成 fixture 成功显示。使用合成色条/正弦音，未把该证据当作真实中文配音音质验收。既有 0.25 秒尾差仍按约定留阶段 5，本阶段未扩展处理。

## 两尺寸真实视觉与控件检查

`startElectronUiHarness({width:840,height:650})` 为 **BrowserWindow 外尺寸**，本机实测 viewport **826×613**；截图因显示缩放为1239×920像素。标准脚本的 `ui.resize(840,650)` 调用的是 setContentSize，不能据此声称验证了最小外窗口。本角色已补真正最小外窗口。

| 检查 | 外1300×900 / viewport1286×864 | 外840×650 / viewport826×613 |
| --- | --- | --- |
| 四配置卡高 | 各56.07 CSS px | 各47.51 CSS px |
| 两行净间距 | 14.23 px | 8.64 px |
| 末卡至管理入口间距 | 20.09 px | 11.51 px |
| 卡内控件 | 各子控件在卡内、两行不交叉 | 各子控件在卡内、两行不交叉 |
| 横向溢出 | scrollWidth1271≤innerWidth1286 | scrollWidth811≤innerWidth826 |
| 滚动/主要操作 | 创建页、五组预览文字可读 | 四卡集中、生成按钮、字幕/封面预览、取消/另存/保存均能滚动到达 |

本角色已实际查看（相对补充证据根 `screenshots/`）：`independent-create-normal.png`、`independent-create-minimum.png`、`independent-create-minimum-cards.png`、`independent-editor-minimum-top.png`、`independent-editor-minimum-preview.png`、`independent-editor-minimum-actions.png`、`independent-cover-minimum-preview.png`、`independent-invalid-default.png`、`independent-invalid-list.png` 与 `independent-result.png`。R4 深底浅字可读；R5 四卡及管理入口未重叠。页面采用纵向滚动；未将截图视口未同时包含全部编辑内容当作裁切。

## R6 独立确认与修复复验

主控提供静态疑点后，本角色另写 `tests/.cache/stage2/reselect-probe.cjs`，真实 main IPC捕获请求，再交真实 TaskService：普通外部音乐首次选入→改写文件→选择器再次选择同一路径，原版本仍携旧摘要；TaskService 在 runner=0 拒绝“素材 hash 不一致”。缺陷证据 `tests/.cache/stage2/reselect-S1nQOZ/report.json`。

主控只修成功音乐显式选择的摘要分支，审查者 R6 已关闭。当前版本本角色原探针复测：`tests/.cache/stage2/reselect-EcTqGq/report.json`，stale=false，capturedHash等于新字节hash，受控 runner=1。探针主动抛出的 `unexpected media runner` 用于停止实际媒体，表示已通过 hash 校验到达 runner，不是新产品故障。新增 Node 回归同时确认未重选、取消选择仍拒绝源改写；不是放宽模板原有冻结校验。

字体选择会复制到新的 UUID 受管路径；本角色没有把音乐的同路径缺陷泛化为已证实的字体缺陷。

## 隔离、清理与未执行项

- 标准 UI 两进程、自编正常/最小两进程、最小补充进程均退出0；audit记录 `visible=false`、`audioMuted=true`、`outsideWrites=[]`、`errors=[]`。未控制或关闭用户现有窗口。外网无实际请求，voice/media使用离线fixture。
- 测试证据/合成媒体保留于 Git 忽略的 `tests/.cache/stage2/`，供复核；仅新增本报告与该目录独立探针/证据。未写真实素材库/历史任务，未安装依赖、改ACL或提交。
- 未执行：真实在线 Edge/第三方TTS、系统可听音质/节奏、冻结安装包与另一台机器、真实用户数据切换/迁移、人工验收/发布/部署。这些不冒称通过。
- 用户已授权阶段2验证汇报后继续阶段3；由主控承接。阶段4/5、真实第三方接通与推送均未提前实施。
