# 阶段5独立裁决：实施合同与文件边界

- 日期：2026-12-02；角色：独立裁决者，只读核验及撰写本裁决，未改业务源码。
- 任务：desktop-v1.0 UI-05-01 至 UI-05-04。当前明确授权覆盖旧文档中的“尚未启动”；阶段6、CLI、Skill、发布、提交合并均未授权。
- 基线：`feat/ui-stage5-production`，HEAD `6314424`；阶段1–4已验收但未提交的UI打磨必须保留。实施记录及开工快照见 `ui-stage5-execution.md`。
- 输入：完整原文 [分析A](ui-stage5-analysis-a.md)、[分析B](ui-stage5-analysis-b.md)、[任务说明](ui-stage5-brief.md)、`docs/development-plan.md`、`design/stage5-design-draft2.md`；已实际读取两份分析全文后裁决。

## 1. 裁决结论及证据

采用A/B共同建议的“版本化工程、Node内容缓存与唯一时间线、Python准备规范PCM及按计划渲染”。保留旧单段媒体入口作兼容回归，新桌面制作统一走新链路。采用A的**单工作队列**，同键后续请求排队后命中，不实现B的共享在途Promise、订阅者引用计数和跨进程缓存清理；这些不能改善当前自用单应用的必需能力，却明显增加取消错误面。

独立核验的可复核证据：

1. `desktop/main.cjs` 的 `start-job` 检查 `selectedVideo/job.script`，`task-service.cjs::runTask` 只归档 `原片/source.ext`、写schema1，再传 `media --video --text`；因此只改Vue不能得到多源与逐段缓存。
2. `media_prototype.py::main` 内部重新调用 `provider.synthesize`，`speed_for` 使用 `video/(audio+0.1)`，`duration` 读取容器format时长；当前视频输出没有累计帧计划。这些是本轮必须替换的路径；不能先断言0.25秒尾差只有一个根因。
3. `tts_provider.py::EdgeProvider.synthesize` 已提供真实WordBoundary，时间单位100ns；`voice_service.py` 只有list及固定文本preview。现有Provider可复用，但固定示例试听不能冒充本段音频。
4. `task-repository.cjs::inspectEntry` 目前把大于1的版本当future；`cover-source.cjs` 和 `platform_assets.py::validate_cover_source` 都硬限定single-source；新增schema2必须同步适配。
5. `archive-service.cjs::prepareAndCommit` 已支持任意数量的受限二级文件，并校验源、复制摘要、临时归属及原子提交；无需再造归档机制或放宽其目录白名单。
6. `backend-runner.cjs` 已支持stdin JSON、signal及Windows所属进程树退出后返回；新入口必须复用。`runtime-locator.cjs` 当前只给media/platform注入FFmpeg，新入口需补齐。

拒绝“循环调用旧media再拼接”：每段都会重新TTS，试听与成片不共享音频，padding及AAC延迟也会累加。拒绝在Vue/Python各算一套时间线：错误无法定位，重新合成后容易错位。不引入新依赖、数据库、状态框架、微服务或通用作业平台。

本裁决是已授权方案的实现细化，不改变产品方向、成本或已确认架构，无需用户再次授权。真实Edge固定文本预检已成功，尚不等于本阶段真实三段成片验收通过。

## 2. 唯一工程与运行状态合同

前端/主进程交换的编辑工程固定为：

```js
{
  version: 1,
  showTags: true,
  tagPosition: 'left', // left | center | right，均指顶部标签位置
  stages: [{
    id: '<UUID v4>',
    label: '阶段标签',
    text: '本段口播',
    source: null // 或 { token: '<已授权源token>', inSeconds: 0, outSeconds: 8 }
  }]
}
```

