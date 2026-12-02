# 桌面阶段3交付：封面与成品导出

日期：2026-12-02。UI-03-01/02/03已实施、构建、自测、独立审查及独立操作测试通过，**用户已验收通过（2026-12-02）**。本地提交前基准为阶段2检查点`2c6fa66`；用户已授权提交当前分支并合并main，不推送。本提交为阶段3完整检查点，实际提交/合并与干净核对将登记在阶段4记录。阶段4业务及阶段5–7未启动。

用户在查看stage3-draft1后回复“开始吧”，已登记设计确认及正式实施授权；见[实施记录](ui-stage3-execution.md)、[独立裁决](ui-stage3-decision.md)。

## 现在怎样使用

从首页“新增视频”进入现有制作页，输入稿件并选原片，点击“下一步（封面与发布）”进入本阶段新发布页。生成前支持原片指定时间截帧或上传自定义底图，可套已有封面样式，选择比例、平台及是否导出口播稿。

生成后进入成品页：左侧真实成片播放器，右侧三平台Tab与居中封面。编辑封面可从成片选帧或上传图片，保存仅改当前平台；取消/离开可放弃或继续编辑。原片已移动仍可查看成片、从成片选帧保存。单个平台封面缺失时成片及其余封面可用，可单独重试。

“设置”侧栏打开最小导出设置，选择后须保存才成为默认。未设置、默认失效或不可写时导出弹窗选择；临时选择不修改默认。成品顶部无目录条，只有批量导出和回退；当前封面/全部封面/成片整包共用目录与复制策略。打开导出文件夹失败会报告位置，不否认已完成复制。

上传图独立于蒙版和模板五项配置，保存到任务内PNG副本；外部图片删除后仍可重开。原片/成片的时间分别记录，旧`frame_seconds`始终按原片语义读取；未批量改写旧任务，坏/未来来源拒写并保留已保存图片。复制原片归档、多阶段制作、音乐倍速编辑、额外CLI/Skill及社媒自动推送均未纳入本阶段。

## 正式运行截图

全部为生产main/preload/Vue/FFmpeg/Pillow运行截图，使用隔离合成素材及受控配音。不是模拟HTML预览；系统原生窗口标题栏不在内容截图中。

| 页面/状态 | 证据 |
| --- | --- |
| 生成前原片截帧 / 上传图 | [原片时间](evidence/ui-stage3/stage3-live-publish.png)、[独立上传图](evidence/ui-stage3-independent/independent-publish-image.png) |
| 成品三平台封面 | [原片封面](evidence/ui-stage3/stage3-live-result.png)、[图片副本重开保存](evidence/ui-stage3/stage3-live-result-image.png) |
| 成片选帧编辑，缺原片 | [编辑态](evidence/ui-stage3/stage3-live-cover-editor.png) |
| 导出设置 / 失效修复 | [设置](evidence/ui-stage3/stage3-live-settings.png)、[失效仍可设置](evidence/ui-stage3/stage3-live-settings-invalid.png) |
| 单平台缺失 / 重试恢复 | [缺失](evidence/ui-stage3-independent/independent-partial-cover.png)、[恢复](evidence/ui-stage3-independent/independent-partial-repaired.png) |
| 稳定标准 / 最小窗口 | [成品标准](evidence/ui-stage3-independent/final-result-standard.png)、[成品最小](evidence/ui-stage3-independent/final-result-minimum.png)、[编辑最小](evidence/ui-stage3-independent/final-editor-minimum.png) |
| 125% / 150% | [成品125](evidence/ui-stage3-independent/final-result-125.png)、[编辑125](evidence/ui-stage3-independent/final-editor-125.png)、[成品150](evidence/ui-stage3-independent/final-result-150.png)、[编辑150](evidence/ui-stage3-independent/final-editor-150.png) |

标准内容区1536×900，最小实际826×614；125%稳定测量为1229×720且Electron zoom=1.25，150%为1024×600且zoom=1.5。PNG按本机像素比输出，像素尺寸与CSS视口不同。没有切换系统DPI。

## 变更文件

