# UI-04 归档与设置独立裁决

2026-12-02。裁决范围为 UI-04-01/02/03。已核对分支 `feat/ui-stage4-archive-settings`、HEAD 与 main 均为 `77ca7173ae3235397cd640d8bbedb014936d4ff9`。依据为[正式计划](../development-plan.md)、[用户实施授权及末尾三条补充](ui-stage4-brief.md)、[已确认设计](../../design/stage4-design-draft1.md)、[独立分析 A](ui-stage4-analysis-a.md) 和[独立分析 B](ui-stage4-analysis-b.md)。本角色未参与双分析及业务实施。

**裁决通过，阶段四可实施。** 落盘保存历史根登记，按登记根重建内存任务索引。新任务唯一记录为版本化 `meta.json`。同根暂存目录通过完整校验后改名为正式任务目录。归档前失败或取消只清理本次准备的副本。后台作业完成只返回其结果，是否进入成品页由接收结果的查看会话决定。

## 核查与取舍

| 可复核的事实 | 实施决定 |
| --- | --- |
| `src/app/desktop/main.cjs` 初始化时固定任务根，列表只读该根，启动完成后直接修改 lastFolder、平台草稿、素材及图片授权。load-task 改同一组字段。导出以 lastFolder 为参数。 | 定位与版本判断集中到 Repository。查看其他任务使用按 ID 的无副作用读入口。去掉作业结算对前台状态的隐式赋值。 |
| `desktop/core/task-service.cjs` 创建正式 ID 目录后才取锁、落稿件和快照，媒体传入 request.sourceVideo。asset-integrity 的 hashFile 整文件 readFile。A/B 隔离探针均复现缺失素材留下 failed 任务，后台仍读外部视频。 | 归档提交和媒体开始设在清晰的两个时点。大文件的复制与源/目标哈希均限定块大小。 |
| A 的 probe-result.json 中模拟回收回调成功返回，原目录仍在，旧实现却返回 ok。B 的含 version/schemaVersion=999 样本仍能保存平台和回收。A 的嵌套 coverStyle 哨兵进入任务记录。已对照 task-safety、cover-source 和保存平台源码。 | 删除验证实际路径消失。所有任务内写入在同一版本能力闸门之后。新记录配置逐层白名单构造。 |
| 已独立读取主控的阶段三 golden 清单并重新核对 12/12 个文件 SHA-256。原记录、final、报告、配音、字幕及三平台文件均在。主控 20 项基线和 A/B 探针属于已有执行记录。 | 复制 golden 到隔离根再验旧记录，保留原始样本。本裁决未运行阶段四实现、Windows 回收或界面测试。 |

探针原始输出分别在 `src/app/tests/.cache/stage4-analysis-a/probe-result.json`、`stage4-analysis-b/probe-result.json`（同级目录）。golden 清单位于 `src/app/tests/.cache/stage2/ui/99e11935-6016-4501-bb40-63a7c19b25a5/stage3-legacy-golden.json`。文件名有歧义时，以仓库实际 `src/app/desktop/` 为源码根。

A/B 对隐藏暂存、单一任务记录、外部源保全及旧目录兼容意见一致。对每任务索引选择 B 的最小方案。计划要求可追溯任务实际根及索引失效重建；登记根直接扫描恰能生成 `id → {root,folder}`，可处理人工复制或目录消失。没有离线磁盘逐任务清单的交付要求、规模数据或查询延迟证据支持 A 的额外持久缓存。选择 B 的代价是冷启动需读取各根，离线根只能报其路径及不可用原因。设置文件整体遗失时只能从已知位置恢复。现阶段没有引入数据库、Worker、双写 task.json 或迁移旧目录的必要依据。

## Node 模块及唯一写入边界

下列是实施分工的接口。同名工厂均为 CJS 导出。能力/记录/路径对象为主进程内部结构，preload 只公开显示数据及任务 ID。旧调用签名若用于回归，可保留薄适配；每个适配最终委托同一入口。