- `source`保持上述扁平结构，不引入微秒整数、sourceInUs等第二套编辑模型。源区间用秒；语音和全局时间用整数样本；输出帧号只是媒体派生值，不作为另一套工程时长事实。
- 主进程视频注册表按owner/draftEpoch校验token；对应普通真实文件、视频流实际有效时长、宽高、名称、受控URL。渲染进程不能提交绝对路径；浏览器元数据只作显示，不能作为后台校验依据。
- 阶段ID不随序号、编辑、撤销改变。只允许1至100段，总口播trim后不超过30000字；至少保留一段。空源/空口播允许编辑但阻止生成；启用标签时空标签应给可定位缺项。
- `draftEpoch`由主进程新建/加载会话时单调增加；不写入可撤销快照。每段`speechRevision`在文本或有效语音配置变化及历史恢复时单调增加；不随撤销倒退。`requestId`是每次准备请求的UUID。
- 运行状态是独立的 `stageId -> {speechRevision,status,requestId,key,artifactToken,...}`，不放进工程历史。状态用empty/stale/queued/preparing/ready/failed，归档进度仍单独发布。
- 请求/响应共同携带 `{draftEpoch,stageId,speechRevision,requestId}`。前后端只在这组身份和当前内容键仍匹配时关联结果；取消/删除/替换会话使旧关联退役。迟到成功可成为内容缓存，但不得恢复旧阶段。
- 视频复制粘贴只改变目标 `source`，保留目标ID、标签、口播及语音状态。文字输入框保留原生复制粘贴。源引用仅能在已授权会话中使用。
- 核心历史最多50步，保存编辑工程及选中ID；增删、标签/口播、视频引用/分割属于核心编辑。在线请求、缓存、复制归档、任务删除不撤销。单次Enter/blur只形成一次编辑提交，IME确认不提交，Esc恢复。
- 生成冻结工程与配置，停止试听，并禁止新的编辑/试听启动；取消走既有signal/所属进程树。

## 3. Node语音服务与Python准备合同（冻结）

### 3.1 Node公开核心API

文件为 `desktop/core/narration-service.cjs`。导出 `createNarrationService({userDataDir,runtime,runner})`，实例至少实现：

```js
narration.keyFor({text,voice,rate,tts}) // 同步返回64位hex key
narration.prepare({text,voice,rate,tts}, {signal,onProgress} = {})
  // -> Artifact，命中时也完整校验
narration.resolve(key) // -> 校验后的Artifact或null；不请求Provider
narration.hold(keys) // -> release函数；生成归档期间保护引用
narration.close() // 拒绝新请求，终止所属准备并等待完成
```

`runner`可注入，默认复用runBackend。主控传入追踪所属进程的runner，不能另起无人管理的Python。`prepare`的同键队列请求只有前一个真正合成，后一个在执行前重新检查缓存；取消一个排队请求不影响其他请求。工作请求取消时等待进程结束再清理它自己的临时目录；其他排队请求随后可重新生成。不要先实现共享Promise。

Artifact是Node内部对象，不直接IPC发布：

```js
{
  key, rawPath, pcmPath, eventsPath, manifestPath,
  sampleRate:48000, sampleCount,
  splitPoints:[{charIndex,sample}],
  cues:[{text,startSample,endSample}],
  hashes:{raw,pcm,events}, cacheHit
}
```

主进程只发布受控 `{artifactToken,key,audioUrl,sampleRate,sampleCount,splitPoints,cues}` 与请求身份；artifactToken不能指定任意路径。阶段实际试听播放`pcmPath`对应URL。正式生成重新计算key并校验缓存/受控产物，不信任前端ready、文件名、秒数或摘要；如需补准备走同一个服务。

本轮不做后台跨进程TTL/容量淘汰。受控缓存按内容保留，删除阶段不删除文件；坏项隔离重建。不同应用进程同键原子提交时，目标存在则验证既有完整项、清理本次自有临时项，不覆盖有效项。后续容量管理不在本阶段硬加。hold仍保护归档生命周期，避免实现以后引入误删。

### 3.2 内容键与机器输入

准备脚本固定 `narration_prepare.py`；runtime类型 `narration`；命令行只有 `--output <本次受控临时目录>`，配置通过stdin JSON。新后台入口分发也支持该类型。stdout只输出一个JSON manifest，进度写stderr。

内容键为固定字段顺序的canonical request JSON之SHA-256；Node统一生成以下request，Python不另造缓存键：

```js
{
  version:1,
  provider:'edge', providerVersion:1,
  text:'精确有效口播', voice:'zh-CN-XiaoxiaoNeural',
  ratePercent:0,
  sampleRate:48000, channels:1, sampleFormat:'s16le', eventVersion:1
}
// stdin:
{version:1,key:'<64 hex>',request:{/* 上述对象 */}}
```

