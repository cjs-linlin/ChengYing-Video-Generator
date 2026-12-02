独立分析 B 已完成。只读核对了规则、计划、draft2、Node/Vue/Python及相关测试，未改文件、未运行写入型验证、未读取其他分析者结论。

建议采用“版本化工程 + Node 内容缓存 + Python 预备音频/按计划渲染”，保留现有单阶段后端入口供兼容回归；正式桌面新制作统一进入多阶段链路。无需引入依赖、数据库或新状态框架。

1. 已核实的切点与实际风险

- `desktop/main.cjs:656` 的 `start-job`、`793` 的 `load-task` 仍以全局 `selectedVideo`、单份 `script` 为事实来源；仅把前端扩成数组不能完成多段制作。
- `desktop/core/task-service.cjs:180` 附近的 `runTask` 仅归档一个 `原片/source.ext`，随后调用 `media --video --text`；Python会重新请求 TTS。因此直接扩展当前渲染循环会违反“试听/成片同一产物”和局部重试要求。
- `media_prototype.py:50–60、104–155` 以容器时长测音频，`speed_for`额外加0.1秒，输出无明确统一帧边界；这是本轮必须替换的时长路径。不能继续在每段调用该入口再拼接。
- `task-repository.cjs` 当前把任何版本大于1视为未来版本，当前记录只接受单个 `source`。新增v2任务必须同时更新读取、校验、定位及只读边界，不能只提高版本常量。
- `cover-source.cjs`及`platform_assets.py`都严格要求 `source_id === 'single-source'`；`freezeSource`取`data.inputVideo`。不一起改，多段封面会错误截取首段。
- `App.vue`及`ArchiveProgress.vue`只认识现有复制/渲染阶段；新增`narration`准备阶段后需一起更新进度、取消白名单与恢复状态。
- `tests/helpers/electron-ui-harness.cjs`默认替换了`voice`和`media`后端；它通过不代表真实Edge通过。新增后端类型也必须明确纳入隔离替换，防止离线测试意外联网。

2. 最小数据与IPC契约

建议新增纯Node `project-model.cjs`，集中校验、兼容适配及时间线，避免Vue和Python分别再算业务值。

```text
ProjectDraft {
  version: 1,
  draftId, revision,
  tagPosition,
  stages: [{
    id, label, text,
    source: { token, inSeconds, outSeconds },
    speechRevision,
    transitionOut: "none"
  }]
}
```

- `id`创建后不随排序、编辑、撤销改变。草稿`draftId`在新建/重新打开会话时更换。
- `speechRevision`是当前会话单调递增的竞态标记；撤销时不能简单恢复旧计数。历史只保存可编辑数据；就绪/失败/请求状态从当前内容重新绑定。
- 视频token由主进程授权注册，后端从注册表解析真实路径；不接受Vue传来的任意路径。
- 视频复制粘贴只复制token和区间。标签、文字、语音修订及准备状态不复制。
- 整体文字沿用现有30000字限制；缺稿、缺源、区间无效、未准备及零帧阶段分别返回可定位错误。

最小preload接口可为：

```text
selectStageVideo() -> { token, name, url, duration, width, height }
prepareNarration({ draftId, stageId, speechRevision, text, voice, rate, tts })
  -> { envelope..., key, audioUrl, sampleRate, sampleCount, events, splitPoints }
cancelNarration({ requestId })
start({ project, settings, ...existingPublishingFields })
```

`prepareNarration`返回原请求身份，前端仅在`draftId + stageId + speechRevision + 内容键`仍匹配时应用。Node缓存自身不写草稿状态，因此迟到内容最多成为可复用缓存，不可能覆盖新稿。

保留`selectVideo/start`旧调用兼容，进入主进程后适配为单阶段工程。默认模板仅`new-draft`套用，加载旧任务和单段重试不重复套用。

3. 缓存与逐段语音方案

新增Node `narration-service.cjs`与Python `narration_prepare.py`：

