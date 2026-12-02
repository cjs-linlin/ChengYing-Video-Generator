# 阶段5独立代码审查

- 角色：stage5_review，未参与正式实现；仅写本记录及自有隔离探针。
- 审查基准：分支 `feat/ui-stage5-production`；HEAD `63144246e7a60b8abddc8d63260bb5fc0b14cffb`。实际阶段5差异以 `src/app/tests/.cache/stage5-baseline-latest.json` 指向的 `stage5-start/ae548d2e-aa47-4019-bd4d-6545dbb7baf6/files` 为开工源码基线。工作树含已验收阶段1–4 UI修改，未把所有相对HEAD差异归为本阶段。
- 输入：工作空间/项目AGENTS、软件开发审查角色及审查工作流/规则、development-plan的UI-05-01至04、阶段5裁决。
- 日期：2026-12-02；已进入主控冻结后的main/App集成复核。

## 检查范围与证据

实际走读 `project-model.cjs`、`narration-service.cjs`、`timeline-plan.cjs`、`task-service.cjs`、`task-repository.cjs`、`cover-source.cjs`、`stage-session.cjs`，以及 `narration_prepare.py`、`subtitle_timing.py`、`multistage_media.py`、runtime/backend_entry及相关main/App调用方。重点检查内容键/有效语速、单队列取消及临时目录、PCM实际样本、UTF16词跨度/句界、累计样本与帧、授权源与归档独立性、schema2及未来版本拒写、封面阶段/源绑定。

独立执行结果：

1. Node核心测试 `stage5-model`、`stage5-narration`、`stage5-task`、`stage5-runtime`，11/11通过。覆盖真实生效语速、倍率严格四边界、坏缓存重建、单段失败/重试、活动与排队取消、12个逐段语音产物归档、归档语音在内容缓存删除后复用、未来工程只读。
2. 通过现有 `runBackend` 执行Python `test_stage5_narration`、`test_stage5_media`，9/9通过。实际FFmpeg合成媒体验证MP3解码样本、3段累计帧、一次AAC及解码终点、字幕尾词、输入长音轨不撑大视频时长、manifest篡改及错误帧边界拒绝、封面v1/v2兼容。Provider为受控音调，未冒充真实语音。
3. 额外真实Edge混合稿“今天是2026年12月2日，AI can speak English. 你好😀！最后一个词。”成功，391680个48kHz PCM样本。词事件完整覆盖原文，emoji位于UTF16区间38–41的真实词/标点组合，末词完整，句界为charIndex=41/sample=301200。证据保留在 `src/app/tests/.cache/stage5-review/3b462d8a-69e6-4698-8da6-a5387da8e6f6/`。
4. 全部涉及Python/FFmpeg的运行均经既有 `runBackend` 且使用提权exec，避免Windows沙箱子进程挂起；未安装依赖、未接管桌面、未写真实任务或素材库、未提交/合并/推送。
5. 自有会话探针验证跨owner源引用拒绝、改稿后的迟到成功以 `STALE_NARRATION` 丢弃、跨epoch源token拒绝及旧epoch请求拒绝；四项均通过。

## 已确认问题与复审

| 问题 | 级别与用户影响 | 原代码/触发路径 | 复审结果 |
| --- | --- | --- | --- |
| 多段合法总字数被段间分隔换行误计 | P2：各段trim后总计30000字合法，但两段各15000字在制作时因聚合稿长30001而拒绝 | 原 `task-service.cjs:302/307` 聚合script后复用 `validate` 第184行的旧单稿限值；工程规范已按逐段有效口播长度校验 | 原作者已修。独立探针构造2×15000字合法工程，已越过稿长校验进入受控probe哨兵 `AFTER_SCRIPT_VALIDATION`，不请求TTS。 |
| 归档音频已就绪但分割只查询全局缓存 | P2：打开schema2且内容缓存清除时，归档PCM可试听、生成且分割按钮可用，但分割报需先生成，ready短路使更新也不能修复 | 原 `main.cjs:531–533` 直接 `narrationService.resolve`，绕过 `stageSession.adopt/resolveArtifact`；App对ready直接返回 | 主控已改为 `stageSession.resolveArtifact`。独立探针采用自有真实PCM、模拟缓存永远缺失：归档解析成功，cacheLookups=0，391680样本及真实splitPoints完整返回。 |
| 旧task.json的version2未来记录失去只读查看与导出能力 | P2：阶段4已支持的未来记录由future退化为corrupt，原成片/封面无法从应用查看或导出 | 原 `task-repository.cjs:66` 将所有主记录future门槛统一改为>2，随后第74行只接受meta，故task.json version2落corrupt。`tests/ui-stage4-archive.cjs:86/116–120` 原有夹具正是version2。独立合法ID探针实测kind=corrupt，view/export/openFolder均false | 已按字段及主记录格式修复；独立执行新增回归，task.json version2及meta schema1/version2均只读，已有真实MP4可导出，原记录字节不变。 |
| 全局字幕重复写meta使合法长稿归档立即变成损坏任务 | P2：合法30000字且每句较短时，完整timeline.cues让meta超过既有2MiB上限；制作刚归档就无法再编辑、查看、删除 | 原 `task-service.cjs:359` 把完整buildTimeline返回值持久化；`task-repository.cjs:61` 限制2MiB。独立差分探针：30000字/15000条真实形式cue的meta为2,562,693字节，kind=corrupt/“任务记录过大”；同份记录只移除timeline.cues/warnings后kind=current | 已按裁决仅持久化timeline头及stages事实。独立执行新增实际归档回归：30000字/15000 cue，meta=94321字节且current可读，逐段事件保留。 |
| 重开同一任务无提示覆盖未生成编辑 | P2：打开归档任务→继续编辑改稿→回首页→点击同任务卡，绕过仅对不同ID的确认后用旧稿重置当前草稿 | 原App `loadTask` 的 `stageIsDirty && id !== currentTaskId` 条件，`openTask`会正常重载同ID | 主控已移除ID排除。独立实际App setup探针验证取消确认后confirmationCount=1、loadCalls=1、dirty=true，新稿原样保留。 |
| 删除已选封面阶段后自动改成其他原片 | P2：选B封面→删B→下一步，静默改为A/当前阶段，违背明确缺源错误约定 | 原App `openPublish` 对已有v2失效引用调用 `selectPublishCoverStage`；独立实际setup探针观察coverChanged=true、page=publish、error为空 | 已修。独立复核保留旧B源descriptor但工程已删B：coverChanged=false、stagePicker为空，原v2引用保留，明确提示“封面阶段已删除或替换视频，请在发布设置重新选择原片阶段”。仅初始v1自动建立v2。 |