文本只统一CRLF为LF并trim；不删内部空白、不做Unicode/标点改写。字符跨度以此规范文本为准。tts沿用现有选择校验，非Edge明确不可用，不能静默回退。语速仍0.75–1.5；`ratePercent`采用现有Python round((rate-1)*100)的有效整数规则（半值取偶），Python实际向Provider传 `1+ratePercent/100`，保证键和真实发送语速一致。恒定需要时间事件；字幕开关、label/source/stageId/排序/epoch/BGM/音量不进入key。保留公开provider实现和事件格式版本，密钥不入key、argv、stdout或记录。

### 3.3 固定产物与manifest

准备只生成 `raw.mp3`、`voice.wav`、`events.json`、`manifest.json`。WAV由实际合成MP3经FFmpeg解码成48kHz/mono/PCM16；`sampleCount`必须用WAV有效数据帧数取得，不以MP3/容器duration代替，不通用裁剪首尾静音。

manifest同时写文件并输出：

```js
{
  version:1, key, request,
  sampleRate:48000, channels:1, sampleFormat:'s16le', sampleCount,
  files:{
    raw:{size,sha256}, pcm:{size,sha256}, events:{size,sha256}
  }
}
```

文件角色不包含固定相对文件名：缓存使用固定名字，归档允许改为阶段前缀名，manifest仍可按显式角色路径校验。manifest自身摘要由归档层计算，避免自摘要循环。所有摘要为小写64位hex，size为普通文件完整字节数，sampleCount为正安全整数。

`events.json`固定：

```js
{
  version:1, sampleRate:48000, sampleCount, text,
  rawEvents:[/* Provider原始100ns事件，保留追溯 */],
  words:[{text,charStart,charEnd,startSample,endSample}],
  cues:[{text,startSample,endSample}],
  splitPoints:[{charIndex,sample}]
}
```

charEnd/charIndex都是Python/JavaScript一致的UTF-16代码单元索引，供JS slice使用；Python必须显式换算，不能对emoji等直接使用Python码点下标。样本换算只发生在准备时（100ns * 48000 / 1e7），统一舍入为最近整数。复用/扩展subtitle_timing原文对齐，不先量化毫秒再还原样本。words/cues有序、不重叠且在[0,sampleCount]，无法完整覆盖原文或明显越界时明确失败，不能截末字掩盖错误。

splitPoints仅保留真实内部句末边界（。！？!?；;及换行），候选点位于相邻真实词事件之间且两侧均有口播；每项charIndex与sample必须属于同一边界。无候选点时禁拆，不按均分字符/时长模拟。拆分选播放头最近候选点，左ID保留、右UUID新建、标签继承；源区间按sample/sampleCount比例映射，两段重新准备。旧出场transition若有仅作兼容数据保留在右段，不实现其效果。

Node缓存校验普通文件、目录归属/非链接、四文件完整性、request/key、WAV头/样本数、JSON版本/事件范围及摘要；同键临时目录完整校验后整体原子提交。只有一份缺失/损坏即不命中；取消不得留下可命中的半成品。

## 4. 唯一时间线与媒体合同（冻结）

Node `timeline-plan.cjs` 是计算权威，导出 `buildTimeline({project,narrations,fps=30})`；narrations可为Map或plain-object，但对外调用统一plain-object `stageId -> Artifact`。只接受全部阶段已匹配的有效样本；返回stageId可定位错误，不跳过未准备阶段。

```text
startSample[i] = 前面各段sampleCount之和
endSample[i]   = startSample[i]+sampleCount[i]
speed[i]       = (outSeconds-inSeconds)/(sampleCount[i]/48000)
frameBoundary[0] = 0
内部frameBoundary[i] = floor(startSample[i]*30/48000+0.5)
最后frameBoundary = ceil(totalSamples*30/48000)
frameCount[i]  = frameBoundary[i+1]-frameBoundary[i]
```

必须保持整数安全边界；零帧段明确拒绝。speed保留真实值，严格 `<0.5 || >2.5` 才警告，不能夹值、截口播、补伪音频。前端显示服务给出的秒数/倍率/起点；尚未准备显示待计算，不能假设时长。局部事件加startSample形成全局事件，最终一次导出SRT毫秒。

