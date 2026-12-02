# 阶段5蒙版与任务打开：独立隐藏界面补测

日期：2026-12-02。分支：`feat/ui-stage5-production`。只新增测试及本报告，未改业务代码，未提交、合并、推送或安装依赖。

## 方法与隔离

- 使用 `src/app/tests/helpers/electron-ui-harness.cjs` 启动真实生产 Electron；窗口一直隐藏、静音，不附着任何现有窗口，不使用桌面鼠标键盘或系统剪贴板。
- 独立数据目录：`src/app/tests/.cache/stage2/ui/c5c4ebef-e31c-46ca-8c25-f70f18372a32/`。旧任务黄金样本仅读取并复制到该目录，原片、图片和任务均为本地夹具。
- 封面预览执行生产 `platform` 后端及真实 FFmpeg；配音列表由 harness 的离线语音夹具提供，没有验证在线 Edge TTS。
- 所有菜单先 `capturePage` 刷新隐藏 Chromium 的动画布局，再读取矩形并通过 `elementsFromPoint` 检查可见选项的顶部命中，避免把进入动画的零高矩形误判为穿透。
- 原用户 profile、真实任务、素材库和设置未读写；未重建用户已删除的两条 manualstage5 样例。

## 最终构建实际通过

最终页面使用 `index-CznBgV5L.js`、`index-BbylA2y-.css`。`dist/index.html` SHA-256：`e5bae2dc019e65f5ff24240bc27d4dc38be959a22720ab27c22438882048cce9`。

| 检查 | 实际结果 |
| --- | --- |
| 首页眼睛查看 | 只调用 `inspect-task`，未附带二进制或 data URL；该动作没有新增 backend/tool 调用，任务主记录散列不变 |
| 显式继续编辑 | 恢复可编辑成品页，实际调用 `load-task` 与 `load-platforms` |
| 显式编辑封面 | 首页 → 眼睛 → 编辑封面进入 live 预览，恢复素材成功 |
| 恢复后的未保存状态 | 继续编辑 → 首页 → 眼睛 → 编辑封面 → 取消，全程没有实际改动；明确断言没有阶段或封面的放弃编辑提示，两个假 dirty 修复通过 |
| 纯色蒙版 | 从真实色板输入 `#336699`，设不透明度 64%；生成真实 1080×1440 预览；UI 保存配置后重开，模式、颜色及不透明度一致 |
| 图片蒙版 | 通过文件选择夹具上传背景图，64% 不透明度；生成真实 1080×1440 预览；保存重开后图片引用、模式及不透明度一致 |
| 下拉层级 | 纯色和图片模式菜单均位于 body 浮层；可见选项中心点命中选项自身，没有被不透明度滑块遮挡 |
| 菜单与图标 | `Menu.getApplicationMenu() === null`；测试窗口菜单不可见；生产窗口创建参数指向 `video-studio.ico` |
| 隔离和退出 | `outsideWrites=0`，renderer errors=0，所有窗口隐藏静音；本次隐藏 PID 9400 正常退出，code 0，无强制关闭 |

机器结果：`src/app/tests/.cache/stage2/ui/c5c4ebef-e31c-46ca-8c25-f70f18372a32/ui-mask-open-independent-report.json`。

最终构建截图位于同目录 `screenshots/`：`independent-fast-inspect.png`、`independent-explicit-continue.png`、`independent-explicit-cover.png`、`independent-mask-menu-color.png`、`independent-preview-color.png`、`independent-mask-menu-image.png`、`independent-preview-image.png`。已实际打开纯色和图片预览截图进行目视检查。

图片夹具复制自旧测试封面，本身带文字；图片模式截图中的背景文字是夹具内容，不是重复生成标题。

## 较早构建已通过的三种模式

同一隔离目录较早的 `index-g_it9czq.js` / `index-D_j7fXvx.css` 实例已完成无蒙版、底部渐变、四周暗角的真实 FFmpeg 预览、UI 保存及重开断言，控制台逐项输出 PASS。截图保留为 `independent-mask-menu-none.png` / `independent-preview-none.png`、`independent-mask-menu-bottom-gradient.png` / `independent-preview-bottom-gradient.png`、`independent-mask-menu-vignette.png` / `independent-preview-vignette.png`。

该早期会话在后续色板步骤失去 PTY，会话没有最终退出报告；不将它计为完整通过或产品故障。最终构建补测使用原隔离目录的新隐藏实例，直接续测剩余纯色/图片及两个假 dirty 修复，正常退出。五类模式的保存重开已全部实际覆盖，但前述三类没有在最终 bundle 再重复长测。

## 范围与未覆盖

- 本报告补实际界面证据，不代替独立代码审查和字幕/ASS 媒体验证；字幕前后端逐帧一致性由主任务的专门媒体测试记录承接。
- 本独立补测没有完成素材库配音音色/语速以及阶段编辑全部弹出菜单的新增检查；这些项目不计入本报告通过项。按主任务安排，沿用既有全站检查结果，没有在收尾阶段重复长测。
- 色板初次尝试的脚本选择器点到了外层容器，未展开面板，属于测试驱动问题；已按当前 Element Plus 的内层触发器修正后通过，没有改业务代码。

测试入口：`src/app/tests/ui-mask-open-independent.cjs`。默认完整独立流程；`--resume <该测试自有root>` 为本次中断续测入口。退出前通过 harness 正常关闭该测试实例；未触碰主任务为用户保留的可见隔离桌面。