| 文件、唯一职责 | 接口及结果 |
| --- | --- |
| `desktop/core/workspace-settings.cjs` 负责 `userData/studio-settings.json` | `createWorkspaceSettings({userDataDir,defaultArchiveRoot,io?})` 返回 `read()`、`save({archiveRoot?,exportDirectory?})`。read 返回 `{schemaVersion:1,archiveRoot,exportDirectory,knownArchiveRoots}`。save 是字段补丁，返回同一完整结构。UI 点整页保存传两个字段，旧导出入口只传 exportDirectory。两个字段都先验证，成功才原子替换。目录选择只返回本次选择。|
| `desktop/core/task-repository.cjs` 负责实际根定位、任务级锁、记录版本、所有主记录写入 | `createTaskRepository({settings,userDataDir,io?})` 返回 `list() → {items,warnings}`、`locate(id) → TaskEntry`、`lockTask(id) → async release()`、`assertCapability(entry,action)`、`writeInitial(stageFolder,record)`、`updateCurrent(id,patch)`。后两个只供持有该 ID 锁的内部调用，序列化与原子替换 meta 共用一处；updateCurrent 写前重新按 ID 读取并校验。接口不重复取得同一把锁。task-safety 只校验目录树及回收，不能自行解析另一份记录。 |
| `desktop/core/archive-service.cjs` 独占创建/清理暂存、流式复制、提交目录 | `createArchiveService({repository,io?})` 提供 `prepareAndCommit({id,jobId,root,files,script,buildRecord},{signal,onProgress}) → {id,root,folder,record}`。调用者先取任务锁。每个 files 条目为 `{role,source,relative,expectedSha256?}`，由主进程授权输入和已知角色生成。buildRecord 用实测 `{role,relative,name,size,sha256}` 构成记录，通过 repository.writeInitial 写入暂存。清理若需重试，`retryCleanup(jobId)` 只接受能与本地拥有的暂存对应的操作标识。 |
| 现有 task-service、export-service、main | task-service 负责单任务状态编排和已提交后的媒体/平台产物。媒体/封面参数由已定位记录还原，配置以创建时冻结值为准。export-service 负责导出到所选的任务外目录，默认位置读写委托 settings，任务 ID 定位委托 repository，保留既有唯一文件命名/失败清理。main 负责对话框、系统回收、URL 授权、作业及查看会话。归档层无 Python 调用、主进程无第二套 JSON 写入。 |

**设置细节。** 首次无设置文件时使用原 Documents 默认任务根，并兼容读取 `export-directory.json` 的 path。默认空库允许在首次新建时建立应用原默认目录；先前已登记而缺失或离线的用户根应报错，不能自动换根或重建。导出目录允许空。首次成功保存后只更新新文件，旧文件保留供旧版读取。根登记以规范化绝对路径去重，保留内建旧根和历次默认根。打开/选择和保存时校验链接、解析后归属，保存时使用受控独占写探针并清理。新根不可设在一个合法归档任务内，避免父任务回收带走另一任务。首次默认空库与离线旧根使用不同诊断。

同一 userData 可有多个实例，现有素材库已有目录锁，见 `desktop/material-library.cjs`。settings 保存复用此种短时互斥方式，在锁内重读、合并 knownArchiveRoots、校验并原子写临时文件再 rename。清空导出字段不可回滚另一实例新增的根；设置文件坏或有未知高版本时返回明确错误并保留原文件。

**定位及记录。** `TaskEntry = {id,root,folder,kind,schemaVersion,data,capabilities}`。kind 为 `current|legacy|future|corrupt|conflict`；capabilities 为 `{view,edit,export,delete,openFolder}`。只扫描已登记根的合法 ID 直接子目录。产物引用逐级验证普通目录/文件、realpath 在任务内；列表项只含 `{id,name,created,status,kind,capabilities,warning?}`，根不可用写入 `warnings:[{code,root,message}]`。跨根同 ID 合并成一条冲突诊断、禁用按 ID 定位的操作；不可把同 ID 正常列表项依次覆盖。坏条目显示诊断。缓存失效、根值更新、目录更改、删除后能重扫，读取、打开、导出、变更均使用实际 root。尤其在删除/更新前按当前已登记根复查冲突与路径归属。

