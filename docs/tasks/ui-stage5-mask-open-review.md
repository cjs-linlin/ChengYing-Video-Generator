# 阶段5字幕蒙版、封面与任务打开独立审查

- 分支：`feat/ui-stage5-production`；审查日期：2026-12-02。
- 审查角色未实现业务代码；本角色只新增本报告及 `src/app/tests/task-inspect-fast.test.cjs`。已有大量未提交阶段5变更为本任务基线，不作为本次新增修改。
- 范围：已完成四项最终源审查：首页查看快路径、旧任务、导出/编辑入口、窗口菜单及图标、字幕底框与 ASS、五模式封面及前后端接线。
- 数据边界：全部测试使用临时合成任务，不读取或更改真实 profile；未接管桌面，未提交、推送或合并。

## 已发现并复审的问题

1. **P2：打包 EXE 图标会被配置阻止写入（已修复）**
   - 首次审查时 `src/app/electron-builder.yml` 为 `signAndEditExecutable: false`。已安装 `app-builder-lib/out/winPackager.js` 的 `signApp` 遇此配置直接退出，故新增 `win.icon` 仍不会执行 `signAndEditResources` 中的 `--set-icon`。
   - 主控已将配置改为 `true`，复核可进入图标资源编辑路径。ICO 二进制目录为标准 7 图，包含 16、24、32、48、64、128、256 像素。
   - 尚未在本角色执行完整生产打包或检查成品 EXE 资源；该项不等同于已发布或已验收安装包。

2. **P3：查看页未生成封面时编辑按钮灰掉（已修复）**
   - 首轮新增查看页将编辑入口与 `coverUrl` 绑定，导致平台封面生成失败后需要绕道继续编辑才能修复。
   - 主控已移除编辑按钮的 `!coverUrl` 禁用项；导出按钮仍要求已有文件。已复核最终模板与 `activateViewedCover` 的 taskId/platform 校验。

3. **P2：完整恢复任务产生假的未保存提示（独立测试发现，已复审修复）**
   - 平台样式异步恢复晚于原阶段 clean 基线；旧平台记录又缺少本轮新增的 `mask_color`，两处均可能令未编辑任务被视为有改动。
   - 主控在全部异步恢复及 revision 校验后建立最终配置 clean 基线，并在封面快照比较时把缺省颜色按 `#000000` 解释。恢复过程仍由 `taskLoading` 锁住交互，不会吞掉用户实际修改；快照比较不修改旧记录对象或磁盘数据。
   - 本角色独立重跑 App 15/15 通过，包含这两项新回归。

## 首轮已验证的行为

- `App.vue/openTask` 先用列表元数据切到 `task-view`，只发 `inspectTask`。`viewRevision` 可废弃后打开任务或返回后的迟到响应。现有 13 个 App 状态测试全部通过，含该两项异步竞态。
- 主进程 `inspectTask` 只读取任务文本与已保存平台数据、注册已有成片/封面路径；`readPlatforms(..., true)` 跳过上传封面底图恢复。视频协议按 Range 流式返回，`MediaPreview` 使用 `preload="metadata"`。
- 新增 4 个回归通过真实临时任务仓库执行生产查看函数：current/legacy/future 三类；原片/上传底图缺失；旧记录未选择但已有平台封面；平台 JSON 损坏仍可查看已有封面。对媒体、字体、图片的 `readFile` 以及底图恢复调用均设置失败门禁。
- 新旧可编辑任务继续开放编辑能力，future 只读；显式编辑才进入 `loadTask`。查看导出明确带 `taskId`，不依赖当前后台编辑任务的 `lastFolder`。
- `Menu.setApplicationMenu(null)`、窗口 `removeMenu()` 与 `setMenuBarVisibility(false)` 均已接入；未改变原生窗口控制按钮配置。

## 已执行检查

- `node --test tests/task-inspect-fast.test.cjs`：4/4 通过。
- `node --test tests/app-draft.test.cjs`：13/13 通过。
- ICO 目录解析：7 个标准尺寸齐全。
- 封面增量独立复跑 `node --test tests/cover-mask-modes.test.cjs tests/task-inspect-fast.test.cjs`：10/10 通过；`python -B -m unittest discover -s tests -p test_cover_mask_modes.py`：4/4 通过，含真实后台 CLI 生成 JPG 与像素检查。五模式、颜色与透明度、旧 white/custom 别名、旧模板缺少新颜色字段的只读兼容均通过。
- 最终独立复跑 `node --test tests/subtitle-mask.test.mjs tests/task-inspect-fast.test.cjs`：6/6 通过；`node --test tests/app-draft.test.cjs`：15/15 通过。
- 最终独立执行 `python -B -m unittest discover -s tests -p test_stage5_mask.py`：3/3 通过（8.073 秒），真实 ASS 字形与圆角底框、透明图片合成、暂停期间不残留底框、最终音频样本与视频帧数均检查。证据为 `src/app/tests/.cache/stage5-mask/fb0eac87-143b-4fe4-8013-95bf4700d4e3/`。
- 上述媒体测试初次在沙箱内卡在 Windows asyncio 初始化，已正常终止自有会话；改用 `require_escalated` 后离线夹具测试完整通过。未访问真实 TTS、付费服务或用户 profile。

