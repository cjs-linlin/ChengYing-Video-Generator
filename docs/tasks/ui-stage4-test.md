# 阶段四独立桌面操作测试

2026-12-02。独立测试角色，未参与阶段四生产实现。范围为 UI-04-01/02/03，依据阶段四 brief、decision、core、ui-integration 及已确认设置设计。分支 `feat/ui-stage4-archive-settings`，基准提交 `77ca7173ae3235397cd640d8bbedb014936d4ff9`，测试对象为该分支未提交的当前集成构建。

**最终完整轮 9 组通过；本测试范围内未确证生产缺陷。** 结果不替代人工验收、代码审查、正式发布或其他阶段验收。独立脚本没有调用主控阶段四脚本；额外使用原样 golden、缺报告旧任务、future meta、双主记录损坏、跨根重复 ID 和外部源删除等输入。

## 执行来源与隔离

- 新增脚本：[ui-stage4-independent.cjs](../../src/app/tests/ui-stage4-independent.cjs)。生产代码、现有测试、原 golden 均未由本角色修改。
- 在 `D:\AI-Workspace\Projects\短视频工具\src\app` 执行 `node tests/ui-stage4-independent.cjs`，通过 `require_escalated` 运行真实本地 Electron/Python/FFmpeg；命令 exit code=0。没有安装依赖、联网、付费调用、CUA、浏览器或桌面接管。
- 使用现有 `tests/helpers/electron-ui-harness.cjs` 创建独立、隐藏、静音的 Electron，加载生产 Vue 构建、main、preload 和 IPC。媒体处理使用真实 FFmpeg；TTS 使用现有离线音频 fixture。打开/保存对话框由测试队列提供隔离路径。回收为 `trashMode:'relocate'` 的真实 `fs.rename`，与真实 Windows 回收 API 区分。
- 最终运行北京时间 11:48:04–11:49:15。数据根：`src/app/tests/.cache/stage2/ui/2efaee85-b52f-4a42-920d-9dfc71b2776f`。保留该目录供复核，未清理或迁移其他测试数据。
- [完整原始报告](evidence/ui-stage4-test/independent-report.json)记录前后来源指纹、真实调用参数、目录和文件树、截图摘要、布局、窗口和写入审计；[证据摘要清单](evidence/ui-stage4-test/evidence-files.json)与[媒体摘要](evidence/ui-stage4-test/media-hashes.json)另存。
- 当前构建由主控提供，本角色未重复执行构建。15 个源码、构建、harness 和独立脚本 SHA-256 在最终轮开始和结束一致。主进程 `639143570aa2f666b43a966ed92bfdf4e76cca1e66790242f84bb9a01ccdeb26`；构建 JS `0f12a7e0ad9a72fd3975a5be592c67f0ef69c4e65ca71e729c6a003c86beef30`；独立脚本 `35464a11c3655f7305debffd53c11791f3bb5d371e878fd834461fb9a3519565`。

## 实测结果