媒体脚本固定 `multistage_media.py`；runtime类型 `stage-media`。

- 探测：`--probe <absolute-file>`，stdout返回 `{version:1,duration,width,height}`；duration为有效视频流时间，不允许较长音轨撑大结果，PTS/有效区间在执行时再次验证。
- 渲染：`--plan <受控JSON路径> --output <未存在的成片目录>`；stdout只返回report JSON。无Provider调用或TTS回退。
- runtime为narration/stage-media注入FFmpeg和ffprobe，与既有ownedBackend退出/取消一致。

Node在归档提交后以任务内安全路径构造如下媒体计划，JSON由Node控制，前端不能提交：

```js
{
  version:1, sampleRate:48000, fps:30,
  totalSamples, totalFrames,
  showTags:true, tagPosition:'left',
  settings:{/* 既有归一化aspect/subtitle/font/size/color/position/mask/music/volume */},
  assets:{subtitleMaskPath:null,musicPath:null},
  stages:[{
    id,label,text,
    source:{path:'<当前任务内原片>',inSeconds,outSeconds},
    narration:{key,rawPath,pcmPath,eventsPath,manifestPath,sampleCount},
    startSample,endSample,startFrame,endFrame,speed
  }]
}
```

settings沿用旧设置字段名 `videoAspect/subtitle/subtitleFont/subtitleSize/subtitleColor/subtitlePosition/subtitleMask/subtitleMaskStyle/music/volume`，避免Python另猜同义字段。舞台showTags/tagPosition不放入旧模板字段。旧musicSpeed读入兼容但生效恒1；保留原基础BGM渲染能力，不增加阶段6同步试听、转场或新混音交互。

Python验证plan版本及样本/帧边界一致性，读取显式manifest及角色文件校验，不重新计算另一套业务时间线。各段trim有效区间、PTS归零、真实倍率变速、统一画幅/SAR/fps；按分配frameCount补末帧/裁画面，随后只拼接画面。口播WAV按精确样本顺序拼为 `voice.wav`，最终只编码一次AAC；不能逐段AAC后拼接，不能靠 `-shortest` 或裁音频消尾差。标签透明图可用已有Pillow生成，不把任意文案拼入shell/filter语法。

成片目录至少包含 `final.mp4、voice.wav、subtitle.srt（开启时）、report.json、render-plan.json`。报告保留旧汇总字段供既有UI显示，并新增：

```js
{
  version:1, sample_rate:48000,total_samples,total_frames,fps:30,
  stages:[{id,key,sample_count,start_sample,end_sample,source_in_seconds,source_out_seconds,speed,start_frame,end_frame}],
  subtitle_end_sample,
  video_frame_count,video_end_seconds,
  audio_presented_end_seconds,audio_decoded_sample_count,
  pcm_end_seconds,tail_error_seconds,
  // 原兼容字段：source_seconds,voice_seconds,speed,aspect,width,height,
  // subtitle_events,bgm_speed,output_seconds,streams
}
```

source_seconds为各段有效原片长度之和，voice_seconds=total_samples/48000；顶层speed仅作为旧汇总（总源/总口播），具体提示按stages。Node mediaReport必须显式保留新增分段与验证字段。报告通过ffprobe/必要解码核验实际输出，不把plan原值冒充实测。有效PCM、末词、末字幕必须完整覆盖；计划视频结尾满足 `0 <= videoEnd-pcmEnd < 1/30秒`（浮点微小容差）；实际帧数必须等于totalFrames。AAC呈现/解码padding单独记录并核验，不能只查容器format.duration，也不能接受旧0.2/0.25秒宽松阈值。

## 5. 任务schema2、归档及封面

新制作写 `meta.json format:'studio-task',schemaVersion:2`，保留现有settings/assets/assetHashes/artifacts/templateRef/status结构，新增：

```js
{
  project:{/* 第2节工程；source.token对应sources[].id */},
  sources:[{id,relative,name,size,sha256}],
  narration:[{
    stageId,key,sampleRate,sampleCount,
    rawRelative,pcmRelative,eventsRelative,manifestRelative,
    hashes:{raw,pcm,events,manifest}
  }],
  timeline:{version:1,sampleRate:48000,fps:30,totalSamples,totalFrames,stages:[/* 样本/帧/倍率 */]}
}
```

