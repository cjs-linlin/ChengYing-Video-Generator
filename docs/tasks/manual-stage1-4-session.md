# 阶段1–4正式应用隔离人工验收会话

## 最新：阶段1–5隔离验收（2026-12-02）

沿用本记录的a70c测试根，保留原9份任务和用户已保存设置，新增2份真实Edge三阶段样例，总计11。最终窗口PID26724、标题“短视频工作台｜隔离验收 · 阶段1–5”，正式入口/真实后端，无mock，终端会话36958保持运行。当前默认导出目录为空，按用户实测后的配置保留。详见ui-stage5-delivery.md及evidence/ui-stage5-production/visible-desktop.json，以下是早期启动沿革，不用于断言最终构建。

2026-12-02。用户要求暂停阶段5正式业务实施，先亲自检查阶段1–4及阶段5预览，再统一反馈。当前继续保留 feat/ui-stage5-multistage 的设计修改，不提交、不合并、不进入业务开发。

## 已打开的应用

- 当前阶段1–4正式代码构建成功，直接加载 desktop/main.cjs 与 dist/index.html；不是design预览页，也不是隐藏测试壳。没有替换Provider、Python/FFmpeg后端、IPC、文件对话框或窗口类。
- 窗口标题：短视频工作台｜隔离验收 · 阶段1–4。PID11172，终端会话20333保持运行；主机只读Get-Process复查窗口句柄201136有效。用户自行点击，Agent未接管鼠标键盘、未切换原有窗口。
- 启动读取结果：主页存在，首屏8张卡片，共9条任务；stage5Preview=false。ready.json记录实际Electron路径及入口URL，所有用户数据路径都位于本次专属根目录。
- 未修改src/app内的正式源码；git diff --name-only HEAD -- src/app为空。构建第一次遇到系统Temp下esbuild清理权限问题，改用项目内tests/.cache/manual-build-temp后成功；未改全局环境或权限。

## 隔离数据

根目录：D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/manual-stage1-4/a70c744f-d096-43bc-98dc-1ba93c26ba96

| 内容 | 根目录下的位置 |
| --- | --- |
| 应用配置与素材库 | app-data/short-video-desktop |
| Chromium会话、临时文件、日志 | session、temp、logs |
| 默认任务归档 | documents/短视频工作台/任务 |
| 默认成品导出 | exports |
| 可选的新归档测试目录 | archives-next |
| 三份示例原片及自定义封面图 | fixtures |
| 启动与样例记录 | profile.json、launch.json、ready.json、使用说明.txt |

没有复制、迁移或连接本机真实任务/素材库/导出设置。样例原片来自项目已有设计参考图，生成静默演示视频；成片是可播放的静默合成夹具，三平台封面由正式Pillow后台生成，不表示真实Edge TTS验收产物。

9条样例任务包括7条可查看成片、1条当前版本失败任务、1条旧版失败任务，便于检查分页、查看、恢复和删除。每条任务都归档自己的原片副本、稿件、配置，已完成任务另有成片及三平台封面。失败/旧版状态均是主动准备的样例。

素材库初始化16项内置配置，另有2套样例模板（竖屏口播为默认）与1份样例背景图片。用户新建、试听、重新制作、编辑封面和导出均调用真实功能，Edge TTS仍取决于实际网络连接。

关闭后若需要继续本次数据，可从src/app运行 node tests/.cache/open-manual-stage1-4.cjs，启动器复用manual-stage1-4-latest.json指向的同一独立目录；不要再次运行prepare脚本覆盖接续指向。测试资料保留，不自动删除。

启动截图startup.png可能记录首帧加载过渡，只是启动过程记录，不作为人工验收结论。用户完成检查前不自动操作或刷新该窗口。

## 本轮三项UI修复后刷新

用户完成前四阶段实测后，明确要求三项UI修复并截图/刷新。修复与证据见 [ui-stage1-4-polish.md](ui-stage1-4-polish.md)。已正常关闭旧隔离实例11172并使用相同测试目录重新打开，当前PID1100、终端会话38330，保留测试资料，阶段5业务继续等待确认。此为用户新授权的刷新，不改变先前手动验收期间的操作边界。