冻结后补充验证：核心/阶段4归档/UI模型共28项，27通过、1项历史golden缺环境跳过；App延迟请求/退出/阶段3真实IPC媒体链路9/9通过。曾暴露App测试按字符串切片被旧注释中的script标签截断、窗口替身缺on接口，两处测试适配已修并完成重跑；未将测试适配错误冒充产品缺陷。

同时核对新MaterialLibrary.initialTab入口、成品继续编辑入口，以及StageEditor最终画布/控件分离与画幅比例修补；未发现新增P1/P2。视觉、缩放与完整业务操作验收由主控及后续独立测试者执行，本审查未接管界面，不将主控截图记作独立操作证据。

测试适配补充：6处BrowserWindow替身及worker仅补on接口；App setup提取改为compiler-sfc；模板音乐竞态的注入点由readFile改为现有流式hash实际经过的fs.open，并增加tampered=true断言，原ASSET_UNAVAILABLE及清理断言保留。独立单测实跑该竞态1/1通过，未发现产品校验放宽。

## 冻结版本与最终结论

主控通知冻结后的关键源码SHA-256：

| 文件（相对src/app） | SHA-256 |
| --- | --- |
| desktop/main.cjs | 29f89a655e59e9a62da2e7e02e08e323942bdac53b40f6acaec139812da47ebf |
| desktop/preload.cjs | e2c78b13b8175ccad29ceedaccc1ef9e3cfaedfcfd8be35fa27e6efeda4ba266 |
| desktop/stage-session.cjs | d6149cc1996d8e431e55fb8db9c61167698a9d10454149d06bd93cbcbce0c9c0 |
| desktop/core/task-service.cjs | 5660dd2cba080cc5ed5693ccf4d752fcc805a61af6bdd3b9536a9c65869a072d |
| desktop/core/task-repository.cjs | d92332f8135dcc796522d40b93d71309ae3ab77fb352b01fdca342256374f2b9 |
| desktop/core/narration-service.cjs | 059a7cf9b7c947664aae3c0e9fe85b5ee985b6116dbd980b979fd67507609ffd |
| src/App.vue | 74841f4749f343f5388b204c424eeacb4c313e38daf03727ce00e2b1bb486db2 |
| src/MaterialLibrary.vue | 1f2bdad12cddef7e09593b9cf46e94f8b23682c5e79eb7b01e50c49a52c418bf |
| src/stages/StageEditor.vue | e77aa9e82945dcc532628c7767627aa29f8ea138eb999a4378d59d0f00eaf2b4 |
| src/stages/stage-editor.css | f0fd54ecc55d8df9d7d2d39e740a59f17d0bbaef49665ec48917c0ff9a5afadb |
| narration_prepare.py | 2813256a74e78fd3464851a9634239f6ad716ea7b731040b40911888d455ea0c |
| multistage_media.py | d9f3dbbcb47a6c7c8c907dace8651c1c0640abc48c527b348d793dceae146e8c |
| subtitle_timing.py | ffdf60b4fc531865c111837993c6100f0b3b0b94c2b3dec35c98dbff226c79d4 |
| tests/helpers/electron-ui-harness.cjs | 782fa08c7f264518752374f2cbf7af0d926bc5eeb057676184c03e70547f7c25 |
| tests/app-draft.test.cjs | 7ef2c33d2b250a95dc3e99130ffd2d72fee7ae383caedd0fcaade71fdbec9fa1 |