新任务 `meta.json` 使用 `format:"studio-task", schemaVersion:1`，至少含 id、name、created、status、settings、templateRef、assets、assetHashes、source、产物相对引用和实际已有报告/封面状态。source 为 `{relative,name,size,sha256}`，各活跃快照引用使用归档内相对路径，根无关、与暂存目录名无关。展示及兼容字段 inputVideo/inputMusic 可在内存派生。稿件、原片、音乐、字体、图片、封面上传图均应用用户确认的布局，媒体及封面使用正式归档原片。仅保留公开模板标识与已知设置；coverStyle、subtitleMaskStyle、tts、coverSource.snapshot、report 等逐层提取已知字段。图片 token、媒体 URL、任意嵌套字段、凭据不随新任务写入。保留既有平台编辑数据及实际产物；从别的任务重制时产生自己的副本。

只有无版本、合法 id 且核心字段可识别的旧 `task.json` 走 legacy 适配。可缺少源视频或可选历史字段，可读现有 final、导出实际存在的产物，打开时主记录字节保持原样。旧任务已有平台编辑按旧布局受锁保护，重新生成创建新任务。出现显式未知高版本（含旧文件中的 version/schemaVersion）、未来 meta 时只显示/导出安全验证的已知固定产物，不允许写入平台目录、保存快照或回收。meta 存在即优先判断；损坏、ID 不符、矛盾的双记录不能回退到另一文件授权写入。双记录并存时保守只读诊断。无法判明的版本、字段类型、解析错误归 corrupt。没有可信归属时只展示诊断。

## 复制、取消和恢复

1. start 同步占住单作业位，分配 jobId、taskId，保留完整 promise（含授权解析和清理）供退出等待。冻结草稿、已授权来源、预期哈希、开工归档根。选中临时图片若仍由草稿会话拥有，复制/校验前需保持其生命周期。切换页只改变显示，不能删掉正在复制的输入。
2. 在捕获根下独占创建非法任务 ID 名称的暂存目录，写入能核对 root、id、jobId 与所有权的标记；专属目录创建后标记写失败也由本调用负责清理。锁取不到、目标已存在或有同 ID 冲突则不覆盖。启动/重试清理必须能区分仍活跃的其他进程，仅凭目录名或 PID 不足以接管；无法证明陈旧时报告残留并保留目录。打标、读回和清理不扫描任意用户磁盘。
3. 按已冻结清单和实际输入大小计算总字节。限定块异步 read/write 或等价有背压方案，逐次处理短写，按成功写入字节累计。按块检查 AbortSignal，分段更新源摘要，流式回读目标比较 size/hash/预期哈希。比较复制前后源句柄状态，源被替换或明显改写须失败。临时文件一律独占创建。复制阶段100%并不等于提交成功，校验阶段仍可取消。
4. 完整写稿件、初始 meta 与必要文件后，最后一次检查 signal，进入同根 rename。**请求已提交给 OS 时进入极短的 committing，UI 标记正在提交，不再承诺取消归档成功。** rename 成功标为 committed；若此时已收到取消，直接进入已提交任务的制作取消路径，未启动的媒体不启动。rename 抛错按磁盘事实判定后清理本调用暂存；不得按 ID 猜测、删除碰巧存在的正式目录。被占用目标拒绝覆盖。普通首页只枚举正式目录。
5. 提交前失败/取消先关句柄，再对本次拥有、经根与目录 realpath/lstat 检查的暂存清理，核实目录已消失后结算；首页与正式目录不产生任务。清理失败返回 `ARCHIVE_CLEANUP_FAILED`、可重试信息和受控残留位置，保留归属线索。只有根可访问且确实 ENOENT 才认定消失。提交后的失败/取消走既有 failed/cancelled 逻辑，成片已成功但某平台失败保留成片及现有封面。媒体生成开始前必须确认 commit。归档写 JSON 之外的初始素材、生成产物、导出文件分别由上述各职责写；不接受 renderer 传入的删除路径。

