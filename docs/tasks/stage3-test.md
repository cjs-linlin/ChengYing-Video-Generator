# 阶段 3 独立操作测试

2026-12-01。测试者为全新 `stage3_test` Agent，未参与阶段 3 实现或代码审查。依据 `stage3-brief.md`、修复版 `stage3-review.md`、`stage3-delivery.md`、`design/stage3-ui.md` 及软件开发 Skill 的 tester/testing-rules 实际执行。本报告只覆盖阶段 3 和必要的阶段 2 回归。

## 结论

**当前冻结版本独立操作测试通过，未发现未解决的阻断问题。** 本测试者本次独立执行 Node **86/86**、Python **38/38**，均为 0 失败、0 跳过；两套原始隐藏 Electron UI 流程及补充边界探针通过。代码审查首轮两项 P2 的大小写 UUID、两个真实 Node 进程保存/删除互斥回归已包含在本次完整 86 项内。

通过不代表第三方供应商已接通，也不代替真实 Edge 网络与听感、冻结包验证或用户人工验收。阶段 4/5 未实施。

## 版本、环境与隔离

- 工程目录：`D:\AI-Workspace\Projects\短视频工具\src\app`；分支 `feat/template-bundles`。已有未提交修改保持原状，没有提交、合并、推送或修改生产代码、现有测试源文件。
- 起始及结束重新计算阶段 3 冻结生产文件 SHA-256，**15/15** 与 `tests/.cache/stage3/review-version-2.json` 相符；阶段 2 基线快照 **61/61** 与 `tests/.cache/stage3/baseline/manifest.json` 相符。没有把 HEAD `56806ae` 至当前的全部差异当作阶段 3。证据：`test-version-start.json`、`test-version-end.json`。
- Node `v24.19.0`，Python `3.12.10`，FFmpeg `9.0.2`，Electron 使用 `runtime.local.json` 指定的 `electron-41.10.7`。Python 由实际 `RuntimeLocator.backend('media')` 取得正常权限 Python、原 `.venv/Lib/site-packages` 及 FFmpeg/FFprobe 环境，无依赖或权限变更。
- Node 全量的 TEMP/TMP/TMPDIR 指向本测试者 `tests/.cache/stage3/test-unit-temp`。原始 Python/UI 用例沿用其隔离临时目录；主控明确允许现有测试生成原有 stage1/stage2/stage3 缓存。新探针/报告仅在 `stage3/test-*`，本正式报告是唯一项目文档写入。
- Electron 全部由测试自身启动，隐藏、静音，禁止 show/focus；appData、documents、temp、Chromium、日志均在各自测试根。文件选择和 shell 均为受控测试替身，外网请求阻断，未控制用户桌面或正在使用的浏览器。所有最终 UI audit 为根外写入 0、renderer 错误 0、外网请求 0；自身 Electron 正常退出 0。

## Node 全量

实际命令（工程目录，正常权限执行，日志 `tests/.cache/stage3/test-node-full.log`）：

```powershell
$testFiles = @(rg --files tests -g '*.test.cjs')
node --test @testFiles
```

结果：**86 tests / 86 pass / 0 fail / 0 cancelled / 0 skipped**，35502.7396ms。不是将作者的 82/83、定向 14/14 或审查的 7/7 拼接成全量结果。

覆盖连接存储及错误脱敏、损坏/未知版本、原子写故障和修订竞争，预设/模板规范与引用保护，实际两 Node 进程在配音预设及模板保存的校验后间隙暂停、删除等待后返回 `CONNECTION_IN_USE`，大小写 UUID，旧任务和 Edge 规范，任务/素材安全，以及真实受控 MP4/三封面制作。

## Python 全量

实际执行 `node tests/.cache/stage3/test-python-launch.cjs`。该自有 launcher 仅通过 `createRuntimeLocator({appRoot}).backend('media')` 取 command/env，然后正常权限执行：

```text
<RuntimeLocator Python> -m unittest discover -s tests -p test_*.py -v
```

环境额外设置 `PYTHONDONTWRITEBYTECODE=1`、`PYTHONUTF8=1`；现有用例和断言未修改。日志 `test-python-full.log`。结果：**Ran 38 tests in 21.435s / OK**，包含取消传播、真实注册 Provider、本地 WAV/MP4/SRT、可选能力拒绝、工厂错误脱敏，以及既有字体、透明度、蒙版、字幕和运行时定位回归。

## 阶段 3 配音 UI

原样执行 `node tests/ui-tts.cjs`，退出 0。证据根：

`tests/.cache/stage2/ui/f080f087-2270-4e1f-a30f-ffb5d332d3b4/`

其中 `tts-ui-report.json` 和 6 张截图属于本测试者本次运行。覆盖连接新建/保存/重开、旧 Key 不回填、保持/清除/替换、输入清空、预设/整套模板仅存引用、未接入不试听/选用/设默认、引用删除保护及解除引用后删除、切回 Edge 的受控音频真实 DOM 加载和静音播放。公开 IPC 只有 `hasKey`，假 Key 不进入素材库、后台 audit 和日志。

本测试者实际查看了 `tts-connection-saved.png`、`tts-preset-unavailable.png`：保存状态、未接入原因清晰，Key 为空且显示不回填；现有暖白/橙色风格和表单布局保持一致。

## 阶段 2 模板 UI 回归

原样执行 `node tests/ui-templates.cjs`，退出 0。证据根：

`tests/.cache/stage2/ui/1611a5cb-2c90-4a74-bdd5-4504981ea181/`