## 最终字幕及封面复审

- 字幕统一使用 384 高设计坐标及文字自适应容器，四处预览均把蒙版嵌入文字 wrapper，背景透明度不改变字形透明度；画布具有 size 容器，图片 URL 已传入阶段编辑器。
- 后端使用相同 padding、半径与行高，ASS 字号通过现有 TTF/TTC 的 hhea ascent/descent 与 em 比例换算，避开 linegap；预审提出的反斜杠疑点已由实现方改为独立字面符号事件。已亲自查看 `C:\temp\N {文字}` 的真实 ASS 抽帧，字面符号保留完整。
- 蒙版 concat 的边界与 ASS 同为 10ms；暂停和末尾使用透明帧。叠加未改变原配音 PCM 拼接或 `plan.totalFrames` 约束。独立真实媒体回归确认样本、帧数与尾差约束通过。
- 封面五模式、颜色、透明度和旧 white/custom 别名在库、模板、任务、Python及预览贯通；只有图片模式激活图片素材。未发现仍未接通的业务字段或尚未修复的审查问题。

## 采信的其他运行证据（非本角色执行）

- 已读取主控最初隐藏 Electron 报告 `src/app/tests/.cache/stage2/ui/c12e5db9-f5a3-4e26-a92b-e25f9b85f633/ui-mask-open-report.json`：5/5，通过 3 个任务的 inspect 单调用/约2KB/无二进制、菜单与窗口图标配置、5 项蒙版菜单 hit-test 与 z-index 5000。
- 字幕实现方提供并已读取隐藏 Electron/Python 几何 8 组证据 `src/app/tests/.cache/subtitle-tight-ui/f6016535-42c8-497d-bbe1-afcaea9f9bcd/verification.json`。本角色未执行该隐藏窗口测试；独立执行了对应真实 ASS 与媒体测试。
- 主控报告最终构建 `CznBgV5L/BbylA2y-` 对应隐藏测试 `b9b9e656-c6ca-439e-aa7f-37447437dde5` 5/5、保留 profile 9 项记录字节一致、原生菜单句柄为 0、实际 HICON 16/32 均存在。该项由主控负责，未冒充本角色独立运行。

## 最终源版本标识

下表是最终复审时 SHA-256 前16位（工程路径相对 `src/app/`）；版本后续若再变化，应按影响补复审。

| 文件 | SHA-256 前16位 |
| --- | --- |
| desktop/main.cjs | 7191251541C5C66F |
| electron-builder.yml | 23B1E4B009FBAEF7 |
| src/App.vue | A436A314E9D8DB5C |
| src/settings/TaskReadOnlyView.vue | E309C06E7DB54258 |
| src/subtitle-mask.mjs | 7454B71F550709A6 |
| media_prototype.py | 9F767C350300E49D |
| multistage_media.py | 038C799AAFFDA681 |
| platform_assets.py | D1A05D0885826121 |
| src/cover-mask.mjs | 532799BBDE221AB1 |
| desktop/assets/icons/video-studio.ico | E6CA02C4B910CA45 |

## 主控运行验证建议

- 对已有隔离 profile 记录查看前后任务 JSON、素材库与设置散列；眼睛操作后检查仍一致。
- 拦截/计数 `inspect-task`、`load-task`、`load-platforms` 与 backend 调用；首页眼睛只触发 inspect，已有视频应以本地协议和 metadata 预载出现。不要把首页缩略图的独立后台队列计入眼睛快路径。
- 分别从查看页执行视频/单封面导出、继续编辑、另一个平台的编辑封面；确认 taskId/platform 仍指向所选任务。覆盖底图丢失但成片存在、未生成平台及 future 只读任务。
- 隐藏隔离窗口检查应用菜单为空、菜单栏不可见以及 nativeImage 加载 ICO 非空；Alt 后不出现菜单。生产 EXE 图标应在后续正常打包验证资源，不覆盖正式包。

最终结论：四项增量修复独立源审查通过，未发现尚未修复的阻断问题。本角色独立执行的 Node 聚焦测试共27个不同用例、Python真实封面/字幕媒体测试7个用例全部通过。生产打包 EXE 的最终资源检查及人工产品验收仍属于后续正常验收，不以本报告替代。