| 组 | 操作与磁盘断言 | 结果 |
| --- | --- | --- |
| 1 设置 | 真实选择并保存归档 A、导出目录；登记 B 后回到 A。选择一个存在目录，再在保存前移除该隔离空目录，保存后出现归档字段错误，设置文件 SHA-256 与原保存值均不变，取消可复位。 | 通过 |
| 2 缺报告旧任务 | 从真实阶段三 golden 制作隔离变体，仅改 ID/名称并移除记录内 report 及 `成片/report.json`；从首页查看仍显示现存 final，导出 MP4 与原 final 摘要一致，变体所有文件在查看/导出前后不变。 | 通过 |
| 3 版本与冲突 | 未来版本用仅 `meta.json`、schemaVersion=999；损坏样本同时保留有效旧 task 与损坏 meta；重复 ID 位于两个已登记根。列表分别识别 future/corrupt/conflict；future 有明确只读提示，可导出已有产物且无继续编辑入口。三类显式载入、平台写入和删除请求均返回错误，所有样本树摘要保持不变。 | 通过 |
| 4 新归档与外源删除 | 真实生成当前任务，meta schemaVersion=1/status=completed，source 元数据与归档源实际 size/hash 一致。移除隔离外部原片后，从首页重开、修改小红书封面标题并保存，再导出。归档原片和成片哈希不变，封面编辑数据保存新标题；实际媒体 runner 输入为归档 `原片/source.mp4`。 | 通过 |
| 5 后台 A 与前台 B | 将合法 MP4 加入实写 64 MiB ISO-BMFF free box。每次真实写入节流 50ms，复制中打开缺报告旧 B；后台 A 完成后标题仍是 B。通过 B 的可见导出按钮执行导出，导出成片摘要等于 B 且不同于 A。报告含 66 条、66 个不同累计字节的 copying 事件，总计 67,174,098 字节，累计字节不回退。 | 通过 |
| 6 取消 | 在真实 copying 中点取消归档，等待归档/清理终态；正式任务数不变、A 根 `.studio-stage-*` 数量为 0，媒体调用数未增加，外部大原片 SHA-256 不变。 | 通过 |
| 7 失败与清理重试 | 在取消后保留的发布草稿点开始生成，测试进程在完成 524,288 字节写入后注入 ENOSPC，首次清理注入 EBUSY。首页不增坏任务，出现受控残留和重试清理反馈。点击重试，等明确“未完成的归档已清理”终态后实查暂存为 0，源摘要不变。 | 通过 |
| 8 原样 golden 与删除 | 原始 manifest 所列 12/12 文件摘要通过；原样拷贝到隔离旧根，显式打开/导出后全部字节仍相同。一次删除确认包含约定的副本范围说明，确认后受控副本目录真实 rename 消失，列表移除。原始 golden 全树、独立源素材及外部导出仍在。 | 通过 |
| 9 退出与重启 | 第一个 Electron 正常退出，使用相同隔离 userData 重启；保存的 A/导出位置、历史根和列表保留，外源已删除的新任务仍可重开并访问归档源。 | 通过 |

原样 golden 来源：`tests/.cache/stage2/ui/99e11935-6016-4501-bb40-63a7c19b25a5/stage3-legacy-golden.json`，真实阶段三提交 `77ca717` 生成，原始样本只读。其 task.json 摘要为 `45bcd8ace18c3e8c945fd011f4dff6562f5b212b6c5c593750f74adb56286ef6`；final 为 `3619e7e572dc4f7d817a5284bdcde1158ee2a4a0992524411931a44d9b84bbed`。最终报告中的 `originalBefore` 与 `originalAfter` 完全一致。

本轮新任务目录为 `archive-A/2026-12-02T03-48-18-181Z-c21d0f99`，真实树及 meta 在报告 `archive` 内。归档源 65,226 字节，SHA-256 `2803442ee0a26f96d0a0ac5755bf8b52d4b8446ef7812f81f9a7245e9a2ae527`；成片 548,495 字节，SHA-256 `e7ad12ac374a5a71648f091fd2a787303ea75de744b2e104a1ea1ac97d4b196f`。大原片 67,174,098 字节，SHA-256 `ddb5f7cd1e7c8b79613074a4c5ed8da8892d9318a71d461207b4a4db8f4e9829`。

## 实际界面与布局

13 张最终截图均已使用 `view_image` 实际查看。下面尺寸为 renderer CSS viewport；PNG 受设备像素比影响可能更大。设置目录控件均高 44px、两个右边缘差小于 1px；全部场景 document scrollWidth 等于 viewport 宽，顶栏动作未越界。设置和只读页主体末端距内容底部 16–24px；只读两栏顶底相同。

| 场景 | 设置 | 较新版本只读任务 | 实测 viewport |
| --- | --- | --- | --- |
| 标准 | [截图](evidence/ui-stage4-test/independent-settings-standard.png) | [截图](evidence/ui-stage4-test/independent-readonly-standard.png) | 1536×900 |
| 125% | [截图](evidence/ui-stage4-test/independent-settings-125.png) | [截图](evidence/ui-stage4-test/independent-readonly-125.png) | 1229×720 |
| 150% | [截图](evidence/ui-stage4-test/independent-settings-150.png) | [截图](evidence/ui-stage4-test/independent-readonly-150.png) | 1024×600 |
| 最小窗口 | [截图](evidence/ui-stage4-test/independent-settings-minimum.png) | [截图](evidence/ui-stage4-test/independent-readonly-minimum.png) | 840×650 |

