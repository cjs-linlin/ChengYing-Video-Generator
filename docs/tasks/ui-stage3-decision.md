# 桌面阶段3独立裁决

- 日期：2026-12-02；任务：UI-03-01 / UI-03-02 / UI-03-03；角色：独立裁决，未参与 A/B 分析或生产实现。
- 基线：`feat/ui-stage3-cover-export` / `2c6fa66`；依据 `docs/development-plan.md` desktop-v1.0、用户已确认的 stage3-draft1，以及 `ui-stage3-execution.md` 登记的“开始吧”实施授权。不新增相同内容的确认节点。
- 已完整阅读：[分析 A](ui-stage3-analysis-a.md)、[分析 B](ui-stage3-analysis-b.md)，并独立核对 TaskService、main/preload、App.vue 与 Python 封面链路。未运行媒体、访问用户任务或控制桌面。

## 1. 裁决与证据

采用 A/B 的最小组合方案：扩展现有任务封面来源和事务保存；增加一个小型来源规范化模块及一个共享导出服务；保持 Electron/Vue/Node/Python/Pillow。证据足够实施，无待补调查项。

| 可复核证据（基线源码） | 根因及裁决 |
| --- | --- |
| `src/app/desktop/core/task-service.cjs:82–109` 同时检查原片和 final.mp4，却固定传原片给后台 | 根据明确来源只校验实际依赖；final 固定读取本任务成片，不能要求原片存在。 |
| 同文件 `:12`、`:38` 的白名单/校验仅有 frame_seconds；`platform_assets.py:152` 固定从视频按该字段取帧 | 新增版本化来源对象，保留旧秒数语义；Python 增加图片底图，继续共用正式绘制逻辑。 |
| `src/app/desktop/main.cjs:654–670` 将全部平台 JSON 读取错误当作默认行 | 仅 ENOENT 可用默认；坏/未来来源只读报错，保存层复核后拒写，保留可显示 JPG。 |
| 同文件 `:735–823` 三导出分别实现，选目录立即写默认 | 保留三个外部入口，但统一目标解析、锁、复制清单、失败和返回；选择与保存默认分开。 |
| `src/app/src/App.vue:102–165` 编辑直接混用平台数据与共享样式，`:611/:670` 都绑原片 | 当前平台建立独立草稿，显式使用成片画面才换来源；预览跟随真实来源及对应秒数。 |
| TaskService 已有任务锁、.cover-* 暂存、JPG/JSON 提交回滚和封面部分失败保留视频 | 扩展现有事务，避免另建任务系统；图片与样式新副本失败一并清理。 |

不采用：共用 frame_seconds（坐标歧义）；浏览器生成正式 JPG（重复正式绘制）；三个导出各自补丁（策略持续分叉）；工程/归档全面版本改造（阶段4）；额外冻结所有原片帧（并非本阶段前置）。共享小模块的成本限于集中校验及可测策略，回归范围可控。

## 2. 固定数据契约

以下名称为实施接口，前后端不得各自另取别名。

### 2.1 CoverSourceV1

```js
{
  version: 1,
  kind: 'original' | 'final' | 'image',
  source_id: 'single-source',
  original_seconds: 0, // 有限且 >= 0；永远表示原片秒数
  final_seconds: 0,    // 有限且 >= 0；永远表示本任务成片秒数
  image_ref: null,    // image 时为本任务内受控相对路径，其他来源可为 null
  snapshot: { /* 后台生成的当前有效来源事实；见下文 */ }
}
```

- 两个秒数字段始终存在、分别保留，使用成片画面不覆盖原片秒数；切回原片也不把原片秒数套到成片。当前单阶段的 source_id 固定 `single-source`，不因此建设阶段列表。
- 原片真实文件由任务的 `inputVideo` 决定；成片固定 `成片/final.mp4`。不接受 renderer 传入源视频绝对路径或用 snapshot 中的信息定位文件。
- `snapshot` 由后台重建当前有效来源的 `{name, size, mtimeMs}`；image 增加 `sha256`，final 增加 `task_id`。非活动来源不要求文件存在。snapshot 是事实说明，不是文件访问授权。
- 图片统一归一化 PNG；受控引用固定为 `任务素材/cover-image-<uuid>.png`（存储统一 `/`）。图片为背景底图，继续应用现有标题、蒙版、IP 和字体。
- 生成请求 `job.coverSource`，任务设置持久化 `settings.coverSource`；平台编辑行持久化 `row.cover_source`。三处使用同一 v1 结构。字段命名不同仅适配现有 settings 驼峰与平台行下划线风格。
- 首次新建默认 original、两个秒数 0。生成前后台仅允许 original/image；伪造 final 必须在建立任务目录前拒绝。
- `exportScript` 加入 settings 白名单。新建值为 true（确认预览默认）；旧任务缺字段按 false 保持历史导出内容，读取时不写回。导出复制任务内 `口播稿.txt`，不复制当前未生成草稿。
- 来源/图片属于任务内容，不加入五项模板样式、templateRef 或既有五项 assetHashes 语义。套用封面样式/模板不覆盖来源、秒数和已选背景图。

