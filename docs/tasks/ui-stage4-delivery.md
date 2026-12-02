# 桌面阶段 4 交付

2026-12-02。分支 feat/ui-stage4-archive-settings，基准 main 为 77ca717。真实归档与设置已实现，主控专项、独立代码复审与独立桌面测试全部通过，待用户验收。未提交、合并、推送，阶段 5 未启动。

## 实际功能

- 设置分别保存任务归档目录、默认导出目录；选择只改草稿，取消复位、离开有未保存确认，原子落盘、重启保留。
- 新归档根仅用于新任务，历史根登记后按 ID 定位，既有归档不搬迁，仍能查看、导出、打开及回收。
- 原片、选用的音乐/图片/字体异步分块复制，显示实际已写字节、总量、当前文件及阶段。size/SHA-256 校验、稿件和 meta 写完才提交目录；媒体使用归档副本。
- 复制提交前失败/取消清理本次暂存，首页不留坏卡；清理失败显示原因和重试。复制期间可看首页、设置和其他任务；后台完成不会覆盖当前任务或未保存设置。
- 删除确认明确“仅清理任务归档目录内的副本，不影响原位置原始素材”，并说明手动放入归档内的文件也会回收。系统回收完成、核对原位消失后才移除卡片；外部源和独立导出保留。
- 新记录使用版本化 meta.json 与相对引用，配置只提取已知字段，不带密钥/临时授权。旧 task.json 原位兼容；坏/冲突条目有诊断，高版本仅看和导出现有产物。
- 正常退出等待设置保存、清理、回收与媒体结算。

## 实际截图与目录

以下是生产构建的真实 Electron 设置页，使用隔离数据。窗口隐藏、静音，没有接管用户电脑。

![真实设置页](evidence/ui-stage4-runtime/stage4-settings-ready.png)

[复制进度](evidence/ui-stage4-runtime/stage4-copy-progress.png) · [清理重试](evidence/ui-stage4-runtime/stage4-cleanup-retry.png) · [删除确认](evidence/ui-stage4-runtime/stage4-delete-confirm.png) · [最小窗](evidence/ui-stage4-runtime/stage4-settings-minimum.png) · [125%](evidence/ui-stage4-runtime/stage4-settings-125.png) · [150%](evidence/ui-stage4-runtime/stage4-settings-150.png)

保留的实际生成任务位于：

src/app/tests/.cache/stage2/ui/bcac37f6-a226-4c61-9f9e-6347afa6c9f1/archive-B/2026-12-02T03-44-15-276Z-7912c129/

    2026-12-02T03-44-15-276Z-7912c129/
    ├─ 原片/source.mp4
    ├─ 成片/
    │  ├─ final.mp4
    │  ├─ voice.mp3、subtitle.srt
    │  └─ subtitle-mask.png、report.json
    ├─ 平台素材/
    │  ├─ 小红书/封面.jpg、编辑数据.json
    │  ├─ 抖音/封面.jpg、编辑数据.json
    │  └─ 视频号/封面.jpg、编辑数据.json
    ├─ 口播稿.txt
    └─ meta.json

14 个真实文件；原片 67,174,098 B、成片 545,454 B。本例未启用音乐或外部样式素材，因此不创建空的“任务素材”；选用时会复制并记录相对引用，完整资产回归已覆盖。逐文件大小与 SHA-256 见[清单](evidence/ui-stage4-runtime/archive-files.json)、[目录文本](evidence/ui-stage4-runtime/archive-tree.txt)、[实际 meta](evidence/ui-stage4-runtime/archive-meta.json)，不是设置页里的目录示例。

## 验证

