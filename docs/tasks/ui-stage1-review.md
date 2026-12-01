# 桌面阶段1独立审查

- 日期：2026-12-02。
- 任务：`ui-stage1-home`，软件开发 L2 独立审查。
- 角色：`ui_stage1_review`，未参与实现；只读源码、执行内存探针和相关单元测试，仅写本报告。未启动界面、未控制用户桌面、未操作真实数据。
- 分支：`feat/ui-stage1-home`，参考 HEAD `56806aebf14b44f459c28b5f66f10431b6fbb37a`。
- 实际基线：项目根 `tests/.cache/ui-stage1/before/hashes.json` 的81文件，以及同目录 App/Icon/main 等修改前副本。HEAD 中未包含此前阶段2/3工作，因此没有把其未提交修改归入本轮。
- 最终结论：通过阶段1范围内的独立审查。本轮已证实的2项 P2 和1项 P3 均已修复并复审；未发现剩余阶段1阻断项。首页专项及制作页、模板、配音界面相关回归均通过，可提交用户验收。

## 范围守卫检查

独立重算81文件哈希：73文件一致，8文件变化：`src/App.vue`、`src/StudioIcon.vue`、`desktop/main.cjs`、`vite.config.js`、`tests/app-draft.test.cjs`、`tests/helpers/electron-ui-harness.cjs`、`tests/ui-smoke.cjs`、`tests/ui-templates.cjs`。新增为首页组件/组合函数/展示辅助、隔离首页样式、首页专项测试。

- 对比修改前 App 副本：变化集中于默认首页、组件接线、分页/错误/删除处理、既有新增/载入入口以及继续草稿门禁。制作、素材库、成品和封面编辑的主体模板与业务函数保留。
- `desktop/main.cjs` 对比修改前副本仅窗口背景 `#f6f2eb` → `#FCFBFC`；IPC、任务读取、删除及归档逻辑无本轮改动。
- `creation-page.css`、`result-page.css`、`studio-theme.css`、`MaterialLibrary.vue`、`LibraryConfigFields.vue`、`TtsConnectionsDialog.vue`，Python/媒体核心、Preload、TaskService、Provider、锁文件及包配置均与本轮基线一致。
- V12 JSON 转换只生成 `--v12-*` 变量；首页样式使用独立类及组件作用域，未替换后续页面的旧主题变量。
- 三项侧栏为首页、素材库、未开放的设置；未增加设置页或窗口控制副本。
- 主控将相同范围结论永久保存至 `docs/tasks/evidence/ui-stage1/scope-check.json`；审查者已读回核对，其8项变化与上述独立哈希结果一致，最终源码指纹未再改变。

## 首页关键交互检查

- `App.vue` 启动调用列表读取和 `getDraftState`，不调用 `newDraft`，不自动套默认模板；首页新增仍进入既有 `newBlankTask` 路径。
- `useTaskList.mjs` 每页8项；页数变化同步夹紧当前页，末页删除后回退；列表代次防止旧刷新覆盖新结果，缩略图按可见页顺序请求并跳过运行中任务。离开首页停止启动后续缩略图请求；同一列表的在途结果允许填充其原始行，不写入新列表。
- `loadTask`/`removeTask` 保留既有真实 Preload IPC。运行中任务按钮禁用；删除确认说明回收站范围，失败保留列表，成功才移除本地行。当前任务删除时清除相关结果引用。
- 从首页返回已有制作会话时，新增确认提供“继续编辑”；关闭弹窗保留首页，显式继续才返回原制作/成品。素材库直接套用完整模板或单项配置也登记会话，避免只改配置而尚无稿件时丢失入口。
- 图标按钮有可访问名称和悬停标题；分页使用 `nav`、页码名称及 `aria-current`；原生按钮支持键盘激活和可见焦点；错误为 `role=alert`，列表有加载状态。静态代码未发现阻碍本轮操作的无障碍问题；未执行屏幕阅读器专项测试。

## 独立执行的检查

1. `node --test tests/home-task-list.test.mjs tests/app-draft.test.cjs`：最终15/15通过。覆盖分页、删除后页码收敛、列表刷新竞争、翻页缩略图竞争、离页暂停、列表失败重试、卸载丢弃迟到结果、日期状态、失败刷新缩略图恢复；同时覆盖旧模板/试听/字体异步门禁、首页不改变草稿代次、直接套预设后继续草稿及关闭确认行为。
2. 使用实际 `App.vue` setup 与实际 `useTaskList` 执行只读 VM 故障探针：旧任务打开、删除、新增分别模拟 IPC `{error}` 与 Promise 拒绝，共6种。均留在首页、保留列表、显示对应错误并释放操作门禁。
3. 修复前独立复现：素材库直接套模板/字幕配置后回首页，新增无需确认即调用 `newDraft`，将 rate1.5/字幕32重置为1/14；修复后对应新增测试通过。
4. 修复前独立复现：缩略图等待中刷新失败，保留列表的首行永久 loading，后续行停在 idle；修复后重排保留行并有专门竞争测试，旧结果不会覆盖新缩略图。
5. 对照 App/Icon/main 修改前副本及真实调用方，复核样式隔离、Preload 契约、读取/回收站处理和既有页面接线。

## 开发者运行证据复核

以下运行由主控完成，审查者读取报告/源码并独立查看截图；不记作审查者自行执行UI操作。