### 2.2 旧、坏、未来数据

- 没有 cover_source 的平台旧行：读取为 original，original_seconds=`frame_seconds ?? 0`，final_seconds=0；旧 frame_seconds 从未表示 final。无平台行则继承任务 settings.coverSource，再无则 original 0。
- 读取适配不写回。用户明确保存某平台时才增加新字段，并保留原行未知扩展字段、asset_snapshot；不得批量改写任务。
- 为旧消费者保留 frame_seconds，值仅等于 original_seconds；即便 kind=final 也不写成 final_seconds。新 Python 以 cover_source.kind 和对应秒数为准。
- 显式 cover_source 为 null/非法结构、版本不是1、kind 未知或字段非法，均不能降级旧规则。平台 JSON 损坏同理。load-platforms 返回该平台错误/只读状态并保留已有 coverUrl；保存时重新读取磁盘原行，禁止覆盖坏/未来版本，即便请求给出合法 v1 也不绕过。其他平台仍可用。
- 本轮只给来源对象版本保护，不启动阶段4 task/meta schema、索引、归档根或迁移。新任务生成若输入来源非法/未来版本，同样在写入前拒绝。

## 3. 固定图片及保存 IPC 契约

### 3.1 选图与授权

```js
studio.selectCoverImage()
// 成功：{token, name, url, sha256}
// 取消：{cancelled: true}
// 失败：{error, code?}
```

主进程选择 PNG/JPG/JPEG、按现有图片约束检查大小/解码/像素，归一化为其自身持有的 PNG，发不透明 token。token 绑定当前窗口及草稿/任务上下文；不能把任意 media URL、相对引用或字符串当 token。更换任务/新草稿时清理相应会话授权；失败重试不能提前消费 token。取消不替换已有选择、不产生任务写入。

新选图提交时，在 job.coverSource 或 row.cover_source 临时附加 `image_token: descriptor.token`。此字段只存在请求中；main 从授权表解析到 `assets.coverImage`（后台绝对路径）及预期 SHA256，TaskService 使用现有校验复制机制。最终持久对象删除 image_token、写本任务 image_ref 和真实 snapshot，不保存 token、media URL 或外部原图路径。

生成时在媒体启动前冻结到新任务；重开任务后另生成也必须形成新任务自己的副本。平台保存可复用本任务内已校验且不可变的 image_ref；换图则生成新的 UUID 文件，在事务成功前不覆盖/删除旧引用。解析现有 image_ref 必须严格白名单、位于当前任务真实根内且无链接逃逸；不能引用别的任务。主进程可为合法已保存图片重新发 token 供当前会话使用。

### 3.2 规范行与返回

```js
studio.loadPlatforms()
// {data: {[platform]: {...canonicalRow,
//   coverUrl: string, coverImage: ImageDescriptor | null,
//   sourceError?: string, readOnly?: true}}}

studio.savePlatform(platform, row)
// 成功：{row: canonicalRow, coverUrl: string,
//         coverImage: ImageDescriptor | null}
// 失败：{error, code?}；取消不得返回成功行

// ImageDescriptor 固定 {token, name, url, sha256}
```

- canonicalRow 是完整可持久化规范平台行，含 cover_source、asset_snapshot、样式、标题、原片兼容 frame_seconds 以及保留的旧扩展字段；不含 coverUrl、coverImage、sourceError、readOnly 或 image_token。
- loadTask 沿用既有返回，增加顶层 `coverImage: ImageDescriptor|null`，settings.coverSource 为兼容读取后的来源。
- start-job 成功沿用已有 id/report/folder/video/coverWarnings/coverCancelled/templateRef/assetHashes，新增 `coverSource: 已冻结的规范来源` 和 `coverImage: ImageDescriptor|null`。随后 loadPlatforms 读取各平台保存事实。原片/图片的生成前设置不会因平台后续编辑而被反向覆盖。
- savePlatform 成功前端采用返回 row 完整替换该平台已保存行和基线，再更新 URL/图片描述符；失败保留草稿和旧基线。不能以本地请求行假定后台提交成功。
- 返回媒体 URL 继续用现有 studio-media 授权，不暴露图片绝对路径。错误代码可沿用现有 INVALID/ASSET_UNAVAILABLE 等约定，界面必须展示可理解原因。

