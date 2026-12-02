# 阶段四后台核心交接

2026-12-02。工作树为项目现有 `feat/ui-stage4-archive-settings`，本地基线 `77ca717`。实现依据为[阶段四裁决](ui-stage4-decision.md)。核心开发与测试已完成，集成、独立审查及用户验收由主控继续。

## 交付接口

| 模块 | 调用与行为 |
| --- | --- |
| workspace-settings | `createWorkspaceSettings({userDataDir,defaultArchiveRoot,io?})`。read/save 返回完整设置。save 接受字段补丁，跨实例在目录锁内重读、合并和原子替换。inspect 返回设置、`fieldErrors` 和 `rootStates:[{root,state,message?}]`，state 为 available / uninitialized / unavailable。validateDirectory(directory,field) 只校验候选位置。ensureArchiveRoot(root) 检查本次作业捕获的已登记位置。 |
| task-repository | `createTaskRepository({settings,userDataDir,io?})`。list 返回 items、warnings，locate(id) 返回 entry；assertCapability、safeFile(entry,relative)、assertAvailableId、lockTask、writeInitial、updateCurrent、forget。所有主记录判断均经过此处。writeInitial 与 updateCurrent 需要同一实例已取得对应任务锁。每次按 ID 跨已登记根复核，列表重建内存索引。 |
| archive-service | `createArchiveService({repository,io?})`。prepareAndCommit 接受 id、jobId、root、files、script、buildRecord，第二参数为 signal、onProgress。使用 512 KiB 复用缓冲区，按成功写入字节计数，回读副本后比较大小和 SHA-256。同根改名前检查取消。发给系统的改名完成后，取消进入媒体取消路径。retryCleanup(jobId) 仅重试本进程识别并持有目录归属的残留。 |
| task-service | `createTaskService({settings,repository,archiveService?,userDataDir,runtime,runner?})`，兼容旧 taskRoot 构造。runTask(input,{root?,jobId?,taskId?,signal?,onArchiveProgress?,onProgress?})。归档事件与媒体文本回调独立。后台使用正式归档中的原片、音乐与图片；平台已保存的封面和编辑数据相对引用记录到 artifacts.covers。savePlatform、lockTask、retryCleanup 同时供主控使用。 |
| export-service / task-safety | `createExportService({settings,repository,userDataDir,chooseDirectory,openFolder?,io?})`；exportArtifacts({taskId,kind,platform?,directoryMode?})。旧默认导出接口共用设置存储。`trashTask(repository,id,trash)` 自行取得任务锁，复核目录、版本及状态，调用系统回收并核实原根仍可访问、目标已消失，返回 {ok:true,id}。 |

新任务仅使用 `meta.json` 作主记录，源、产物和素材引用为相对路径。内存为既有调用派生 inputVideo、inputMusic。已知旧版本记录含历史 interrupted 状态可读。重复 ID、双记录、损坏条目均有诊断，较新版本只公开已校验的固定产物。设置保存首次兼容原 export-directory.json，并持久登记内建旧根和历史根。

## 实测

运行目录为项目 `src/app`。TEMP、TMP 均指向项目的 `tests/.cache/stage4-core-tmp`。golden 参数是原阶段三隔离样本清单。下列命令可在该目录重跑。

```powershell
$env:TEMP = Join-Path (Get-Location) 'tests/.cache/stage4-core-tmp'
$env:TMP = $env:TEMP
New-Item -ItemType Directory -Force -Path $env:TEMP | Out-Null
$env:STUDIO_STAGE3_GOLDEN = Join-Path (Get-Location) 'tests/.cache/stage2/ui/99e11935-6016-4501-bb40-63a7c19b25a5/stage3-legacy-golden.json'
node --test tests/task-service.test.cjs tests/cover-stage3.test.cjs tests/export-stage3.test.cjs tests/asset-integrity.test.cjs tests/task-safety.test.cjs tests/archive-stage4.test.cjs
$env:STUDIO_STAGE4_LARGE = '1'
node --test --test-name-pattern='有界异步复制' tests/archive-stage4.test.cjs
```

- 核心六个文件共 **38/38 通过**。普通沙箱创建 Windows junction 时得到 EPERM；在相同隔离目录提升运行，真实 junction 的根目录与子目录两种拒绝路径均通过。修正测试夹具并发递归创建同一父目录可能触发的 Windows EPERM 后，最终补充的原始类型校验亦通过其余 **35/35** 沙箱回归。
- 两次非稀疏 **1 GiB** 实测均从零写入随机内容块，每块改动计数，显式 sync，并核对写入时、归档副本、最终再次读取外源三份 SHA-256。最后一次摘要为 `38bf7d9b69562ab50e8f9d6129651c0295eb7d89f6495fc489df4b0992af1b57`，23 个不同复制字节进度。10 ms 心跳采样得到 292 次，最大间隔 21.1 ms。RSS 从 69,099,520 B 到峰值 76,709,888 B，增加 7,610,368 B。首次实测 57 个不同进度、最大心跳间隔 25.3 ms、RSS 增量 7,372,800 B。数值为本机独立 Node 进程采样。
- 潜在故障在窄 I/O 入口注入。实际短写、部分写入后 ENOSPC、复制中源变化、复制后 hash 不符、标记失败、改名拒绝、改名已发生但响应错误、清理拒绝后受控重试均通过。复制写入一个真实块后取消和校验中取消均不留可列任务；开始改名时取消保留正式记录为 cancelled，媒体 runner 调用次数为零。
- 真实设置文件验证字段补丁并发合并、校验失败前后字节相同、坏/未来设置保留、旧导出目录兼容、首次空库与已用默认根离线的不同反馈。复制中改默认根，当前任务在原根提交，下一次捕获新根。跨根重复编号、离线根、双记录和旧文件带高版本都经过读写/导出/回收能力测试。
- 只读读取阶段三 golden 清单，将任务复制到测试目录后定位并导出成片、三张封面及口播稿。导出后，原样本和隔离副本的 **12/12 文件**与清单 SHA-256 全部一致。用受控 runner 验证新任务的媒体与三平台全部收到同一正式原片副本，删除测试外源后三个平台仍成功。嵌套配置、报表流和平台后端额外字段哨兵均未进入新快照。
- 回收对假成功、权限拒绝、目标被替换及忙碌均给出错误。实际将隔离目录 rename 到模拟回收目录后核对原位消失、归档仍在模拟回收目录、外源与独立导出保留。此用例检验文件系统结果，Windows 系统回收站与 Electron 界面由独立集成实测另记。

## 恢复与范围

若进程重启，未知进程遗留的临时归档会在对应根产生提示，保留原目录供核查。用户数据目录的设置与按 ID 锁供同一用户的多个应用实例共用。离线根的明细须待该根恢复才能重新枚举。媒体实调、系统回收和非模态 UI 的结论须结合本阶段独立测试报告。

本次变更限于任务分配的 Node 核心、对应 Node 测试及本记录。恢复阶段三程序的代码基线为 `77ca717`，需保留数据目录、新版设置、已提交归档和外部导出。阶段三程序只能识别其原目录及旧主记录格式。