- Node负责内容键、并发/队列、取消、缓存验证、公开URL和固定引用；Python只做一次真实Provider合成、解码和事件对齐。
- 内容键包含精确有效文字、Provider、实现/缓存契约版本、音色、有效语速、时间信息需求及影响语音的公开配置。不要包含阶段ID、工程修订、排序、标签、BGM、音量或转场；不要纳入密钥。
- 建议阶段5始终请求时间信息，让“关字幕/重新开字幕”仍能句界拆分且不用重新TTS。
- 每项缓存保存`raw.mp3、voice.wav、events.json、manifest.json`；WAV统一为48kHz、单声道、PCM16，`sampleCount`从真实解码WAV帧数取得。
- 每次命中验证普通文件、路径归属、格式/采样参数、样本数及摘要；失败/取消临时目录不命中。先在本次拥有的临时目录完整生成校验，再原子提交整个目录。
- 单进程先用一条语音队列即可，UI仍分别显示排队/生成/就绪/失败；相同内容键共享在途工作。取消一个订阅不能杀死仍被其他段使用的同键工作，最后订阅取消才终止进程。
- 请求失败只改变对应阶段状态；重试走同一服务，已成功段不重刷。声音/语速变化使依赖它的各段分别失效，标签、源区间及排序只重算计划。
- 有容量/有效期清理，保护当前草稿、播放器及执行任务的引用。缓存项跨进程提交使用“目标已存在则验证获胜项、清理本次临时项”，不覆盖有效项；清理也需要占用保护，不能只依靠一个进程内的Map。

正式生成时先固定所有匹配当前内容的准备项，再由归档流程复制进任务；渲染只读取任务内WAV/事件。缓存清理、删另一任务均不能破坏已生成任务。当前ArchiveService只允许“原片/任务素材”两级目录，可保持这条规则，将语音放为`任务素材/voice-<stageId>.wav`等，避免扩大路径权限。

4. 时间、拆分与渲染契约

统一计划只用实际样本：

```text
startSample[i] = sum(sampleCount[0..i-1])
endSample[i]   = startSample[i] + sampleCount[i]
speed[i]       = (outSeconds - inSeconds) / (sampleCount[i] / 48000)
```

- 内部画面边界从累计样本量化为帧，末尾取向上覆盖，禁止“每段独立取整后相加”。阶段5固定内部输出30fps即可，输出参数界面留阶段6。
- 倍率保留原值；只在`speed < 0.5 || speed > 2.5`提示，边界含等号正常。不能因超界改倍率、改音频或隐藏阶段。
- Python按计划读取各段原片有效区间，清零PTS、按真实倍率变速、统一画幅/帧率，并以计划帧数补最后画面/裁画面。音频完全不随视频变速。
- 语音WAV按样本顺序拼成一条PCM，再编码一次AAC；视频单独拼接。避免同时拼音视频的concat自动补音频静默，亦避免逐段AAC编码引入多个延迟边界。
- 不用`-shortest`或裁口播解决尾差；最终视频必须覆盖完整有效配音及字幕。报告分别记录原始PCM样本、计划帧、实际视频帧、最终音频呈现终点，不能只看`format.duration`。AAC尾部呈现/解码差异需真实输出核验，不预先假定编码后样本数等于输入。
- 词事件先按100ns→样本换算，再加阶段全局样本偏移，最后导出SRT毫秒。超过真实音频范围或无法完整对齐原稿时明确失败，不静默吞末字。
- 全局标签位置进入工程计划，每段文字按该段画面边界出现；标签可用Pillow生成透明图后叠加，避免将任意文本直接拼入FFmpeg滤镜表达式。

句界拆分必须复用真实事件与原文字符跨度，输出`{charIndex, sample}`的内部候选点。播放头选最近有效句界；按`sample/sampleCount`把源区间映射为两个区间，文本按字符跨度拆分。前段保留原ID、后段新ID，两段继承标签，旧出场转场移到后段，新边界none。两段文字已变，重新合成；不要切旧WAV假装新语音。无事件、句界仅在端点、任一侧空稿/零区间时禁止拆分并说明原因。

5. 版本与归档兼容

建议新任务写`schemaVersion:2`，保留单份`meta.json`，不新增第二份事实记录：

```text
meta v2:
  project: { version, tagPosition, stages[...] }
  sources: [{ id, relative, name, size, sha256 }]
  narration: [{ stageId, key, wavRelative, eventsRelative, sampleRate, sampleCount, hashes }]
  timeline: { version, fps, totalSamples, totalFrames, stages[...] }
  settings/assets/artifacts: 沿用既有受限字段
```

- 多段可引用同一归档source，按已授权源去重复制；阶段区间只保存编辑事实。所有路径仍用Repository的`safeFile`解析。
- v1当前任务和无版本旧任务只做内存适配；已有成片查看/导出不要求原片存在。重新制作另建v2任务，旧JSON逐字节不动。
- v2未知工程版本、schemaVersion>2均拒绝编辑/写入，保留既有查看产物/导出能力；坏记录和双主记录继续拒写。
- 封面来源建议显式v2，原片来源记录稳定阶段ID与原片时间，Node按该ID找到源；旧v1继续严格接受single-source。Node和Python同步支持新结构。删除被封面选中的阶段时给明确缺源状态，不能静默换首段。
- 顶层任务状态仍保留running/completed/cancelled/failed，细分执行阶段走进度事件即可，降低首页与删除回归面。
- 取消后先等待所属后台及清理完成，再释放占用；不可后台仍写时删除临时文件。归档提交前取消清理本次临时目录，提交后取消保留可见cancelled任务。已有成片但封面失败沿用部分成功逻辑。