### 3.3 保存事务

保留任务锁、平台互斥及 .cover-* 暂存。依 kind 解析原片/成片/图片，只验证活动来源；原片缺失时 final/image 可保存。有效秒数必须非负且不越界，UI 限制范围，后台/真实截帧仍复核；不得静默夹成另一帧。Python 保留旧 cover() 调用，增加可选图片底图入口，视频仍走 FFmpeg；EXIF 修正后共用 Pillow 裁切/绘制。

新 JPG/JSON 和本次新图片/配置副本组成一次保存结果。任一阶段失败或取消：旧 JPG/JSON、旧有效副本、成片及其他平台保持；清理仅本次拥有且未提交的新文件，不扫描历史素材。已存在的 JPG/JSON 双文件回滚继续覆盖提交重命名失败。单平台重试只做封面，不调用 TTS/媒体生成。

## 4. 固定目录与三个导出契约

```js
studio.getExportDirectory()                 // {directory}
studio.selectExportDirectory()              // {directory}|{cancelled:true}|{error}
studio.saveExportDirectory({directory})     // {ok:true,directory}|{error}
```

- selectExportDirectory 只选择，不写 export-directory.json。设置对话框维护草稿；保存按钮才原子写默认；directory='' 代表明确清空。取消设置或选目录不改默认。保存非空目录须校验绝对路径、真实目录及可写；只清理自身探测文件。
- 三个现有外部入口保留，统一增加 options；不新造第四个外部导出 API：

```js
const options = {directoryMode: 'default' | 'choose'}; // 缺省 default
studio.exportDeliverables(options);                 // 整包：视频+已有封面+按快照口播稿
studio.exportAll(options);                          // 全部已保存封面
studio.exportPlatform(platform, 'cover', options); // 当前已保存封面
```

内部共享请求为 `{kind:'bundle'|'covers'|'cover', platform?, directoryMode}`；includeScript 从任务 settings.exportScript 读取，不由 renderer 任意路径或当前草稿决定。返回统一：

```js
// 完成全部请求清单才成功；platforms 沿用现有中文平台名数组
{ok:true, kind, folder, directory, platforms, files, openError:''}
// files 为实际导出文件名；folder 是本次独有输出子目录；directory 是选定父目录
{cancelled:true}
{error, code?, retryable?:true, folder?:string}
```

- 默认已设、存在且可写就用；默认为空/失效/不可写或 directoryMode=choose 才弹目录框。临时选择绝不持久化为默认。目录选择取消在建立交付目录/复制前结束，不打开文件夹、不更新导出成功状态。
- 三种入口都经过 busy 门禁、同一任务锁、真实路径及当前任务内部目录拒绝、独有目录名、COPYFILE_EXCL；来源文件限制为本任务现存受控产物。单封面也用目录策略和独有输出目录，移除原独立 save-file 策略。
- bundle 要求有效成片；covers 要求至少一个已有封面；cover 要求指定平台已有封面。部分封面失败不妨碍 bundle 导出视频与其他已保存封面，返回实际 platforms/files。
- bundle 文件名沿用 `成片.mp4`、`<中文平台>-封面.jpg`，启用 exportScript 时另含 `口播稿.txt`；covers/cover 仅复制相应 JPG。目标已有内容不得覆盖。
- 默认预检不能代替真实复制结果。实际权限/空间/目录变化失败明确返回失败和可重选状态，用户点“另选目录”以 directoryMode=choose 重试；不死循环自动弹框、不记成功。失败可清理本调用新建的专属未完成目录，不能清理既存目录；清理失败须返回残留 folder。
- 文件复制完成而 shell.openPath 失败仍 ok:true，以 openError 单独反馈。成功标记绑定任务及实际已保存产物，不能要求本次 directory 等于默认设置。

## 5. 前端行为边界

- 按已确认稿接发布设置、成品共享播放器/三平台 Tab/居中封面、成片编辑及最小设置模态；成品顶部彻底移除目录设置条。复用阶段1/2外壳与 V12 token，不整体改设计。
- 进入编辑从已保存平台行建立完整独立草稿；播放器使用本任务成片，但来源标签不隐式切 final。点击“使用当前画面”才取播放器当前秒数写 final_seconds 和 kind=final；original_seconds 保留。
- 生成前只有 original/image，选图取消保持原选择。真实轻量样式预览跟随当前来源及对应秒数/图片，标识为未保存预览；最终 JPG 始终后台制作，不必为预览新增正式渲染服务。
- dirty 覆盖标题、样式、两个秒数、来源/图片身份及样式素材。切平台/返回/取消/导航/去设置遵循“放弃调整/继续编辑”确认，放弃恢复完整已保存草稿和素材；设置模态取消回原页面。保存失败保留可重试草稿；保存成功再清 dirty。各平台互不污染。
- 对损坏/未来来源显示当前平台不可编辑原因及已有封面，其他平台和已生成视频仍可查看/导出。切换任务或生成过程迟到回复不能污染新上下文。
- 本轮保留的音乐入口仍遵守 H5：无可编辑倍速控件，新配置1x，旧非1x值只读兼容；不扩建音乐功能。