## 非模态会话与 IPC

继续单生成。主进程 ActiveJob 持有 `{jobId,taskId,root,controller,promise,snapshot}`；UI 持有 `{page,viewRevision,viewTaskId}` 与现有制作草稿，打开其他任务只读视图可使用独立的轻量组件/状态。继续沿用原 selectedVideo 等作为可编辑单段草稿，不在本阶段建设阶段五工程会话。禁止作业完成处理直接设置 lastFolder、selectedVideo、素材哈希、platformDrafts、coverContext，或清全局图片 token。后台完成只通知结果，仍在原制作/发布页且启动 revision 一致才显式按 ID 激活新成品；处于设置或已查看 B 时只刷新首页和反馈，B 的素材、标题、预览、导出对象和未保存设置均保持。首页→B→C 连续查看也按 viewRevision 丢弃迟到结果，检查包括异步平台读取和图片加载的返回点。

| 通道及参数 | 返回或事件含义 |
| --- | --- |
| `get-workspace-settings()`、`select-workspace-directory({field})`、`save-workspace-settings({archiveRoot,exportDirectory})` | get/save 成功返回 `{ok:true,archiveRoot,exportDirectory}`，可附 `fieldErrors` 标识已失效目录；失败 `{error,code,field?}`。field 为 archiveRoot / exportDirectory。选择仅返回 `{directory}` 或 `{cancelled:true}`。现有默认导出 IPC 保留返回形状、委托同一设置服务。 |
| `start-job(job)`、`get-active-job()`、`cancel-job({jobId})` | start 保留现有长请求，成功保留阶段三结果加 `{jobId,id}`。失败返回 `{error,code,cancelled,jobId,id?,committed,residue?}`。使用本次冻结模板值。首个进度事件尽早公布 jobId，get-active-job 返回 `{active:null|snapshot}`。取消核对调用者及当前 jobId；返回 `{accepted:boolean,jobId}`，直到 start 的清理完成才解锁。 |
| `archive-progress` | 主进程推送 `{jobId,taskId,phase,copiedBytes,totalBytes,currentFile,message?}`，phase 为 preparing/copying/verifying/committing/rendering/cancelling/cleaning。copiedBytes/totalBytes 以整数表示，准备中未取得总量可为 0，不展示已完成。按真实写入进度节流，阶段变更/末条立即发。订阅返回 unsubscribe，检查 sender 仍有效。媒体文本进度保留原 `progress` 字符串通道，投递前核对当前作业，组件只将其用于活动作业反馈。 |
| `list-tasks()`、`inspect-task(id)`、`load-task(id)` | list 返回上述 items/warnings。inspect 返回 `{id,kind,capabilities,name,status,script,result,platforms,warning?}` 的只读视图，授权媒体 URL 仅用于展示，不激活选图 token 或写 draft。无成片也能按实际状态查看。load-task 仍为明确激活可编辑草稿入口，忙碌时拒绝。future/仅查看入口绝不走旧的恢复编辑和初始化默认配置逻辑。 |
| `open-folder(id)`、`delete-task(id)`、任务平台读写/导出 | 打开/删除只接 ID，成功 `{ok:true,id}`，失败 `{error,code,retryable}`。打开检查 shell.openPath 返回的错误文本。按 id 获取任务的 load-platforms、save-platform、平台素材选择/恢复及各类导出必须绑定明确 id（例如已存在 options 加 taskId）；导出返回既有结构。旧无 id 的薄适配仅在已有明确激活的编辑会话可用，不能被后台作业覆盖；新查看页一律显式传 id。 |

