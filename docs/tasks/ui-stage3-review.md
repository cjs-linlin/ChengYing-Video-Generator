# 桌面阶段3独立代码审查

- 任务：UI-03-01 / UI-03-02 / UI-03-03，封面来源、平台封面编辑和成品导出。
- 审查角色：`desktop_stage3_review`，未参与本次分析、裁决或生产实现；审查期间只读生产源码，运行隔离检查并维护本报告。
- 日期：2026-12-02。
- 基准：`main` 的阶段2检查点 `2c6fa66`；分支 `feat/ui-stage3-cover-export`。审查包括已跟踪差异与未跟踪新增生产、测试文件，不以 `git diff` 的已跟踪统计作为完整范围。
- 依据：两级 `AGENTS.md`、软件开发 Skill 的独立审查规则、`docs/development-plan.md`、阶段3 brief / execution / decision，以及用户已确认的 `stage3-draft1`。
- 当前结论：**审查通过，可交用户验收。本报告列出的代码问题均已修复并复审，当前无未关闭的阻断性代码缺陷或本轮待证项。已核对最终业务、构建及稳定缩放报告，实际查看代表截图；125%首份证据缺口已由独立操作测试的新报告关闭。此结论不表示用户已验收、已合并或已发布。**

## 需求与差异范围

实际阅读了 `cover-source.cjs`、`export-service.cjs`、`task-service.cjs`、`main.cjs`、`preload.cjs`、`platform_assets.py`、`App.vue`、`cover/MediaPreview.vue`、`cover/stage3.css`、`StudioSidebar.vue`、相关调用方及本阶段全部新增/修改测试。设计预览、截图及文档只作为约束/证据入口，不当成生产实现。

- 生成前使用 original / image，伪造 final 在新任务目录建立前拒绝；生成后的 final 指向本任务成片，原片秒数和成片秒数分别保存。Python 按活动来源的秒数截帧，并拒绝越界，未把旧 `frame_seconds` 变为成片时间。
- 图片由选择入口归一化，主进程持有不透明授权，绑定窗口及上下文；任务生成复制到新任务 UUID 文件，保存来源剥离 token 并以后台事实重建 snapshot；保存图片引用限制在当前任务，包含真实路径/链接检查及已知 hash 检查。
- 旧平台行读取不写回，显式坏/未来来源不降级；保存重新校验磁盘既有来源，不能以合法请求覆盖未来/坏记录。平台错误保留旧 JPG、其他平台及成片的可用性。
- 封面生成沿用任务锁和暂存目录；失败/取消清理本次新增素材，保留旧有效输出；JSON 提交重命名失败回滚此前 JPG。返回完整规范行，前端以后台成功返回建立保存基线。
- 三个导出入口统一到服务，使用默认目录或逐次选择；临时目录不保存为默认。取消在交付目录创建前返回；复制使用独有目录和排他复制，失败清理本调用目录，打开目录失败单列 `openError`。TXT 复制的是任务内已生成口播稿。
- 未引入阶段4的任务 schema/索引/归档根迁移，也未提前实施阶段5/6的多段 TTS、缓存、时间线、转场或输出扩展。音乐新界面不再提供倍速编辑，旧值兼容。

## 审查问题与复审