| 范围 | 主要文件及作用 |
| --- | --- |
| 页面/共享预览 | `src/app/src/App.vue`、`cover/MediaPreview.vue`、`cover/stage3.css`：发布、成品、编辑、顶部保存/回退、单列等高、图片加载锁定与预览时序 |
| 最小设置 | `src/app/src/home/StudioSidebar.vue`、App中的紧凑设置对话框；不增加完整归档设置 |
| IPC与来源 | `src/app/desktop/main.cjs`、`preload.cjs`、`core/cover-source.cjs`、`core/task-service.cjs`：授权图片、独立坐标、任务副本、规范行返回及失败回滚 |
| 真实导出 | `src/app/desktop/core/export-service.cjs`：默认/临时分离，三入口共用锁、任务外路径校验、不覆盖复制和失败清理 |
| 封面后台 | `src/app/platform_assets.py`：图片EXIF修正与共用Pillow绘制，FFmpeg/FFprobe选帧和时间边界，旧调用兼容 |
| 验证 | `tests/cover-stage3.test.cjs`、`export-stage3.test.cjs`、`ipc-stage3.test.cjs`、`test_stage3_cover_sources.py`、`ui-cover-export.cjs`、`ui-stage3-independent.cjs`及既有job集成用例 |

完整当前变更及SHA256见[阶段3文件清单](ui-stage3-files.json)。本清单以提交前完整差异计算；原生V12冻结设计归档未覆盖。

## 验证结果

- 生产构建成功，最终Vite耗时17.47秒。保留既有大bundle提示，无构建错误；[构建日志](evidence/ui-stage3/build.log)。
- 来源/导出/真实IPC由独立测试者最终运行11/11；新Python真实FFmpeg/Pillow来源用例9/9，原封面6项及字体1项也由独立审查运行通过。原片/成片非零秒数以不同颜色像素验证，三平台输出尺寸、EXIF、旧数据、未来/坏数据拒写及事务失败均覆盖。
- 开发者正式UI六组通过，导出MP4/JPG/TXT逐字节匹配任务产物；删测试原片后仍可选成片，三平台独立且其他文件hash不变；默认目录保存/取消/失效恢复、图片外源删除后重开保存、标准/最小/缩放均实际操作。[原始桌面报告](evidence/ui-stage3/desktop-report.json)。
- 独立UI补测四组及最终定点两组通过：上传图新任务生成、部分封面真实重试且后台仅一次platform调用、TXT关闭、失效默认取消与临时重选、旧导出错误清理、稳定帧及八种布局。[独立测试](ui-stage3-test.md)、[最终稳定布局报告](evidence/ui-stage3-independent/stage3-final-ui-inspection.json)、[媒体解析与hash](evidence/ui-stage3-independent/stage3-artifact-inspection.json)。
- 最终root与独立窗口均正常退出，renderer错误、越界写入、网络访问均为0。首次125%测量曾未等缩放生效；该原始报告保留，125%结论以独立定点显式等待renderer尺寸和zoom因子后的证据为准。测试脚本已补等待，未把旧测量改写为通过。
- [独立审查](ui-stage3-review.md)已逐项复审本次发现的问题并核对最终生产指纹；无未关闭阻断。重复运行的回归/探针不叠加成“独立测试总数”。

本轮实测使用受控离线配音，不声称已重新验证真实Edge联网；系统文件对话框通过隔离器排队，未控制用户桌面。Windows权限失败采用注入，真实失效目录和内部目录拒绝实际操作；未修改ACL，未做磁盘耗尽、断电、长视频压力或完整读屏专项。未重新打安装包，现有0.2.0安装文件不代表本轮开发版。

## 停止点与回滚

阶段3用户验收已通过，当前完成该阶段本地检查点。新工程/异步复制归档和清理留阶段4，阶段剪辑、配音缓存与连续转场留阶段5/6。用户已授权本地提交合并；回滚以阶段2检查点2c6fa66为源码基准，不能覆盖真实用户数据。新image/final来源的已保存JPG可继续查看导出，旧代码不保证能正确重绘新来源；测试仅使用隔离任务，没有迁移真实任务库。

## 自检日志

改动：真实封面来源、发布/成品/编辑布局、最小目录设置及统一导出。

- [x] 窗口按钮：保留系统原生单套控制，与业务工具栏分层；截图仅内容区。
- [x] 底部无死白：满高工作区、主操作沉底、图片/预览吸收余量。
- [x] 卡片/分栏等高：标准、最小及稳定125%/150%测量与截图通过。
- [x] 表单单列：复用ConfigRow，固定标签、统一控件右边缘。
- [x] 文案降噪：正常加载计数提示移除，保留必要来源/错误/加载反馈。
- [x] 列表统一：本阶段未改列表，沿用已验收首页与素材库组件。