**最终结论：独立代码审查通过，当前无未解决P1/P2。** 主轮6项及后述兼容预览专项1项P2均由各自实现者修复并已独立复核。已实际执行的核心、媒体、IPC及定向探针见上文；一个历史golden副本用例因缺环境跳过，未伪记通过。可以进入新上下文的独立运行/视觉测试；本结论不替代用户人工验收、发布或阶段6授权。后续若冻结源码发生实质变化，需针对新增差异复审。

## 最终测试壳专项复核

独立测试期间“准备中”事件为空，主控及测试者以原生Electron窗口对照探针定位：测试用JS子类不进入原生BrowserWindow注册表，正式main直接构造BrowserWindow不受影响。本角色独立核查修补，未将他人原生探针记作自己重跑。

- `tests/helpers/electron-ui-harness.cjs:205–215` 的windows数组只由本壳HiddenBrowserWindow构造器写入。新增static getAllWindows只返回该数组中未销毁窗口，未调用外部窗口注册表，也未放宽隐藏、静音、禁show/focus、禁外部写入及网络隔离限制。
- 使用从当前helper原样提取的子类与内存窗口替身做独立契约探针：本壳两个窗口均可返回；原生注册表的外部哨兵窗口不出现；销毁的本壳窗口被过滤；原生注册表保持不变。四项通过，不启动或控制桌面。
- 重新计算本报告13个正式源码指纹，全部与先前冻结SHA-256一致。仅新增上表helper指纹；正式产品逻辑未改变。
- 专项结论：测试替身修补通过代码审查，维持无未解决P1/P2。新的子进程progress事件定向实测由独立测试者补齐，本专项不将其提前记为通过。

## 最终两项收尾差异复核

仅复核本节两项增量，未重开全量审查或重复测试壳专项。重新比对上表14个源码/测试壳指纹，只有App.vue和stage-editor.css变化，main、Node、Python、StageEditor组件及测试壳与先前冻结版本一致；上表已更新两项最终指纹。

1. `App.vue:163–167` 保留epoch/requestId/speechRevision关联检查，仅允许queued/preparing中的本段接收queued/preparing事件，并拒绝preparing退回queued。因此迟到进度不能覆盖ready/failed，也不会使活动进度倒退。独立运行实际App setup的 `tests/app-draft.test.cjs`，8/8通过，新增用例实际验证上述前进、终态保护及其他request拒绝。
2. `stage-editor.css:21–26` 仅在max-width:940px且5–6段自适应列表中，把视频格改为明确两行Grid：首行名称/菜单，第二行倍率固定11px行高、9px字号。没有隐藏倍率、调整全局轨高或改变业务状态；首行继续允许省略文件名，倍率拥有独立行。代码增量未发现P1/P2。840×650六段实际像素/裁切复测仍由当前独立测试者执行，本角色未将静态CSS核对替代视觉实测。

增量结论：通过，维持当前无未解决P1/P2。指纹对应本节两项收尾后的正式源码。

## AVI/MKV兼容预览增量复核

新增StageEditor视频error携带token/url交由App匹配描述符并复用既有兼容转换；仅修改渲染预览URL，Node授权源token、归档与渲染原片未改变。previewFallback/previewFailed及同URL在途Map防止转换后的失败无限递归。

发现P2：新增uiRevision保护也会因只套模板/预设而增加，虽仍是同一源描述符，却丢弃转换成功。实际App setup延迟探针：开始AVI转换→套模板保留源→再次error因同URL在途直接返回→完成后结果被丢弃；观察sameDescriptor=true、sourceStillRaw=true、conversionCalls=1、fallbackApplied=false、pendingRequests=0，提示仍停在“正在准备”。此时新元素的error已经消费，无法自动恢复。

主控已最小修补：阶段入口捕获draftEpoch并传入源关联检查，要求epoch未变且stageSources[token]仍是同一描述符；公用转换函数仍要求原URL未变。阶段入口不再因只套模板/预设作废，旧单源入口继续使用uiRevision保护。成功及异常统一使用关联检查；在途去重和失败/已转换标志保留。未改变授权源token、原片路径、归档或正式渲染。

按主控明确授权，本审查者仅在 `tests/app-draft.test.cjs` 添加实际App setup回归，未修改业务源码：

1. 同源转码途中套模板并重发error：仅一次转换，迟到成功仍更新兼容URL；兼容URL自身失败不再请求转换。
2. epoch改变：迟到成功不改变原URL、不设置fallback、不覆盖新任务提示。
3. 相同token/URL但描述符被替换：旧成功及旧异常均不得改变新旧描述符或新原片提示，完成后在途Map清空。

上述新增3项及同文件既有8项，独立运行11/11通过。App和StageEditor最终指纹已更新到上表。增量结论：P2已关闭，代码复核通过，当前无未解决P1/P2；真实AVI的Chromium兼容播放仍由主控/独立测试者执行定向媒体检查，不以VM测试冒充。