| 问题 | 优先级与影响 | 位置 / 可复现观察 | 复审条件及当前状态 |
| --- | --- | --- | --- |
| 失效默认目录阻止打开设置 | P2；目录移动/删除后，用户无法在设置里清除或重选默认目录，只能每次导出临时选择 | `App.vue` 的 `openExportSettings`：原代码把 `getExportDirectory()` 的 `{directory, invalid:true, error}` 当硬失败。独立执行真实 setup 的状态探针得到 `settingsOpen=false`、旧目录未进入设置草稿 | 已修改为 invalid 时保留旧目录并打开设置、展示原因。独立复审探针验证弹窗打开、保留失效路径、显示错误及清空保存闭环通过。真实桌面对应操作仍由 UI 报告留证 |
| 放弃素材调整后 dirty 标记残留 | P2；换 IP/蒙版/字体或套样式后放弃，后续导航或重进编辑会重复提示未保存 | `App.vue` 的 `openCoverEditor` / `discardCoverEditor`；最初恢复行与素材但未恢复 `platformAssetDirty` | 已增加编辑前素材 dirty 基线，并在放弃时恢复。独立执行真实 setup、真实 Vue ref/computed：进入编辑→标记素材变化→放弃，`dirtyBefore=true`、`dirtyAfter=false`、回到 result |
| 失败打开图片任务可能提前废掉当前草稿授权 | P2；目标任务图片 hash 错误时，虽打开失败，当前未保存图片 token 已被清理，无法继续保存/生成 | `main.cjs` 的 `load-task`；原代码在 `storedCoverDescriptor` 的 hash 检查前调用 `clearCoverSession` | 已把路径/文件/hash 的可失败 I/O 全部移到 `prepareStoredCoverImage`，成功后再清理并同步注册。独立重新运行最新真实 IPC 测试，包含目标图片篡改和缺失均打开失败、draftEpoch 不变、旧未保存 token 仍成功保存，通过 |
| 嵌套 Vue Proxy 无法跨 IPC 克隆（由主控实测发现，纳入复审） | P1；保存新增来源对象时可能直接报 `An object could not be cloned` | `App.vue` 的 `savePlatform`，旧浅拷贝会保留嵌套 `cover_source` Proxy | 当前保存边界对完整请求做 JSON 克隆。独立 setup 探针在 mock IPC 中实际调用 `structuredClone(row)`，含嵌套来源保存成功；真实 Electron 结论以 UI 报告为准 |
| 选择图片与快速保存互相争用（由主控实测发现，纳入复审） | P2；选择图片的异步解码/校验未完成时立即保存，会得到 DRAFT_BUSY，用户意图未执行 | `App.vue` 的 `chooseCoverImage` / `draftLocked` / 保存与导航按钮。原选择流程没有前端处理状态 | 已加入同步置位、finally 释放的 `coverImageBusy`，并纳入统一 `draftLocked`；页面显示读取状态，保存/导航/设置禁用。独立延迟 Promise 探针覆盖同步锁定、重复选择拒绝、导航/设置阻止、成功/取消/失败解锁及迟到结果忽略，全部通过 |
| 图片冻结失败的任务记录保存临时授权（主控提出，独立证实） | P2；失败路径违反 token 仅供请求使用、不进入任务快照的固定契约 | `task-service.cjs` 的 `runTask`：先把含 token 的 s 赋给 data.settings，freezeSource 出错后 outer catch 写 failed record。独立真实磁盘探针以错误 expected hash 触发，观察 `status=failed`、`persistedImageToken=true`、`backendCalls=0`、任务素材目录为空 | 已改为冻结前持久设置不包含未冻结 coverSource，冻结成功后才关联规范来源；失败记录保留错误，重开明确提示重选。独立同一磁盘探针验证 token/未冻结来源均不落盘、runner0、锁释放、临时图片清理；19项核心回归及最新真实 IPC 完整失败重开重选恢复通过 |
| 视频换源时把 NaN 时长赋给 currentTime（主控真实 UI 审计发现） | P2；来源切换时新 video 尚无 metadata，watch 可能触发非有限 currentTime 异常，污染运行审计 | `App.vue` 的 `seekCoverPreview` 与 `cover/MediaPreview.vue` 的 `seekTo` | 已在两个入口共同检查 readyState、有限且正的 duration、有限秒数；未就绪等待 metadata。独立以拒绝非有限赋值的播放器 setter 运行实际函数：未就绪/NaN/Infinity/0时长不写、NaN/Infinity秒数不写，正常选帧和 metadata 后补定位均通过 |

上述修复均由生产实现所有者完成，审查 Agent 未直接修改业务文件。

## 独立实际检查

以下命令由本审查角色实际运行，退出码均为0。真实媒体命令使用专门授权的执行方式，仅生成/清理测试自己的随机临时或缓存子树；没有访问真实素材库或任务，没有操作用户桌面、联网、安装依赖或提交版本。