6. 可并行独占文件边界

建议先由主控冻结上述接口，再并行：

| 执行者 | 独占文件 | 对外依赖 |
|---|---|---|
| Node业务 | 新增`desktop/core/project-model.cjs、narration-service.cjs、timeline-plan.cjs`及对应Node测试 | 接受普通对象/受控路径，runner可注入；不改Vue/main |
| Python媒体 | 新增`narration_prepare.py、multistage_media.py`及对应Python测试 | 读stdin/计划JSON，只输出版本化结果；不决定草稿状态或缓存目录生命周期 |
| Vue界面 | 新增`src/stage-editor/*`、`useStageDraft.mjs`及页面样式 | props/emits或明确studio接口；不改主进程、Repository |

主控独占集成：`App.vue、main.cjs、preload.cjs、task-service.cjs、task-repository.cjs、cover-source.cjs、platform_assets.py、runtime-locator.cjs、backend_entry.py、ArchiveProgress.vue`。这些共享点串行修改，保留三项已验收UI修复。Python新增后台类型必须同时进入runtime locator及冻结后台入口，不能开发版可用、打包入口漏分发。

7. 适用验证及真实Edge方案

先用注入Provider做确定性契约，再做真实MP4，最后单独真实联网验收：

- Node：A/B/C首次3次；改B仅+1；C失败重试仅C；标签/排序/视频区间不增TTS；缓存损坏重建；同键并发；删除/撤销/改稿/新草稿后的迟到返回；取消与共享请求占用。
- 模型/时间线：0.49、0.5、2.5、2.51；非整帧样本长度、长串阶段累计边界；零帧拒绝；句界端点/无事件；增删、文字/标签、拆分→撤销→重做，恢复ID和内容且不恢复旧请求生命周期。
- 媒体：真实生成不同帧率/长宽/时长的合成源，验证区间、标签出现范围、所有阶段边界、末词及末字幕；解码检查PCM样本，ffprobe/逐帧检查实际视频帧；不能只查文件非空。
- 归档：所有语音/事件属于本任务，移除缓存及外部输入后任务产物仍可查看/导出；复制取消、提交时取消、配音/渲染取消、清理失败可重试；旧/未来记录字节不变。
- UI：复用隐藏静音Electron壳，新增后端替换必须显式接入；检查Enter/blur/IME/Esc、失焦后下一次点击、点击片段直接预览、复制粘贴不覆盖文字/语音、输入框文字快捷键不劫持、6段内无原生滚动条、多段横滑、主题下拉键盘、顶部Toast、最小窗及125%/150%。

真实Edge另用全新隔离目录和真实runtime，准备至少3段不同、带完整句界的中文稿，真实生成一次成片，记录每段内容键/请求数/WAV摘要/样本数/原片区间/倍率/起止样本/帧界/末字幕及尾差；修改B后再生成，证明A/C摘要复用、只新增B请求、正式渲染零TTS。网络失败按失败记录，不能替换夹具后仍叫真实Edge通过。

最终在保留`a70c744f-d096-43bc-98dc-1ba93c26ba96`数据的隔离桌面启动当前构建并保持打开；不要复跑prepare覆盖其指向、覆盖正式安装包或操作用户窗口。

8. 备选、未知项与回滚

- 备选“扩展media_prototype逐段TTS再拼接”改动表面较少，但破坏准备产物复用、重试与统一时间线，建议否决。
- 备选“语音及时间计算全放Vue”会产生两套时间线、路径及迟到状态逻辑，建议否决。
- 尚未实测：当前网络Edge可达性、AAC最终呈现尾部、真实WordBoundary对数字/英文稿对齐、本轮新后端接口的Electron隔离测试替换。应作为实现后的真实验证条件，不能先标通过。
- 回滚以本轮阶段5文件清单为单位恢复，保留未提交的阶段1–4修复及draft2；旧任务不迁移使数据回滚范围较小。v2任务在旧程序中应成为只读未来任务，而非被当v1重写。
- 此分析处于独立子Agent，只进行了自我反证；按技能约束未再嵌套审查、未调用外部CLI。请由主控第三方裁决后实施。