- 每个已授权源去重一次，放 `原片/source-<UUID>.<ext>`；逐段四个准备产物放 `任务素材/voice-<stageId>.<role>.<ext>`，继续二级白名单。不同阶段同键可为简单归档各留一份，不为少量磁盘重复再建复杂去重层。
- 源及真实音频/事件/manifest全部经现有prepareAndCommit复制并校验；归档完成前持有内容引用。完成后媒体只读本任务文件，不依赖缓存或其他任务。script是各段口播按顺序合成的口播稿文件，工程才是编辑事实。
- `sources[].id`保存当前源token的稳定UUID值；此值本身不构成文件授权。打开已验证任务后，主进程从safeFile解析并在新epoch重新注册，可重新生成token并一次性映射工程；不可直接相信来自IPC的持久化引用。
- v1及无版本legacy只内存适配一段，旧主记录原字节不改；重新制作另建v2。schema>2或未知project.version只读，保留已有产物查看/导出；双主记录、损坏记录继续拒写。缺源不阻止查看已有成片。
- 封面source新增 `version:2`：延续kind/original_seconds/final_seconds/image_ref/snapshot，加 `stage_id`和`source_id`；source_id为sources条目id，original_seconds是源文件绝对时间。原片封面按明确阶段/源解析，删所选阶段返回缺源错误，不能静默换首段。v1 single-source原样支持；上传图和成片选帧沿用既有规则。
- Node cover-source及Python platform_assets同步兼容v2；发布页当前原片选择必须与封面stage_id关联，避免把旧selectedVideo当首段来源。
- 顶层任务状态仍running/completed/cancelled/failed；准备细阶段通过progress新增 `narration`，首页状态无需扩大。归档提交前失败/取消清本次临时目录；提交后失败/取消保留可见任务。清理失败沿用可重试归档残留，不扩权删除外部源。

## 6. 唯一文件所有者与并行实施边界

| 执行者 | 独占可写范围 | 禁止越界 |
| --- | --- | --- |
| Node业务Agent | 新 `desktop/core/project-model.cjs、narration-service.cjs、timeline-plan.cjs`；既有 `task-service.cjs、task-repository.cjs、cover-source.cjs`；新增相应Node测试 | 不改main/preload/App/runtime/Python；接口调整先通知主控 |
| Python媒体Agent | 新 `narration_prepare.py、multistage_media.py`；`subtitle_timing.py、platform_assets.py、voice_service.py`（必要兼容）、`backend_entry.py`、`desktop/core/runtime-locator.cjs`及新增对应测试 | 不改Node业务、App；tts_provider保持现有契约，确需改先通知主控 |
| Vue编辑Agent | 新 `src/stages/*`，包括组件/主题下拉/格内编辑/草稿历史和样式 | 不改App.vue、既有页面、main/preload/反馈工具；通过props/emits集成 |
| 主控 | `desktop/main.cjs、desktop/preload.cjs、src/App.vue、src/settings/ArchiveProgress.vue`；测试harness/旧测试依赖更新；文档、构建、整体验收 | 不覆盖其他Agent正在编辑的文件；必要调整移交所有权后串行处理 |

Node `createTaskService`可注入narration服务，新增多阶段请求接受 `{project,sources,narration,settings,assets,...既有字段}`；这里sources是主控已解析的受控描述（含token/file/metadata），不是前端路径。旧 `runTask({sourceVideo,script,...})`可保留单段回归适配；正式多段入口不能回落旧TTS媒体路径。Node负责归档前再次校验匹配内容及生成唯一timeline，并在归档后构造第4节计划。

Vue冻结入口 `src/stages/StageEditor.vue`，**工程、选中阶段、语音运行状态及历史由App根实例持有**，不能在组件mount时重建或在create/publish切换时丢失。组件通过 `v-model:project`、`v-model:settings`、`v-model:selected-stage-id` 受控接入；settings沿用voice/rate/tts及字幕字段，不另外维护一份与App竞争的全局设置。额外props为 `sources,narrations,locked,voiceOptions,canUndo,canRedo`；sources/narrations按token/stageId索引。

