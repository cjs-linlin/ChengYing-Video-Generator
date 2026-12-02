# 阶段四独立代码审查与复审

日期：2026-12-02。角色：`stage4_review`，未参与双分析、裁决、后台及界面实现；未修改生产代码和测试，未控制电脑。审查依据为项目与工作空间 AGENTS、[任务说明](ui-stage4-brief.md)、[裁决](ui-stage4-decision.md)、[核心交接](ui-stage4-core.md)，采用软件开发 Skill 的代码审查规则。

分支为 `feat/ui-stage4-archive-settings`；HEAD/main 基准为 `77ca7173ae3235397cd640d8bbedb014936d4ff9`。实际对象为该基准之后的未提交阶段四差异与新增文件，不能将 HEAD 当作已交付阶段四版本。首次审查时 App 接线尚在进行，最终检查在主控通知生产文件冻结后执行。

**代码复审完成：以下两项可证问题均已由开发者修复，并经过本角色独立复验；当前未发现未关闭的 P1/P2 问题。此结论不替代独立 Electron 操作测试、用户验收或合并授权。** 阶段五、提交、合并和推送均不在本次范围。

## 发现与关闭证据

| 发现 | 用户影响与级别 | 位置、证据及复审结果 | 状态 |
| --- | --- | --- | --- |
| 退出未等待回收、清理重试及设置保存等新增磁盘操作 | **P1，阻断**。原实现仅等待生成、平台及已有 ownedWork；回收持有任务目录锁时正常关闭程序可中断 finally，造成残留锁及后续操作持续忙碌。设置保存也可能中断持久锁与临时文件收尾。 | 初审 `desktop/main.cjs` 原 710–716、761–777、926–933 和退出分支。修复后由 59–65 行 `handleOwned` 同步登记完整父 Promise，退出时拒绝新请求；回收、清理和设置入口委托此包装。78–82、967–975 行等待结算。独立 Node Electron 替身分别阻塞保存和回收，确认 before-quit preventDefault、门闩释放前 quit 为 0、结算后为 1、新请求为 APP_QUITTING；另独立运行 `tests/quit-stage4.test.cjs` **1/1 通过**，覆盖真实设置临时写入、真实任务锁与受控回收，两者都结算且锁清空后才退出。 | 已关闭 |
| 缺少可选 report 的合法旧任务，首页打开不显示实际已有成片 | **P2，阻断兼容验收**。Repository 正常识别 legacy 并授予查看能力，但空闲时 App 直接 loadTask；旧条件额外要求 data.report，返回 result:null，页面退到制作而不能看已有 final。此条件为旧逻辑遗留，本阶段兼容要求需要补齐。 | `desktop/main.cjs:812`，调用方 `src/App.vue:528–558`。独立隔离 IPC 探针在修复前得到 `{kind:"legacy",inspectHasVideo:true,loadResult:null,error:null}`。修复后仅以 completed 与安全 final 判定，report 缺省 `{}`。同类隔离探针确认 loadTask 有 video、report 为 `{}`、原 task.json 字节不变。探针 final 仅为分支夹具，不冒称完成视频解码。 | 已关闭 |

独立测试发现的“未来任务提示须明确只读”由主控调整在 `src/settings/TaskReadOnlyView.vue:31`；本角色复查后确认该 kind 的专属说明不会被普通 warning 覆盖，编辑入口仍由能力限制。它不是本角色最初提出的问题。

## 已核查的业务边界

- **原片保全与归档收尾**：归档服务只打开源进行读取，目标为本次独占暂存目录；512 KiB 块复制处理短写，按写入字节计数，源前后事实和副本 size/hash 都核查。稿件与初始 meta 写完后才提交目录，媒体参数使用正式归档原片。提交前失败/取消走本次目录身份与所有权清理；清理失败保留本进程 jobId 的受控重试线索。提交瞬间取消与媒体取消保留已提交任务的既有语义。
- **位置与能力**：设置补丁在锁内重读并合并已登记根；任务每次按登记根定位，根变化只影响新任务。重复 ID、双主记录和坏记录不能获得修改、回收能力；显式高版本不会进入 legacy，future 只保留固定安全产物的查看/导出能力。主进程、导出和回收委托同一 Repository，并对文件逐级做普通类型与实际路径核查。
- **删除**：按 ID 定位后取锁，锁内复查位置、版本、运行状态、身份及目录树；await 系统回收后核对原根仍可访问、目标 ENOENT。假成功、拒绝、根失联或路径替换不宣称回收完成。UI 确认写明仅清理归档内副本，并说明手动放入归档内的文件也会随目录回收，外部原片、共享素材和独立导出保留。
- **前台会话**：作业完成处理不再隐式改 lastFolder、selectedVideo、平台草稿和选图会话。App 使用查看代次、明确 taskId 与只读查看状态；当前仍在原启动页且代次未变才激活新结果。设置草稿与归档反馈独立，首页坏数据能力按钮受限。preload 事件订阅返回解绑函数，卸载时调用。
- **新快照与历史**：新 meta、配置层级、模板引用、封面来源、平台持久数据及 report 经过已知字段提取，临时图片 token/媒体 URL 和未知嵌套字段不随新任务写入。legacy 打开不改写主记录，golden 验证使用隔离副本；历史 stage3 报告和指纹未纳入本角色修改。

## 本角色实际执行的验证

所有写入仅为项目 `tests/.cache/stage4-review-tmp` 下本角色创建的隔离数据，临时探针子目录已按自身明确路径清理。未向真实素材库、用户任务或历史 golden 写入。