复制中允许浏览首页、设置及其他任务；同一活动任务的查看/删除、重复生成继续禁止。查看 B 只读即可，相关编辑按钮按能力禁用。重试失败/取消留在临时作业反馈，保持草稿，重试重新捕获最新设置。负责渲染的保存/回收/导出共享目标 ID 锁；如需删除正在被复制引用的另一归档，应在复制阶段禁止删除它，或保守在复制中暂缓删除，待复制完成可安全重试。无强制并行删除需求。首页或设置的离开确认遵循设计表。

## 删除与验收

回收单个任务的顺序为定位实际根 → 取任务锁 → 锁内重新定位、核对实际目录身份、版本、状态及忙碌 → 沿用 task-safety 的非链接、直接子目录、全树异常文件检查 → await shell.trashItem(checked.folder) → 复查原父目录仍可访问并且原目标已 ENOENT → 更新内存索引及只属于该 ID 的前台/预览引用。回收接口返回但目录仍在时返回可重试错误、保留卡片。系统报错且目录消失、父根离线或路径被替换时返回结果待核实并刷新，不能宣称已回收或清理已完成。只有操作系统回收确认且核对成功才移除卡片。删除确认写明“仅清理任务归档目录内的副本，不影响原位置原始素材”，列出归档内容，说明任务目录内部手动放入的文件也会随目录回收，外部导出与共享素材保留。

| 实施后必须验证 | 可交付证据 |
| --- | --- |
| 保存两个目录、取消选择、无效位置、空导出，以及设置锁内合并 | 重启后的设置、失败前后配置字节、无探针残留；旧导出弹窗/手工选目录回归。 |
| A 根旧任务、A 根新任务、改 B 后的新任务及复制中改根；损坏/未来/重复 ID/根离线 | 重启后列表、原根查看/导出/打开/删除；离线诊断明确，其他位置可用。复制 golden 验证旧记录哈希；未来/坏记录禁写，允许安全查看/导出的样本操作后全树哈希不变。 |
| 大文件真实复制及校验；取消、权限/空间/改名失败 | 真实非稀疏大文件（目标至少 1 GiB，容量不足如实注明规模），中间多条严格增长字节、源/目标 SHA-256、峰值内存与响应采样；复制或校验中取消、ENOSPC/EACCES 等窄注入，有明确来源标注。提交前 runner 调用为零、受控临时与正式目录均无坏任务，重试可成功。故意清理失败显示残留，解除故障后重试清净；提交瞬间取消另验。 |
| 实际生成、封面与任务独立性 | 真媒体、离线配音，记录树、ffprobe、真实 runner 输入和来源/外部文件前后摘要，移除隔离外源后可重开/导出。新记录及平台快照无嵌套哨兵/临时 token；仅提交后媒体失败/取消保留历史语义，单平台失败不抹成片。 |
| 非模态及删除 | 隔离 Electron 中 A 复制→看 B、进设置改草稿→A 完成/取消，验证 B 的展示/导出文件与设置草稿、迟到事件及目标锁；实测页面、进度、取消、错误、删除确认截图及最小窗/缩放。回收函数假成功、拒绝、路径异常、忙碌均应拒绝假报。用隔离任务实调 Windows 回收并查原路径，条件允许核对回收站项；记录替身和真实系统证据的区别。 |

回滚边界是阶段三 `77ca717`。若复制/删除出现越界、未完成归档可见、未来任务被写、A 完成覆盖 B 或旧任务不能按原根读取，暂停交付并修复，保留隔离数据用于复现。代码回退只涉及本阶段变更，保留原配置、历史记录与所有已提交归档。阶段三程序无法发现仅 meta 的新任务和自定义根，恢复阶段四程序可继续访问；不从 Git 操作恢复系统回收站内容。真未知包括真实用户旧文件的全部形态、不可访问根内的离线清单、系统异常中断/外部进程同时改路径时能否恢复；不得以假样本、可重建缓存或一般 Promise 返回值替代实证。本阶段已获实施授权；阶段四验收、合并、阶段五另按用户决定。