emits固定为 `update:project,update:settings,update:selectedStageId,select-video,prepare,audition,split-request,undo,redo,error`。prepare参数 `{stageId}` 表示一段，`{all:true}` 表示待更新各段；audition/select-video参数 `{stageId}`；split-request参数 `{stageId,playbackSample}`，播放样本为本段局部值，使用真实splitPoints。root通过 `@prepare` 等事件异步调用真实API，pending/失败只通过narrations回传，组件不模拟进度或自行调用Provider。真实prepare、源授权、拆分校验归主控接线。

Vue Agent提供 `src/stages/useStageDraft.mjs` 供App setup只实例化一次：最低导出 `useStageDraft(initialProject)`，返回project/selectedStageId/canUndo/canRedo/dirty refs及commit/undo/redo/reset方法；commit提交一次完整编辑快照，reset用于已授权新建/加载并清历史。root可用computed setter把v-model更新交给commit；undo/redo后由root按内容键重新绑定运行状态并提高相关speechRevision，不能由历史恢复旧请求。组件内部只保留临时输入和播放DOM状态。若集成需更多参数，主控可在实施记录一次补充，不改变以上数据事实与所有权。

既有Toast及V12下拉/间距复用；6段以内弹性等分无原生横纵条，超过6段隐藏条横滑。自定义下拉必须有键盘与焦点回归。主控还需保护未生成草稿：新建/打开另一任务/关闭前dirty确认，侧栏往返保留；不另造跨会话自动保存工程功能。

## 7. 验收门槛、未决事实与回滚

业务开发可立即按本合同并行。必须留下以下可追溯证据后才可宣称阶段5交付：

1. Node受控Provider调用计数：A/B/C首次各1次，改B只新增B，失败只重试该段；标签/源/顺序不加TTS；同键、坏缓存、取消、改单/删段/新epoch、撤销迟到均验证。准备后正式渲染TTS调用数为0。
2. 样本与媒体：0.49/0.5/2.5/2.51四边界，非整帧累计、零帧拒绝，至少三种可辨源与有效区间，真实帧数及末词末字幕完整；AAC实测值与PCM计划分别保存。
3. 至少三段真实在线Edge口播生成实际MP4；修改B后复用A/C的key与WAV摘要，试听WAV与归档/成片输入摘要一致。保留Provider真实调用记录、每段原始MP3/PCM/事件/manifest、计划和报告；离线夹具不能替代。
4. 真实句界拆分和增删/编辑/分割撤销重做；UUID及绑定正确、恢复不复活旧请求。视频替换/复制/粘贴不改目标文字/语音，输入框快捷键不被劫持。
5. 归档取消提交前后、清理重试、旧/未来任务字节保护、缓存/外部源移除后任务自给；封面明确源，旧成片导出回归。
6. 隔离Electron运行截图与交互：Enter/blur/Esc/IME及失焦后下一次点击、真实视频定位播放、失败与重试、倍率提示、3/6/>6段、最小840×650及125%/150%。沿用隐藏测试壳；新backend类型显式替换，普通UI测试不能意外联网。
7. 完成构建后复用人工验收根 `a70c744f-d096-43bc-98dc-1ba93c26ba96` 启动当前正式入口/真实后端并保持打开，保留数据，不安装依赖、不接管用户界面、不覆盖正式安装包。

尚待实现后实证：真实中文/英文/数字/UTF-16跨度与Edge事件对齐，AAC呈现终点，旧尾差彻底消除。均为明确测试门槛，不是再次向用户索要授权的前置问题。主控已报告基线VM测试7项因前轮反馈import依赖剥离而失败；其修补由主控完成，不能把它们伪记为本次业务回归。

回滚条件：任一请求污染新稿、丢词/截口播、源错绑、归档越权/缺产物、旧任务被覆写、基础UI明显回退时停止交付并修复。回滚仅按开工快照恢复本次阶段5差异，保留既有阶段1–4打磨及设计/测试资料；新schema2在旧应用中只读未来任务，不降级覆写。禁止reset/clean覆盖未知改动。完成后待用户人工验收；不自动提交、合并、push或启动阶段6。