| 检查 | 实际结果 | 覆盖与限制 |
| --- | --- | --- |
| `node --test tests/cover-stage3.test.cjs tests/export-stage3.test.cjs` | 8/8 通过 | 核心来源/独立副本、坏未来数据拒写、失败清理、三个入口取消与默认/临时目录、TXT/文件清单、失败清理和 openError；媒体 runner 为受控 stub |
| `node --test tests/task-service.test.cjs tests/app-draft.test.cjs tests/asset-integrity.test.cjs tests/export-name.test.cjs tests/template-resolver.test.cjs tests/template-library.test.cjs` | 41/41 通过 | 平台部分失败/取消、任务互斥、旧扩展、JPG/JSON 回滚、原片与素材完整性、模板冻结兼容及既有草稿异步回归 |
| `node --test tests/ipc-stage3.test.cjs` | 最终增量复跑1/1通过，26.8秒 | 最新 main 真实 IPC handler、真实 FFmpeg/Pillow/受控离线配音链路；三平台、图片授权和重开副本、失败打开保留 token、缺原片 final、坏平台只读、三种导出；新增真实复制失败的失败记录不落 token、可重开提示并重选后生成。nativeImage 在该用例中为已知 PNG 的 stub，不替代 Electron 解码验证 |
| `.venv/Scripts/python.exe -B -m unittest tests.test_stage3_cover_sources tests.test_platform_assets tests.test_cover_fonts` | 16/16 通过，21.2秒 | 以原片/成片异色非零时间和上传图像素检查真实输出、三平台尺寸、EXIF、旧 frame 及字体兼容、越界/坏图/坏未来记录保留旧输出 |
| 直接抽取当前完整 `App.vue` setup 的三组状态探针 | 3/3 通过 | 使用真实 Vue ref/computed，stub 仅限 IPC、确认和挂载；验证失效目录可打开清空、素材 dirty 放弃恢复，以及跨 IPC 请求可结构化克隆。无 DOM/屏幕断言，不代替真实 UI |
| `git diff --check` | 通过 | 仅有既有工作区 LF/CRLF 提示，无空白错误 |

以上初轮66项测试，加最后新增的2项冻结失败回归，累计68项不同测试均由本审查角色实际运行通过，另有直接状态/磁盘探针；计数不能写成“所有历史测试均已重跑”。本审查未重跑完整构建、所有历史 Python/Node 用例，也未自行运行桌面控制。

### 最后互斥修复的增量复审

主控继续真实操作测试后新增了图片读取互斥。独立复审实际阅读了最新 `App.vue` 的选择函数、统一锁以及保存/取消/返回/侧栏/来源控件的禁用绑定，并确认 `cover/stage3.css` 的 SHA256 没有变化。

- 新增1组完整 setup 延迟选择探针（6条主要断言）通过：调用立即锁定，第二次选择不发 IPC，期间导航与设置不动作，成功后应用新图并解锁，取消/错误保持原选择且解锁，revision 已变化的迟到结果不写当前草稿且解锁。
- 再次运行 `node --test tests/app-draft.test.cjs`，7/7通过（属于上述66项中的重复回归，不另加总数）。
- 当前代码结论继续为通过，无新增阻断缺陷。最终 Electron 快速操作与布局由最新生产 UI 报告补齐。

### 最后失败记录与浮层样式的增量复审

- 独立先证实冻结失败的任务磁盘记录含临时 token，再以同一输入、相同错误 expected hash 复跑修复后实现：`status=failed`、`persistedImageToken=false`、未冻结 source 被省略、runner0、任务锁释放、任务素材目录为空。
- 独立运行 `node --test tests/cover-stage3.test.cjs tests/task-service.test.cjs tests/asset-integrity.test.cjs`，19/19通过。新增两项分别覆盖源 hash 错误和复制后篡改；其余17项为重复回归。
- 独立再次运行最终 `tests/ipc-stage3.test.cjs`，1/1通过（26.8秒）；实际文件复制失败后失败记录可被 load-task 重开，显示上次失败与重选图片提示，重选再生成成功。该 IPC 用例数不重复计入总数。
- 最新 `App.vue` / `stage3.css` 补上 `stage3-floating` 下拉浮层 class 与 V12 样式，选择器限定本阶段浮层，未变更业务来源、锁或导出路径。已阅读新增绑定与样式，代码范围内通过；实际样式以最新截图为准。