- 首页报告：`src/app/tests/.cache/stage2/ui/07dc12c1-a5c2-4bf0-8465-e185eea2978f/home-report.json`。5组检查全部完成、7张截图；正常退出 code0、无强制终止。窗口审计 `visible:false`、`audioMuted:true`，隔离错误和网络请求均为空。
- 覆盖0/1/8/9/17项边界、三项侧栏、显式新增、继续草稿、重载首页不新建、每页8项、末页、取消删除、末页删除自动回退、真实完成任务进入旧成品页、失败任务恢复进入旧制作、缺图/运行中任务、删除到空态、素材库入口和测试源视频字节不变。
- 已查看列表首屏、空态、最小窗口和实际150%页面缩放截图：未发现明显遮挡、水平溢出或分页跑位。1536×900下网格高716、分页底距24；最小内容视口实测824×611，分页底部595，内容网格内部滚动。125%/150%为 Electron 页面实际缩放，未声称切换系统DPI。
- 主控报告 build 通过（产物 `index-CbJjfKOS.js` / `index-CSlA-pdV.css`，已有大包警告保留）；task-service 7/7；task-safety 3/3。后者默认沙箱 junction 权限 EPERM 后，由主控用授权方式运行原测试通过，未改变安全逻辑。
- `ui-smoke`、`ui-templates`、`ui-tts` 均通过。审查者读回项目根 `tests/.cache/ui-stage1/regression.log`，确认三组 RUN/PASS 及正常退出结果；另查看 `5e4bbba7-cf99-4bd9-bc20-f195d9162f6a/screenshots/template-applied-create.png` 与 `f142fe6c-208e-4f2e-9a1f-db165b35ca58/screenshots/tts-connection-minimum.png`（均在上述隔离UI缓存根），未发现共享侧栏接入导致的明显页面遮挡或横向溢出。前者保留原制作布局和业务控制，后者保留原配音连接对话框及纵向滚动。

## 问题与复审状态

| 问题或建议 | 影响和优先级 | 文件／复现证据 | 复审条件 | 当前状态 |
| --- | --- | --- | --- | --- |
| 已有 App VM 测试剥离 import 后未注入新 composable，启动断言仍假定自动新建 | P2，5项相关回归全失败，无法验证既有制作门禁 | `tests/app-draft.test.cjs`；首次独立运行5项 `useTaskList is not defined` | 注入真实依赖，改为首页不变代次、显式新增才变化并重跑 | 已修复，最终7项 App 用例通过 |
| 素材库直接套模板或单项预设后未标记制作会话 | P2，尚无稿件/原片时首页无法继续，新增直接清掉配置 | `src/App.vue:217`、`:270`；实际setup探针确认确认0次、新建1次、参数被重置 | 所有成功的既有制作入口登记会话；完整模板/单项配置继续路径各验证 | 已修复，新增回归通过 |
| 刷新失败后在途缩略图永久 loading | P3，旧列表仍可操作，但预览会一直等待直到成功重试 | `src/home/useTaskList.mjs:40`；实际composable探针 a:loading/b:idle | 保留列表重排请求，并验证迟到旧结果不覆盖新结果 | 已修复，专项竞争测试通过 |

## 已知限制与本轮停止点

- 原 `list-tasks` IPC 在部分底层存储异常时返回空数组，是修改前既有契约；新首页可区分 IPC 拒绝/无效返回与空数组，不能据此声称已识别所有底层存储异常。本轮限制 main 仅改背景，因此未扩展此契约。
- 待后续阶段2/5核对的边界：renderer reload 后，前端草稿恢复为初始化值，`getDraftState` 只返回代次，后端可能仍持有旧 logo/font 等素材；此时从素材库仅套单项预设进入制作，未涉及的后端素材可能与前端显示不同。依据真实调用方识别，尚未复现实际错误成片，不列为已证实缺陷。普通显式新增、完整模板及历史任务路径已有同步和实测；本轮不扩展 IPC 或草稿恢复能力，后续恢复机制设计与验收应覆盖这一组合。
- 设置仍未开放；制作、素材库、成品及封面编辑仍为现有布局和样式；系统DPI切换、屏幕阅读器及真实用户数据未测试。
- 隔离删除用测试根内移动模拟回收站，未调用用户系统回收站或删除真实素材。既有安全测试另行验证受控目录边界。
- 交付仅用于阶段1用户验收，不代表已验收、发布、合并或进入阶段2。

## 审查版本指纹

以下为完成源码复审时的 SHA-256；最终文档/测试补录若改变源码，应重审受影响差异。

| 文件 | SHA-256 |
| --- | --- |
| `src/app/src/App.vue` | `7fda648afb176f96bc207203d51a10e93fb0ea63e15c7b00d218b792edadd997` |
| `src/app/src/home/useTaskList.mjs` | `af8a48f561fb545f32220ba2c25e94b0c1a98ab70f91b562fdc0f21c55381a76` |
| `src/app/src/home/TaskHome.vue` | `4be7749127a2085c479df54ed29551aa70f88ac4ba97f4e9b29a84a87a092bb0` |
| `src/app/tests/app-draft.test.cjs` | `0c197b3ddc6c2ca82544a478ab749eb47857ac33a2d898a51c21650141b72eba` |
| `src/app/tests/home-task-list.test.mjs` | `365f393da152d06331f0173d41c4e0be3929617d40831197962276c095e2c65b` |
| `src/app/tests/ui-home.cjs` | `686784b8e1b5eb79f05c3b29fff230beaf6b31782bc368c941f687f30011c51a` |