1. 在 `src/app` 运行 `node --test tests/archive-stage4.test.cjs tests/task-safety.test.cjs tests/task-service.test.cjs tests/export-stage3.test.cjs`，TEMP/TMP 指向上述隔离目录，STUDIO_STAGE3_GOLDEN 指向原阶段三清单。**25/26 通过**。唯一未完成用例是在夹具创建真实 Windows junction 时被沙箱以 EPERM 拒绝，尚未进入产品断言；没有把它记为通过。其余用例实际覆盖复制/校验取消、短写/ENOSPC/源变化/标记失败/提交拒绝/改名事实核对、清理失败重试、跨根/能力、回收假成功与替换、旧任务导出和新快照白名单。
2. 上述运行中的 golden 用例实际从 `99e11935-6016-4501-bb40-63a7c19b25a5/stage3-legacy-golden.json` 读取原清单，复制任务到新根，定位并导出；原任务和副本各 **12/12 文件** SHA-256 与清单一致。本角色没有重写清单或旧样本。本次普通复制规模为 **8 MiB**，测得 2 个不同进度、7 次心跳、最大间隔 14.5 ms；后台交接所述 1 GiB 是开发者已记录的独立执行，不算本角色再次实测。
3. 修复退出后，独立执行完整父 Promise 的门闩探针，以及 `node --test tests/quit-stage4.test.cjs` **1/1 通过**。这里只使用 Node Electron 替身与隔离文件系统；不冒称真实系统窗口关闭验收。
4. 直接执行冻结后的实际 `App.vue` setup，以 Vue ref/watch/effectScope 和延迟 API 门闩检查：**A 完成仍查看 B**时 B 的 ID/视频不变且 loadTask(A) 调用 0；**A 完成仍停留设置**时未保存 archiveRoot 和已保存设置分别保持；制作草稿两种情况都保持。另实际执行**首页→慢 B→首页→C→B 迟到**，结果仍为 C，迟到 B 被丢弃。它们验证状态转换，DOM、视频播放与实际点击由独立 tester 另验。
5. 缺 report 的旧任务执行修复前复现和修复后复验，结果见上表；所有夹具均位于本角色隔离目录。`git diff --check` 通过，仅有既有 Git 换行规范提示。

已读取主控真实 Windows 回收证据 `tests/.cache/stage2/ui/8fb72bdf-0b61-4476-be82-ffcf5ccda82a/system-trash-stage4.json`：记录了真实 Electron shell.trashItem、隔离目标原位消失、无越界写入、隐藏静音窗口与正常退出。该证据来自主控，**本角色没有再次调用系统回收，也未检查回收站内容**。完整界面、真实媒体、缩放与最小窗口结论以独立操作测试记录为准。

## 复审版本指纹

以下为本次最终检查时的 SHA-256，路径相对 `src/app`。生产文件后续再改须按影响补充复审，不沿用本结论。

```text
639143570AA2F666B43A966ED92BFDF4E76CCA1E66790242F84BB9A01CCDEB26 desktop/main.cjs
B3B2BCD9FBB58C10FED58A687246EAB71264A0A0DBC8AD8256277C59C79CAA75 desktop/preload.cjs
3A6B031F8F6A0FBAAA6D1EB05BE93DADC14DC91E26258A18BFC1E4514C30FBA2 desktop/task-safety.cjs
9AC82A33A5621B1B0FA7FF891B767AAF55BE49FB094E6A6691468E01C49D9211 desktop/core/archive-service.cjs
6D1C6B97B4A343A85DA13DEB3C6C3D5D0128DC7DF6FB4A29927BD87591458165 desktop/core/task-repository.cjs
EF480CAB5C4B7DB1634499BDAD2F661D1214430F9F076AE42543B921C46BA915 desktop/core/workspace-settings.cjs
6A7A12495235C91C3346F111E833F2A4C2FF99E2E8A9237F4B45D4BE3697274D desktop/core/task-service.cjs
F7EB1C15BE6B41BD3FE99742F4F7E70A4443DB56EBB1884E92BE47E12764CF26 desktop/core/export-service.cjs
4B1AF6D7CACF4181178611FD63AF7B3777EE9869B83200254B27C644839A7D4E desktop/core/cover-source.cjs
1DB02D416BE462246FD6A552C0FA861859E262BB8FDC258DFF7C6B865CE3C06D desktop/core/asset-integrity.cjs
2A85065D9D33B415EB8DDDC41794DC53020EA352BE2BD0F6B1DC154465223277 src/App.vue
6F978DA42B9335F0BA50CAD3379A448D7DFB349D98426F9CB92C280BDF08D46F src/settings/StorageSettings.vue
F3EB65DA55768B0B16F6DD631E9A1CEBE0CABE2639F5AD6F950531BCFF46B2B1 src/settings/ArchiveProgress.vue
981F55F5413952C78DAF6BAC71F4A4E25AD75D4034DD96C67FC62824748E8CD5 src/settings/TaskReadOnlyView.vue
79C2746633880822FD72DB71CE8E6A470D7E8C055690C94597D0E598C3A8BB5D src/home/StudioSidebar.vue
D149AE77D75ED8B851761CBAEFC48B65471604DCD09D9D1FD3EEFB44B43FA35A src/home/TaskHome.vue
31A9EF65E4A4BAE72851B4FAF5FFBE66E5AA8B1E1ACD97418406480D763FEECF src/home/task-presentation.mjs
84DA6EF675A401B31CDACE66B21892CC7B419EFF2CF9155C888147C82F6DD503 src/home/useTaskList.mjs
```

本角色唯一正式交付文件为本记录。剩余门禁是独立操作测试及用户阶段四验收；未以代码通过替代它们。