`templates-ui-report.json` 和 9 张截图覆盖五项配置完整保存、独立试听、设默认不覆盖当前草稿、显式新空白应用、修订更新不回套旧草稿、另存独立修订、套用保留稿件与原片、取消新建、重开默认持久化、真实 renderer 刷新后新建与套用。实际查看 `template-create-small.png`，未发现配置卡重叠或页面横向溢出。

## 真正最小外窗、滚动与未保存退出

执行自有 `node tests/.cache/stage3/test-supplement.cjs`。沿用原隐藏 Electron harness 的隔离机制，只在自有 `test-outer-harness.cjs` 增加真实 `win.setSize()` 和边界返回，固定测试缩放 100%；没有替换生产 UI、IPC 或数据规则。

系统 150% 缩放下，最初请求 840×650 会被 Electron/Windows 取整为 841×651，故没有把 content-size 调整冒称精确外窗。最终本次探针确认：

| 窗口状态 | Electron 真实外框 | 实际 CSS 视口 |
| --- | --- | --- |
| 正常 | 1300×900 | 1278×844 |
| 最小 | **840×650** | **818×594** |

该最小视口比预期约 826×613 更窄，仍无横向溢出。连接对话框可纵向滚动到保存/关闭按钮，并实际点击关闭；未保存确认中“继续编辑”保留输入，再关闭选择“放弃修改”后重新打开，Key 为空且未意外保存连接。声线表单保存可达，未接入状态和试听禁用原因可见。

本测试者实际查看 `test-dialog-normal.png`、`test-dialog-minimum-top.png`、`test-dialog-minimum-footer.png`、`test-voice-minimum.png`。窄屏下下拉框长标签省略，但独立未接入提示完整可读，未发现阻断操作或控件重叠。

最终补充证据根：`tests/.cache/stage3/test-ui/6dfcd231-058a-40e6-9f3d-6cdb68c165ab/`；报告 `test-supplement-report.json`。此前仅测试驱动的尺寸断言因系统取整失败，没有产品修改；最终精确尺寸验证通过。

## 腐坏/未来 secrets、Key 隔离与失败关闭

同一补充探针在自身测试目录写入含假 Canary 的损坏 JSON，以及 `version=999` 的未来文件，分别通过真实公开 IPC 读取和尝试保存：均明确报错，错误没有原始内容或 Key，**原文件逐字节保持**。每种异常状态下又独立执行 Edge 列表、受控试听和实际视频/三封面生成，全部成功；没有要求修复连接文件后才能用 Edge。

另用第三方选择配合 `zh-CN-XiaoxiaoNeural` 这种 Edge 格式的音色调用试听/生成，均返回 `PROVIDER_UNAVAILABLE`，后台调用数量不增加，没有假成功或静默退回 Edge。正常运行中的假 Key 不出现在公开 IPC、预设/模板/任务；完整 Node 集成测试另核对实际后台 argv/env 和进度日志均不含 Canary。错误文件中的 Canary 是本测试者主动构造的保全夹具，不是真实凭据。

素材库初始化完成后，补充探针测量 `library.json`，读取及两种异常下制作后字节不变；实际生成的旧式无 `tts` 任务经加载/列举后 `task.json` 字节不变。旧 v2 模板、旧 Edge 配音规范和默认语义另由本次完整 Node 用例及阶段 2 UI 覆盖，无批量迁移。

## 显式无效 tts 任务恢复

独立执行 `node tests/.cache/stage3/test-invalid-recovery.cjs`。只在上述自身合成任务夹具暂时注入 `tts=false`、`tts=0`、`tts=''`，从真实任务列表“恢复并重试”，再点击可操作的“试听”和“开始生成视频”。**三例均明确显示 `INVALID_TTS` 的安全错误，后台 0 新调用、任务数量不增加、恢复源任务字节不改写**。结束恢复原夹具字节。报告 `test-invalid-recovery-report.json`，截图 `test-invalid-recovery.png`。

此探针初次因恢复中的按钮仍禁用而被驱动拒绝；改为使用现有 `clickButton` 等待可操作后通过。该驱动修正没有放宽产品断言或改动产品代码。

## 保留媒体与产物核验

补充探针在损坏和未来 secrets 状态分别完成受控制作。保留的一份完整任务位于：

`tests/.cache/stage3/test-ui/6dfcd231-058a-40e6-9f3d-6cdb68c165ab/documents/短视频工作台/任务/2026-12-01T08-59-31-335Z-4009a2d7/`

使用项目 FFprobe 实查：`成片/final.mp4` 为 H.264 1080×1920、AAC，时长 1.5 秒；三张 `平台素材/*/封面.jpg` 可解析为 MJPEG，小红书 1080×1440，抖音/视频号 1080×1920，封面警告为空。实际抽帧并查看 `test-final-frame.jpg` 和三张封面：测试图案、中文字幕、标题均可见，非空文件或成功提示替代检查。

音频为本地合成音调/受控文件，真实媒体渲染和字幕链路被执行；没有将它称为真实 Edge 网络音质或听感验证。

## 未执行及交付边界

- 未访问真实 Edge 网络、真实第三方供应商、付费服务或真实用户 Key/素材/历史任务；未做人耳听感评估。
- 未安装依赖、修改运行时配置、构建/运行冻结后台或安装包；UI 使用主控最后成功构建且生产冻结后的现有 dist。本次未重新执行 Vite build。
- 未实施阶段 4/5、归档、完整 CLI/Skill 或 0.25 秒尾差修复。
- 只有本报告和自有 `test-*` 探针/缓存被新增；没有将作者或审查者的旧结果冒充本次完整测试。当前无待修复产品问题。