异常与业务状态：[保存时目录消失](evidence/ui-stage4-test/independent-settings-invalid.png)、[复制 A 时查看 B](evidence/ui-stage4-test/independent-copy-view-B.png)、[清理失败与重试](evidence/ui-stage4-test/independent-cleanup-failure.png)、[删除确认](evidence/ui-stage4-test/independent-legacy-delete.png)、[外部原片移除后编辑](evidence/ui-stage4-test/independent-source-removed-editor.png)。缩放和最小窗口下归档内容示例采用局部滚动，设置保存/取消保持顶部可见，未发现明显重叠或对齐问题。

## 先前未完成轮与修正

前五轮没有被计为完整通过。保留各轮原报告与失败截图，编号与隔离根一一对应：

| 轮次 | 隔离根 | 已完成组数 | 实际停止原因与测试修正 |
| --- | --- | --- | --- |
| 1 | ce81b2a1-43cc-4b20-bf23-e05fc32740e3 | 3 | 原片来源编辑页为 video 预览，却等待了仅图片来源存在的 img；改为等待编辑页与视频 metadata。 |
| 2 | 56bb40d7-59e0-4de1-a8c4-ed70edd66426 | 6 | 点新增后立即判断确认框，异步渲染尚未就绪而漏点新建。 |
| 3 | 7c2ce6f4-52d0-41d9-b736-1ef45ff45aec | 6 | 增加初步等待仍未可靠覆盖第四次新建确认；故障路径改为取消后原草稿的真实开始生成重试。 |
| 4 | 13f019af-eea5-4566-8eb2-3d61274e411e | 6 | 重试按钮在清理开始即隐藏，过早查目录见 1 个残留；改为等待共享清理终态和明确完成提示。原失败截图确实显示“正在清理”。 |
| 5 | 188d24d8-3f7f-42ed-a4d4-b6b9ac121f2a | 7 | 刷新任务期间按钮禁用，直接 DOM click 未触发删除确认；改用已启用的具名删除按钮。 |

上述为测试选择器和同步条件修正，未据此修改生产实现或放宽产品断言。每轮均正常关闭其自有进程。证据在 `evidence/ui-stage4-test/attempt-N-report.json` 与 `attempt-N-failure.png`，最终结论仅取 `independent-report.json` 的完整第六轮。

## 退出、审计与适用限制

- 最终两个主进程 PID 37816、38952 均退出 code=0、signal=null，无 forced 标记；结束后查询两个 PID 均不存在。两轮窗口始终 visible=false、audioMuted=true；outsideWrites、renderer errors、blockedNetwork 均为 0。原始路径审计指向同一专属隔离根。
- 本角色只验证 64 MiB 实写扩容媒体，未运行 1 GiB 规模、峰值内存或性能基准。ENOSPC/EBUSY 为 harness 内仅作用于本轮暂存的窄故障注入；没有耗尽真实磁盘、修改真实目录权限或模拟硬件断电。
- 本角色未实调 Windows 回收 API；`relocate` 明确只证明真实文件系统副作用与受控归属。主控另行运行的系统回收证据不计作本角色亲自通过。
- 截图仅涵盖 webContents；原生窗口标题栏及窗口按钮外观未在本角色截图中验证。已核对内部业务按钮边界，不将截图扩展为整个桌面壳验收。
- 未测试真实云端配音、任意历史文件全集、离线盘恢复、外部进程恶意同时替换目录、完整键盘/屏幕阅读器流程、安装包及其他阶段。既有主控/单元测试的结果不混入独立 9 组通过数。

## 桌面自检日志

本角色改动：新增独立测试脚本、当前日志和隔离测试证据，未改 UI。

- [ ] 窗口按钮完整且与业务操作分层：原生窗口按钮外观未验证；业务顶栏动作均在可视边界内。
- [x] 底部无大片死白：设置与只读工作区底边剩余 16–24px。
- [x] 卡片/分栏顶底等高对齐：四种只读布局量测通过。
- [x] 表单单列与右边缘对齐：两行目录控件高 44px、右边缘差小于 1px。
- [x] 废话文案已清理：沿用确认稿，帮助保留在问号，错误/只读/回收范围在对应状态出现。
- [x] 列表组件统一：实际首页沿用任务卡片、异常状态及图标动作；本角色未新增列表组件。
