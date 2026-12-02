# 桌面阶段 4 纯展示组件交接

日期为 2026-12-02。分支为 `feat/ui-stage4-archive-settings`，基准 `main` 为 `77ca717`。组件实现已完成，应用接线和隔离 Electron 实测由主控汇总。对照已确认的[设置稿](../../design/stage4-design-draft1.md)、[交互原型](../../design/ui-stage4-preview.html)、[Pencil 导出](evidence/ui-stage4-design/RMnlX.png)和[独立裁决](ui-stage4-decision.md)实施。

## 改动

- [设置页](../../src/app/src/settings/StorageSettings.vue)接收父级草稿、已登记的位置及字段错误。工具栏承载返回、取消、保存。两个目录行等宽，帮助收进问号。归档示例吸收余高，历史目录折叠，离线历史位置在展开后说明。按图维持单工作区，小窗仅滚动卡片正文。
- [归档反馈](../../src/app/src/settings/ArchiveProgress.vue)随父级作业状态展示真实字节、阶段和取消入口。取得总字节后才展示百分比。提交阶段隐藏取消，清理完成和忙碌解除由父级决定。结束、失败、取消和清理重试使用临时提示。
- [任务查看](../../src/app/src/settings/TaskReadOnlyView.vue)使用既有 `MediaPreview`、成品双栏、平台标签、居中封面和导出按钮。页面按查看任务的 ID 发起操作。只有具备编辑能力且作业空闲时才能激活编辑。未来版本标明只读，无成片仍可按能力查看或导出已存封面。
- [任务首页](../../src/app/src/home/TaskHome.vue)在标题下接受非模态提示，卡片新增打开归档的紧凑图标。作业期间允许查看具备能力的其他任务，暂缓新建和删除。侧栏保留首页和设置，处理期间暂停素材库入口。
- [列表读取](../../src/app/src/home/useTaskList.mjs)识别旧数组和 `{items,warnings}`，可保留正常列表及单独的根目录警告，显示真实读取错误。状态展示识别较新版本、记录损坏和任务冲突。

## 接线契约

| 组件或逻辑 | 父级接口 |
| --- | --- |
| `StorageSettings` | `archiveRoot`、`exportDirectory`、`knownArchiveRoots`、`rootStates`、`busy`、`error`、`fieldErrors`、`readOnly`、`notice`。`choose(field)` 的 `field` 为 `archiveRoot` 或 `exportDirectory`。`back`、`cancel`、`save`、`clear-export` 无参数。支持 `feedback` 插槽。历史根状态接受 `message` 或 `error`。 |
| `ArchiveProgress` | `progress`、`busy`、`cancelling`、`error`、`cleanupPending`。发出 `cancel`、`retry-cleanup`、`dismiss`。`completed` 和 `cancelled` 在 `busy` 清除后展示父级消息。 |
| `TaskReadOnlyView` | `task`、`busy`、`error`、`exporting`。平台描述为 `task.platforms.data[platform]`，可用封面为 `coverUrl`，成片使用已授权的 `task.result.video`。发出 `back`、`open-folder(id)`、`activate(id)`、`export({taskId,kind,platform?})`。支持 `feedback` 插槽。 |
| `TaskHome` / `StudioSidebar` | 首页新增 `processing`、`activeTaskId`、`warning`，发出 `open-folder(id)`。侧栏新增 `processing`。列表逻辑额外返回 `listWarning`。 |

设置与任务查看的外壳复用 `stage3-mode`、`stage3-main` 和 `stage3-content`。设置组件在统一外壳留白之上补足顶部间距。导出目录选择、放弃设置确认、复制启动、清理、任务激活与回收确认均由父级接线。

## 本角色的验证

- 在 `src/app` 运行 `node --test tests/home-task-list.test.mjs`，已有 8 项通过。
- 用 Vue 工作区已有的 `vue/compiler-sfc` 对 5 个受影响 SFC 分别解析、编译 script、template 与 scoped style，无编译错误。静态确认设置目录行 44px、等宽约束、单卡片内部滚动、预览区伸展与历史目录折叠。
- 通过单次 Node + Vue effect scope 探针核对新列表结构、离线根警告和正常任务同时保留、读取错误不清空原列表、恢复读取旧数组、不请求无查看能力的缩略图、三种异常状态。全部通过。
- 对分工中的已跟踪文件运行 `git diff --check -- src/home src/settings`，无空白问题。回退基准为 `77ca717`，组件不写数据，可独立撤回本角色的七个源文件修改和本记录。

## 桌面自检

- [ ] 窗口按钮与业务操作分层。组件顶距已按外壳静态核对，待实际 Electron 验证。
- [ ] 底部无大片留白。设置的示例区按剩余高度伸展，待实际窗口测量。
- [ ] 卡片与分栏顶底对齐。复用既有成品工作区和任务网格，待截图确认。
- [x] 表单为单列，两个目录控件同为 44px 且共用第一列宽度与右边缘，已静态核对。
- [x] 设置解释收进问号。保留目录错误、文件归档约定和必要状态。
- [x] 列表沿用既有分页和图标按钮组件，新增归档按钮收在卡片动作区。

真实业务数据、标准与最小窗、125% 与 150% 缩放及按钮操作待主控集成后实测。本记录的静态检查仅覆盖所列组件。