### 最终播放器与错误状态复审

- 独立执行 `App.vue` / `MediaPreview.vue` 当前实际 setup 函数，播放器 mock 的 currentTime setter 对非有限值直接抛错。验证 readyState0、NaN/Infinity/0 duration 不写；NaN/Infinity秒数不写；正常0.7/1.2秒准确；预览上界1.95秒；metadata到达后补seek；MediaPreview下界0与近当前值避免反馈写入。7项主要断言均通过。
- 主控说明的 exportFailed 重置最初未实际落盘，审查角色核对源码后提出。当前已实际在 `initPlatforms`、`savePlatform`、`switchPlatform`、`openCoverEditor` 清除旧导出失败状态；编辑入口同时清旧提示。独立运行完整 setup 顺序调用以上四个入口，每次先注入旧失败标记，确认均清除，通过。
- 最终再次运行 `tests/app-draft.test.cjs`，7/7通过；`git diff --check`通过。下表已更新最终 App、MediaPreview 指纹，CSS及后台指纹同时复核未再变化。无新增阻断缺陷，仍须以最新实际 UI 报告确认审计0错误及截图。

## 适用边界

- 125%首份证据存在过早测量，原 raw 记录保留而不改写；不把旧 `result-1.25` 行当作缩放已验证。该项已通过下述独立稳定补测关闭，生产代码未因此改动。
- Windows 目录可写检查与复制权限变化已覆盖受控错误注入；未进行真实 Windows ACL 改写、断电恢复或恶意外部持续替换文件的对抗测试。相应能力不在本阶段承诺范围。
- 正式文件变更尚未提交；后续如再改封面/目录/异步状态代码，应针对受影响部分复审，不能引用本报告替代新版本验证。用户验收、合并和发布仍分别办理。

## 最终生产桌面证据的只读核对

- 来源为主控实际运行的隔离 Electron，不是审查角色重新执行桌面操作。原运行目录 `src/app/tests/.cache/stage2/ui/de9a10b5-0e74-4b59-b78e-61812c55a222`，归档报告 [desktop-report.json](evidence/ui-stage3/desktop-report.json)。审查角色实际解析报告，并验证报告副本与原文件、10张截图副本与原文件逐一 SHA256相同。
- 报告有6组检查、10张图。实际读取的 audit 中 `errors=[]`、`outsideWrites=[]`、`blockedNetwork=[]`；退出code0、signal=null，未标forced；窗口为隐藏静音、独立测试路径。真实业务证据覆盖原片0.7秒、上传取消/显示、真实三平台生成、导出MP4/JPG/TXT字节比对、目录保存/取消/失效清空恢复、放弃/继续编辑、删原片后成片0.35秒保存且原片0.7秒保留、其他平台字节不变、图片任务副本外图删除重开保存。
- 实际查看的8张图：publish、result-image、cover-editor、minimum、zoom-125、zoom-150、settings、settings-invalid。生成前未出现成片选帧，成品无顶部目录栏，封面居中、表单对齐、主要操作可达；设置为紧凑模态，失效时仍可清除/重选。标准、最小和150%所见主分栏等高、图像比例正确，没有横溢或底部操作被遮挡。内容截图不含系统原生标题栏，不据此声称已截图系统按钮。
- 标准内容区1536×900，scrollWidth1536，两栏bottom均876；实际最小内容区826×614，scrollWidth826，两栏bottom均598；150%内容区1024×600，scrollWidth1024，两栏bottom均584。125%项按上述待证处理，不能用150%通过替代。
- [build.log](evidence/ui-stage3/build.log)实际包含 Vite 7.3.7、1642 modules、`built in 17.47s` 成功记录。该构建由主控运行，审查仅核对日志；大bundle提示是构建警告，未声称已做代码拆包优化。
- 此次核对后10个生产文件指纹全部与下表一致，未出现代码审查后新增生产改动。