| 项目 | 真实结果 |
| --- | --- |
| 生产构建 | npm.cmd run build 成功，1648 模块，仅既有大包提示。[日志](evidence/ui-stage4-runtime/build.txt) |
| 核心 | 六文件 38/38；真实 junction 在受控提升 CLI 下验证，未改系统 ACL。[核心报告](ui-stage4-core.md) |
| 1 GiB 原片 | 两次非稀疏实际写入/归档，源和副本 hash 一致；最后一次 RSS 增加约 7.3 MiB、心跳最大间隔 21.1 ms |
| 前端 | app-draft/home-task-list 15/15；开发者五组真实 App setup 延迟 IPC 探针 |
| 退出 | quit-stage4.test.cjs 1/1，延迟设置保存与回收，全部结算且锁释放后才退出 |
| 既有集成 | ipc-stage3/job/template/tts 四文件 5/5，真实 Python/FFmpeg、离线配音。[日志](evidence/ui-stage4-runtime/node-regression.txt) |
| 既有桌面 | smoke/home/cover-export/原独立 stage3 四脚本 19 组，通过分页、素材库、三平台、缺原片及缩放。[报告](ui-stage4-regression-adaptation.md) |
| 主控专项 | 9 组及 5 组布局量测通过，含保存重启、跨根、未来版本、切页、取消、故障重试和删除。[原始报告](evidence/ui-stage4-runtime/ui-stage4-report.json) |
| Windows 回收 | 隔离任务真实经过 Electron shell.trashItem，原位消失，外源/导出保留，正常退出。[报告](evidence/ui-stage4-runtime/system-trash-stage4.json) |
| 独立审查 | 退出等待遗漏、旧任务缺 report 隐藏成片两项已修复并独立复验，无未关闭 P1/P2。[审查](ui-stage4-review.md) |
| 独立桌面 | 9 组全通过，另 8 组布局量测，生产前后指纹一致；旧/未来/坏记录、跨根重复、外源删除、后台 A→B、取消/故障和删除均实证。[独立测试](ui-stage4-test.md) |

主控 UI 使用 64 MiB 真实合法 MP4，50 ms 测试进程限速用于稳定观察切页，不算自然磁盘性能证据。复制进度始终由生产代码实际写入计算。ENOSPC、首次清理 EBUSY 后等待明确“清理完成”回执，再核对暂存为零；取消也核对任务数及原片 hash。正常流程使用真实渲染和封面，配音为离线夹具。

阶段三 golden 是修改前 77ca717 实际生成的旧样本，核心与独立审查分别核对原件/副本 12/12 摘要不变；UI 隔离副本操作前后字节不变。最终主控根为 bcac37f6…；早期列表/弹窗/清理等待不足的脚本失败记录仍在缓存，没有靠改产品或放宽产物断言掩盖。最终 renderer 错误及越界写入均为零，没有触碰真实用户任务/素材/凭据。

## 文件与范围

18 个生产文件及 SHA-256 见[文件清单](ui-stage4-files.json)：

- desktop/core 新增 workspace-settings、task-repository、archive-service；更新 task-service、export-service、asset-integrity、cover-source。
- desktop/main.cjs、preload.cjs、task-safety.cjs：IPC、明确 ID、作业进度、回收及退出等待。
- src/App.vue、settings 三组件、home 四文件：设置、只读查看、非模态反馈、目录图标。
- 核心/IPC/桌面回归适配和新增专项；实际角色见[实施过程](ui-stage4-execution.md)。

Python/FFmpeg 后端、依赖、冻结 V12 Token 和后续多阶段制作未改；未重新打包。既有约 0.25 秒尾差仍按确认计划留到阶段 5。

运行目录为 src/app，现有 npm.cmd start 或“启动工作台.bat”可用，前端已构建。本次未替用户启动/切换已有窗口。强杀进程或磁盘失联时，未知暂存会提示保留供核查，不盲删；本进程已知清理失败可重试。目录离线保留登记，恢复后重读。远程 Edge 服务与系统扬声器听感未在本次验收。

## 六项桌面自检

- [x] 窗口控制：保留原生 Windows 标题栏，与业务分层；内容截图不伪称包含原生按钮。
- [x] 底部：工作区满高，长内容在卡片内滚动，主操作顶部，无新增底部死白。
- [x] 等高：沿用首页/成品的等高规则；设置为单工作区，布局量测通过。
- [x] 表单：目录单列、44 px 行高、标签及右边缘统一，窄屏操作可达。
- [x] 文案：解释进问号，保留必要规则、历史位置和异常反馈。
- [x] 组件：八项分页、紧凑图标和共享状态复用，仅增加受能力控制的目录入口。

## 用户验收检查点

2026-12-02 用户明确验收阶段4，并授权在当前分支提交后合并main；不推送、不删分支。此记录随阶段4提交保存，实际提交号、合并后干净核对及阶段5分支接续另记。阶段5关键编辑态未确认前只补预览，不改业务。