## 6. 写入分工

正式计划规定 App.vue、main.cjs、preload.cjs、任务模型由主控唯一管理。可并行准备独立模块，但共享文件只有一个写入所有者：

| 范围 | 建议所有者 | 可并行部分/约束 |
| --- | --- | --- |
| `App.vue`、`main.cjs`、`preload.cjs`、`task-service.cjs` 及集成 | 主控 | 唯一写入；负责把已固定接口接入现有状态/锁，避免两人同改。 |
| 新的小型封面来源规范化模块、新导出服务及其独立 Node 用例；`platform_assets.py` 与相关 Python 用例 | 后端实施角色 | 按本契约独立实现，向主控给出导出函数及接入片段；不直接改上述共享文件。 |
| 独立发布/成品/编辑局部组件、阶段3 CSS、最小设置组件与 `StudioSidebar.vue` | 前端实施角色（如确有必要） | 先约定组件输入/事件；不得写 App.vue、全局 token 或阶段1/2组件。也可由主控直接完成，避免为并行而拆过多组件。 |
| 独立审查、独立操作测试 | 后续独立角色 | 只读正式源码，证据/测试文件各有所有者。 |

主控可以改由自己完成某独立范围；实际分工在 execution 中登记，一旦指派即不并发覆盖。不修改共享技能/设计资产；不安装依赖、调用付费服务、提交/合并/推送。

## 7. 必须通过的验证与回滚

1. **来源实值**：用原片/成片画面及时间明显不同的合成媒体、显著异色上传图，真实 FFmpeg/Pillow 输出三平台尺寸；以像素/可见标记证明非零原片秒数、final 秒数和图片分别生效，不仅断言参数。
2. **快照**：上传后删外部图，重开仍显示/保存；从旧任务再生成，图片复制到新任务并独立可用。删测试原片后 final 选帧保存成功且不触发 TTS。
3. **兼容与拒写**：无新字段仍按原片 frame_seconds，读取字节不变，未知旧字段保留；坏 JSON、非法/未来来源、伪造生成前 final、路径/令牌越权写前拒绝，旧 JPG/JSON 不变。
4. **事务与草稿**：三平台独立改源/时间/样式；取消/离开恢复；保存返回规范行；一平台后台失败、取消和提交重命名失败保留视频及其他/旧封面、草稿仍 dirty；单平台重试不重新生成媒体。覆盖锁竞争和迟到返回。
5. **目录闭环**：设置选后取消、保存、清空、重开；默认 A、本次 B 仍默认 A；未设/失效/不可写/另选/取消覆盖三个入口。取消无交付目录/配置变化/成功标记；真实失效路径加受控权限错误注入，明确注入不等于 Windows ACL 实测。
6. **真实交付**：三个入口 files 与实际目录相同；MP4/JPG/TXT 与任务文件哈希一致；exportScript 开关/旧缺省、重名不覆盖、任务内部目录拒绝、复制中途失败清理及 openError 区分。
7. **实际桌面**：生产构建，自身隐藏静音隔离 Electron 运行，受控任务/媒体；1536×900、最小外窗840×650（记录实际内容区）、125%/150%缩放，截图与实际交互核对。六项日志逐条留证；无用户窗口控制、真实库写入、外部网络或遗留测试进程。已有模拟补图不能代替。
8. 运行与改动相适应的 Node/Python、既有 job/template/素材兼容回归及构建；按实际命令/计数记录，不泛称所有历史测试已重跑。

重要失败即不得标完成：来源坐标漂移、未来/坏记录被覆盖、取消污染默认/保存基线、导出部分失败假成功、任务/其他平台损坏、界面主要操作不可达。先修复并重跑相关用例，再进入独立审查和独立实测；最终交用户阶段3验收。

回滚仅撤回本轮生产改动/隔离测试产物，不覆盖既有设计与用户文档，不批量迁移/删除任务。旧版可显示/导出已保存 JPG，但不能保证正确重绘新 final/image 来源；退回旧版前保留新来源样本及其任务事实。阶段4归档与设置扩展、阶段5/6分段/TTS缓存/时间线/转场/分辨率扩展、真实厂商、CLI、安装打包均保持未启动。当前无需追加用户确认；阶段3完成后仍按既有流程交付验收，不自行合并或进入下一阶段。