### 稳定缩放补证与最终关闭

- 独立操作测试的永久原件为 [stage3-final-ui-inspection.json](evidence/ui-stage3-independent/stage3-final-ui-inspection.json)，原运行目录为 `src/app/tests/.cache/stage2/ui/55c751be-9185-4635-b688-b2afbb2e3411`。运行时间2026-12-02T02:17:52.462Z至02:18:06.364Z、PID37512、正常退出code0。审查角色只读实际解析该报告，并逐一验证其9张 `final-*.png` 的SHA256与报告一致；另核对永久报告27147 bytes与原件hash相同、9张final图归档副本与原图hash逐一相同。
- 成品及编辑页分别覆盖4种布局，共8种：标准1536×900 / zoom1，实际最小826×614 / zoom1，125%为1229×720 / zoom1.25，150%为1024×600 / zoom1.5。全部scrollWidth等于innerWidth，两栏底边相同，报告所列主要操作均在视口内。
- 审查角色实际查看稳定的 `final-result-125.png`、`final-editor-125.png`、`final-editor-minimum.png`、`final-editor-150.png`；缩放已真实生效，未见横溢、基础对齐问题或主要操作被遮挡。该证据补足首份125%等待不足，关闭唯一待证项。
- 新报告的运行审计 `errors=[]`、`outsideWrites=[]`、`blockedNetwork=[]`；记录最终版本实际导出失败后，进入编辑、切平台及重开任务均清除旧目录错误，原持久产物字节不变。
- 补证后重新核对 App、MediaPreview、stage3.css、task-service、main 指纹，全部仍与下表一致。代码审查与运行证据对应同一最终生产版本。本次审查只维护报告，没有改业务源码、控制用户窗口或进行提交/合并/推送。

## 本次复审生产文件指纹

为避免把未提交工作区的结论误用到后续版本，记录以下关键文件的 SHA256；报告为运行完上述检查时的源码状态，真实 UI 报告后仍需核对是否产生新增生产差异。

| 文件（项目根相对） | SHA256 |
| --- | --- |
| `src/app/desktop/core/cover-source.cjs` | `6b1f3b0773cb27b970bf432c3e3f05c0df4a884fd9acf6c80cb229c368dab0b9` |
| `src/app/desktop/core/export-service.cjs` | `b2b885129acd7e2f76bbf01a84195264cf6e3e8b6b3ccbe87ed474d736a31759` |
| `src/app/desktop/core/task-service.cjs` | `f0141c50a286896bdc97b15a83130ca59e41832ec2519a279666324a8506bdff` |
| `src/app/desktop/main.cjs` | `b042545c490b420b0b6f57ba0b17280c09560b14134d29bbefedcf19dce38874` |
| `src/app/desktop/preload.cjs` | `cfa7a4f47a33e748cb52b9ba75c35644ae30af911f32dd5883ca5cd1eac1f087` |
| `src/app/platform_assets.py` | `7fef16c9c33417043c9ac5f15fc379f6975962e1bcb3ec3d1cfafbb9a1f8f071` |
| `src/app/src/App.vue` | `c616fe27ba797bf057737dad088e8d74af7b3067652edc88f459a2b3aaeaa5fd` |
| `src/app/src/cover/MediaPreview.vue` | `82a62959a7976ecf20db616f5b5b57b212aaf68f128336bb6e49f72fd1f587d0` |
| `src/app/src/cover/stage3.css` | `62394a4a1523baf0ea5befaef840b8e1f82ca7e6fbc70bb86d0a3da1b249153b` |
| `src/app/src/home/StudioSidebar.vue` | `e974a5e40b7c936ae117afa7dd8ef66356a1cbd16699eaa2c20c1d2b072330bc` |
