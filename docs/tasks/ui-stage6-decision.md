# 阶段6独立裁决与实施合同

> 最新用户验收修订：制作页声音同步试听改为固定示例、不依赖阶段，见[声音试听修订](ui-stage6-sample-audition.md)。本文原全稿音频API保留用于实际稿件/生产与边界合同；当前UI示例入口以修订为准，其他时间线/转场/输出约定不变。

- 日期：2026-12-02；角色：阶段6新上下文独立裁决者。任务 UI-06-01、UI-06-02、UI-06-03，L3 的第三方裁决环节。
- 项目工程：`src/app/`；基线 `3cf1e2ad2be30c674443e83d26ca63ca86c3c231`，分支 `feat/ui-stage6-audio-transitions`。
- 输入：完整读取 `ui-stage6-brief.md`、独立原件 `ui-stage6-analysis-a.md`、`ui-stage6-analysis-b.md`，以及正式 `../development-plan.md` UI-06、3.1/3.2、H3/H5、A3/A7/A8；实查下述源码。阶段5已验收、提交、合并，用户已启动阶段6，旧“待验收/未授权”是沿革。
- 本角色只写本裁决；未改正式业务代码、未提交/合并、未联网/TTS、未操作桌面或运行可见窗口。本文件是可直接开发的合同，不是阶段6已经通过的验证报告。

## 1. 裁决与证据

采用组合方案：明确的新工程与任务版本、保留旧严格校验分支；Node 负责唯一采样/帧计划；Python 用逐边界纯视频小片执行转场；音频、字幕、标签不进入 xfade。混音试听、边界预览和正式成片调用同一 Python 混音函数。

| 证据 | 裁决及原因 |
| --- | --- |
| `desktop/core/project-model.cjs` 的 normalizeProject 只识别 project1，但 transition 直接透传；`task-repository.cjs` 的 inspectEntry 会先识别 schema>2 或 project!=1 为 future，然后才验证旧 timeline | 新写 schema3/project2/timeline2。外壳与工程分别有可识别的能力边界；只加工程字段且保留 project1 不足以防止独立旧消费者忽略新语义。两个版本一起升级并不增加第二套新渲染实现，仍只有旧分支与新分支。 |
| `timeline-plan.cjs` 用累计样本 nearest 与末尾 ceil，拒绝非30fps；仓库重算和 task-service 报告核验也写死30 | 保留采样时钟与旧 timeline1；新增 timeline2 的30/60fps。不做逐段 duration round。所有调用点与归档恢复一起调整。 |
| 正式计划3.2明确“转场时长……默认不超过相邻较短阶段一半” | 采用 B 的半段预算。A 的 `2*floor(L/2)` 可允许接近整个短段，虽能证明不重叠，但扩大已确认时长政策，故不采用。 |
| Python 目前每段 video-only 后 concat；标签提前烘入，字幕最后叠加；旧 PoC 五动效只有119帧而无转场120帧 | 采用 A 的逐边界小片，所有普通区间与小片按整数帧覆盖全局 `[0,T)`。更容易逐边界核验/取消，且限制同时解码器数量；接受临时文件/编码开销。不采用整条不断累积的 xfade 大图作为本轮首选。 |
| `stage-session.cjs` 已有 owner/epoch 与逐段key保护，但 timeline 异步末尾只复核epoch；sync只记语音参数 | 新预览必须增加完整后期快照签名和 request 身份，不能把 speechRevision 当混音修订。保留已有语音key不变。 |
| `multistage_media.py` 现有口播PCM完整拼接、BGM loop/旧speed/淡出、AAC尾覆盖检查；无共用限幅 | 保留底座，抽同一混音函数，关闭 amix 自动归一/limiter 自动抬音量，实证延迟补偿和首尾标记。 |
| 正式UI的现有 preview/voice/subtitle 三列和 V12 基线 | 在现有声轨/右侧面板补紧凑控制，不重排整体布局，不恢复音乐倍速控件。 |

放弃 A 的 project1 新写法和宽窗公式；放弃 B 的720P候选档位与优先长链执行。采用既定1080/1440/2160档位，真实测试决定可开放组合。两份分析一致的意见仍须以下真实媒体门槛验证。

## 2. 冻结的数据版本和名称

| 对象 | 本轮新写 | 旧读取 / 保护 |
| --- | --- | --- |
| 任务meta | `format:'studio-task', schemaVersion:3` | legacy task.json、schema1、schema2保留原严格规则，不读时改写 |
| 工程 | `project.version:2` | project1仍按旧语义读取；显式恢复编辑/新生成时在内存 upgrade |
| 时间线 | `timeline.version:2` | timeline1固定30fps、无执行转场；不能用v2规则重判旧任务 |
| Python媒体/音频计划 | `version:2` | 原媒体plan1按原30fps合同可读，拒绝不认识的未来版本 |
| 媒体报告 | `version:2` | report1保留旧展示；新任务必须核验report2 |
| 预览manifest / 混音算法 | `version:1` / `mixVersion:1` | 独立命名空间；以后算法改变必须换mixVersion/cache key |
| 配音request/manifest/events | 仍为1 | 不改 narration key、PCM及事件合同 |
| 素材库/成套模板 | 仍为2 | 仍恰好 voice/subtitle/music/cover/videoAspect 五项 |

新增制作设置沿现有 `settings` 平铺，不能同时增加另一份 `project.audio/output` 事实：

```js
voiceVolume: 1,             // 有限number，0..1，配音后期增益
outputResolution: '1080p',  // '1080p' | '1440p' | '2160p'
outputFps: 30               // number 30 | 60，拒绝字符串
```

既有 `volume` 仍为BGM增益（0..0.5，默认0.15）；`musicSpeed` 仍为0.5..4，默认1；`musicFadeOut` 仍为0..5秒，默认1.5；`music` 仍为是否启用。旧非1x值完整保留与执行，UI只读提示。新增设置不进入 voice 配置、配音key或成套模板快照。套模板只套原五项，保留 voiceVolume、输出档位/fps及工程转场。

project2 每阶段固定出边界字段：

```js
transition: {
  mode: 'none',             // none|fade|slideleft|slideup|zoomin|wipeleft
  durationSeconds: 0.5      // 有限number，0.1..2；保留请求值
}
```

project2 缺字段使用上述默认；非法枚举、数组、NaN/Infinity、未知 transition 对象字段拒绝。最后阶段规范为 mode:none（保留合法请求秒数），无虚构尾边界。project1缺失/字符串none/历史透传值按旧引擎“不执行转场”的语义读取，不因v2白名单把旧归档判坏。`upgradeProject(project1)` 显式生成project2且旧出边界为none，原归档字节不动；project2 upgrade是幂等。`normalizeProject`支持读取1/2但不暗中把读取升级，未知更高版本拒写。

schema3严格要求project2/timeline2；schema2严格要求project1/timeline1/30fps。schema/project/timeline/report已知版本之外的更高**有效整数**优先归类future，可查看/导出已有产物，禁止编辑、删除及更新meta；坏类型、负数和内部不一致仍为corrupt。快开“眼睛”继续只用元数据与已有产物，不解码全部媒体、不hash全部素材、不restore编辑会话；完整hash校验留在显式恢复/生成。

## 3. Node唯一时间线与转场执行合同

保留 `buildTimeline({project,narrations,fps=30})`。project1只支持30且返回version1；project2允许30/60且返回version2。内部边界 `B_i=floor(C_i*F/48000+0.5)`，总帧 `T=ceil(N*F/48000)`；累计整数乘积须安全。阶段核心长 `L_i=endFrame-startFrame`，零帧定位拒绝，一帧允许但只能硬切。

每个真实边界按以下唯一公式：

```text
q = floor(durationSeconds*F + 0.5)
d = mode==none ? 0 : min(q, floor(min(L_left,L_right)/2))
若 d<2：effectiveMode=none，effectiveFrames=0
否则：preFrames=floor(d/2)，postFrames=d-preFrames
startFrame=B-preFrames；endFrame=B+postFrames
```

转场窗口半开；断言中段的上一边界post+下一边界pre<=L。请求不被短段钳制回写。timeline2沿用原顶层 sampleRate/fps/totalSamples/totalFrames/stages/cues/warnings，增加 `transitions`（长度n−1，顺序与project一致）：

```js
{leftStageId,rightStageId,mode,requestedDurationSeconds,requestedFrames,
 effectiveMode,effectiveFrames,preFrames,postFrames,
 boundaryFrame,startFrame,endFrame,
 reason: null /* | 'SHORT_STAGE_LIMIT' | 'TOO_SHORT' */}
```

none时有效帧/半窗为0，start=end=boundary，reason=null；非none被限制但仍>=2为SHORT_STAGE_LIMIT；不足2为TOO_SHORT。阶段字段继续原有id/key/sampleCount/startSample/endSample/startFrame/endFrame/speed。归档timeline不存完整cue payload，保留整数边界与全部transitions；Repository按同一buildTimeline重算逐项比较，不只比总长。

Python执行器必须：先按原区间及真实配音倍率生成严格L帧的无标签/字幕/音频core；每边界取左尾pre+克隆末帧post，与克隆右首pre+右头post，两输入各d帧，从PTS0/timebase1/F做offset0 xfade；精确得到d帧。普通区间扣上边界post/下边界pre，零长普通小片跳过。所有输出chunk按全局frame覆盖`[0,T)`，无缝无重叠。允许为FFmpeg EOF端点补已证明必要的一帧输入克隆，但每块输出仍必须精确计划长度，不允许不断补最终尾帧掩盖内部错位。

映射固定为 none=cut、fade=fade、slideleft=slideleft、slideup=slideup、zoomin=zoomin、wipeleft=wipeleft。字幕/贴字底框在全部转场后按绝对采样事件叠加；标签按全局stage帧窗硬切后叠加，不能参与画面缩放、透明或滑动。任何音频不得进入xfade/acrossfade，不截音、不变速口播、不用-shortest或全局-t掩盖漂移。

转场选择以leftStageId定位；插入/重排出边界随左阶段，拆分把原出边界移至右新段，新边界none。应用全部仅改n−1条真实边界，一次历史commit/撤销；每边界独立计算实际值。选择失效后清空/重新定位，不能复用数组下标缓存。

## 4. 共用混音与Python计划接口

仍使用 `runtime.backend('stage-media', args)`，CLI互斥动作固定 `--probe`、`--plan`、`--audio-plan`、`--boundary-plan`，后三者均带 `--output`，输出目录必须是本请求全新自有目录。不得另开新backend类型或让renderer传路径/滤镜。可新增Python共用模块；如新增则更新现有冻结/打包资源清单，不安装依赖。

正式MediaPlan2沿原计划结构，增加顶层 `purpose:'production'`、`width`、`height`、`transitions`，fps实际传入；settings带上述新字段，其余stages/source/narration/assets保持原名。Node和Python分别推导尺寸、累计边界、预算并比对，不能信任请求像素。Python plan1保留旧验证分支。

AudioPlan2是独立校验分支，**不强制源视频、fps或宽高**：

```js
{version:2,purpose:'preview',sampleRate:48000,totalSamples,
 mode:'voice'|'music'|'mix',durationBasis:'project'|'track-preview',
 window:{startSample:0,endSample:totalSamples},
 settings:{voiceVolume,music,volume,musicSpeed,musicFadeOut},
 assets:{musicPath:null},
 stages:[{id,text,startSample,endSample,
   narration:{key,sampleCount,rawPath,pcmPath,eventsPath,manifestPath}}]}
```

voice/mix和已就绪全稿music使用durationBasis:project、完整有序语音事实；scope=stage仅改变window，不改变全稿混音相位。未有完整口播时，music独立试听允许stages:[]、durationBasis:track-preview，长度为min(10秒,该曲目按旧speed处理后的真实时长)，由Node受控probe确定并换算整数样本；UI明确“音乐预览”，不称全稿同步。music独立试听不能请求TTS。music关闭/缺失时独听音乐返回定位错误；mix关闭音乐仍能生成voiceVolume真实生效的一路。

共用混音函数先完整顺序拼接原PCM成voice.wav（精确N个48k单声道s16le样本），然后配音增益、音乐旧speed/loop/增益/整稿结尾淡出、amix normalize=0 duration=first、共同限幅、输出mix.wav。限幅起点采用 `alimiter=limit=0.95:level=false:latency=true`；实现者必须通过脉冲证据证明补偿后无起始偏移/吞尾。若该滤镜不能满足样本位置，必须在同一函数内改成经验证的确定性无延迟限幅，更新mixVersion；不能移除限幅后交付。s16量化容差单列，低于阈值的0.5增益须保留实际约半幅。

完整混音后才按window裁**试听副本**，不得先切口播再限幅，否则边界lookahead与成片可能不一致。正式输出消费同函数mix.wav，只AAC编码一次；保留未混voice.wav和mix.wav证据。完整预览与正式mix PCM应一致；AAC字节不作为相等标准。无BGM、配音0增益也须等长有效静音。音乐fade始终以全稿终点为基准，边界预览不能从曲首重新播或重做尾淡出。

Audio CLI stdout JSON：`{version:2,sample_rate:48000,total_samples:N,sample_count:windowLength,global_start_sample:window.startSample,mix_version:1,mix_sha256,peak,voice_volume,bgm_volume,bgm_speed,bgm_fade_out_seconds,duration_basis}`；文件固定为audio.wav（窗口副本）、mix.wav（完整混音）、voice.wav（有口播时），报告为report.json。stdout不混进度文字，真实进度写stderr。

BoundaryPlan2为完整MediaPlan2加 `purpose:'preview'` 及 `window:{startFrame,endFrame,startSample,endSample}`、`leftStageId`、`mode:'mix'`。窗口由全局选中transition的start/end向两侧各扩F帧并限于[0,T]；startSample=startFrame*48000/F，endSample=min(N,endFrame*48000/F)。30/60可整除48000；不能重新round相邻两段的局部时间。只执行与窗口相交的全局chunks/标签/字幕，最后将PTS与字幕时刻减窗口起点；复用正式core/transition函数，而不是另一份近似CSS/FFmpeg链。窗口里若有邻近其他转场也照全局计划执行。

边界输出为final.mp4及report.json，报告同时给 `global_start_frame/global_start_sample/local_boundary_frame/window_frame_count`；前端收到videoUrl，实际小预览宽高明确报告。音频window必须等于同全稿mix的对应样本。

## 5. 输出规格与轻量预览guard

正式默认1080p/30，五种既有画幅，档位为短边口径，不新增720P：

| 画幅 | 1080p | 1440p（2K） | 2160p（4K） |
| --- | --- | --- | --- |
| 9:16 | 1080×1920 | 1440×2560 | 2160×3840 |
| 16:9 | 1920×1080 | 2560×1440 | 3840×2160 |
| 4:3 | 1440×1080 | 1920×1440 | 2880×2160 |
| 1:1 | 1080×1080 | 1440×1440 | 2160×2160 |
| 3:4 | 1080×1440 | 1440×1920 | 2160×2880 |

全表每格可30或60 CFR，作为实现能力上限；必须对每个UI开放组合真实编码/解码核验。没有通过的组合禁用或不列，不能静默回退1080/30，也不能拿轻预览尺寸冒充输出档位测试。UI同时显示实际W×H；“2K/4K”不能隐去方图等真实尺寸。

为避免4K边界试听慢，允许preview采用严格固定短边360表：9:16=360×640、16:9=640×360、4:3=480×360、1:1=360×360、3:4=360×480。用360而非任意320取整，可保持所有既有画幅的精确偶数像素比例。**fps、采样计划、转场窗和标签字幕参数不变**，只按同一比例缩放绘制尺寸。BoundaryPlan2顶层width/height取此表，settings仍保留选中的生产resolution；Python仅在 `--boundary-plan && purpose==='preview'` 下接受这一派生尺寸。`--plan`只接受purpose:production与生产尺寸，严禁接受preview规格。Node输出规格模块与Python镜像表做全表契约测试；renderer用桥接能力表或同表受测镜像，不自行推导另一口径。

媒体report2沿原snake_case字段，新增/保留：实际width/height/fps、实际r_frame_rate/avg_frame_rate/time_base、total_samples/total_frames、video_frame_count/video_end_seconds/audio_presented_end_seconds/audio_decoded_sample_count/pcm_end_seconds/tail_error_seconds、subtitle_end_sample、全部逐段事实与transitions、mix_version/mix_sample_count/mix_sha256/voice_volume/bgm_volume/bgm_speed/bgm_fade_out_seconds。转场report行可沿用timeline camelCase键以便逐项精确比对，外层名固定transitions。字段须来自实际probe/解码或已实测混音，不能把请求原值当实际测量；Node sanitizer保留并核对所有必需字段。

## 6. Node、preload、前端预览合同

不改变现有扁平stageRequest习惯。扩展 `syncStageDraft` 的请求保存完整production设置及previewRevision；语音fingerprint仍只含原合成相关字段。新增renderer API：

```js
prepareAudioPreview({...stageRequest,requestId,previewRevision,
  mode:'voice'|'music'|'mix',scope:'full'|'stage',stageId?})
prepareBoundaryPreview({...stageRequest,requestId,previewRevision,leftStageId})
cancelPreview({draftEpoch,requestId,previewRevision})
onPreviewProgress(callback) // 返回unsubscribe
```

identity为`{draftEpoch,requestId,previewRevision}`：epoch为非负安全整数（既有初始化为0），revision为正安全整数，requestId为UUID；owner由IPC sender隐含，renderer不可指定。scope=stage时stageId必需且存在；boundary默认全稿mix模式，返回scope:boundary。每次影响该预览的编辑先停止播放器、递增previewRevision、同步新快照并取消旧请求；增益input可250ms去抖，结束change立即提交，不在每个input启动FFmpeg。

Node服务接口固定：

```js
createPreviewService({userDataDir,runtime,runner,mediaUrl,revokeUrl,
  getEpoch,isBusy,resolveSnapshot,send})
// 返回 {prepareAudio(request,owner),prepareBoundary(request,owner),
//       cancel(request,owner),retire(owner?),close()}
```

`resolveSnapshot(request,owner)`由main注入，调用Node所拥有的 `stageSession.previewSnapshot(request,owner)`，然后合入当前已授权音乐/字幕素材；返回以下**主进程内部对象**，不跨IPC：

```js
{owner,draftEpoch,previewRevision,project,settings,sources,narrations,
 timeline, // boundary为timeline2；audio无需源视频，可为null
 assets:{musicPath,subtitleMaskPath},assetHashes:{music,subtitleMask},
 snapshotKey,            // Node规范化完整内容sha256；包含实际key/hash/顺序
 isCurrent:()=>boolean,  // 复核owner/epoch/current快照及main素材授权仍一致
 release:()=>void}      // 释放narration hold等引用，可幂等
```

`previewSnapshot`只resolve/adopt当前有效逐段产物，不调用prepare/TTS；voice/mix缺段返回NARRATION_NOT_READY和stageId。main提供受控授权文件、内容hash及自身authorization修订复核；禁止从renderer对象接收assets路径。服务在异步resolve前后、入队执行前、返回URL前均复核isBusy/epoch/isCurrent及当前request对象身份；不得因同epoch而采用迟到结果。sync引入完整快照签名；原timeline异步也应补同内容快照终检。

成功返回统一：

```js
{draftEpoch,requestId,previewRevision,cacheKey,cacheHit,
 scope:'full'|'stage'|'boundary',mode:'voice'|'music'|'mix',
 durationBasis:'project'|'track-preview',
 audioUrl?,videoUrl?,sampleRate:48000,sampleCount,
 globalStartSample,globalStartFrame:0, // 音频非帧窗可用0；边界为真实全局帧
 fps?,width?,height?,frameCount?,localBoundaryFrame?,
 effective:{voiceVolume,volume,musicSpeed,musicFadeOut,transition?}}
```

audio只audioUrl，boundary只videoUrl；一个有效HTMLAudio或HTMLVideo作为时钟，不用两个播放器同时play。progress带相同identity及phase/message，仅真实准备/混音/画面/完成或FFmpeg真实time；错误响应带相同identity、error/code及stageId可选，取消/过期不会触发自动重播。

同owner仅一个有效预览，音频与边界互斥。新请求使旧请求失效、abort并等待进程树退出；正式生成先占running门禁、取消预览并await退出后启动媒体；期间拒绝prepare，cancel在busy与epoch已切换时仍可按owner+request身份取消旧请求，不被stageCall忙碌门禁挡住。切任务/新建/返回首页/卸载/关窗/开始生成都retire，撤URL；revoke后不采用旧progress或结果。普通眼睛快看不得触发restore/新草稿或阻塞完整源校验。

缓存位于userData独立preview-cache，按request临时目录写入，校验manifest/hash/真实样本帧数后原子提交。键包含mixVersion/有序语音key+PCM hash+样本数/两路增益/音乐内容hash+speed+fade/mode及全局window；boundary再含相交素材hash/区间/倍率/全局帧窗/有效转场/fps/实际preview尺寸/字幕标签配置/渲染版本。音频键不含fps/转场/标签/封面；这些改变不重新TTS，也不应无谓重混纯音频。规范默认容量512MiB、最多32条、7天未用可回收；保护活跃执行/播放hold，仅清自身缓存。取消不删有效缓存、归档或其他进程锁，不能命中半文件。

## 7. 文件所有权与接续顺序

| 所有者 | 独占正式文件 | 验证文件 / 交接 |
| --- | --- | --- |
| 根集成Agent | desktop/main.cjs、desktop/preload.cjs、src/App.vue、src/stages/StageEditor.vue、src/stages/stage-model.mjs、src/stages/useStageDraft.mjs及相关CSS；项目状态文档 | 前端模型、IPC集成与隔离UI；消费Node/Python约定，不并行改它们文件 |
| Node核心开发Agent | desktop/core/project-model.cjs、timeline-plan.cjs、task-repository.cjs、task-service.cjs、cover-source.cjs；desktop/stage-session.cjs；新增desktop/core/output-spec.cjs、preview-service.cjs及所需纯计划模块 | Node逻辑/版本/竞态/缓存测试；明确导出与factory给root；不碰main/preload/Vue/Python |
| Python媒体开发Agent | multistage_media.py及必要新增共用音频/转场Python模块；实际需要时同属媒体职责的冻结资源清单 | 新Python真实音频/转场/输出测试；不碰Node/Vue，不改变五项模板/全局media_prototype尺寸默认 |
| 独立审查/独立测试Agent | 不改正式源码 | 分别写review/test报告和独立验证脚本；问题交原所有者修复后复审复测 |
| 本裁决Agent | 仅本文件 | 不实现、不承担自写自审或自写自测 |

新增模块名称若因现有目录需微调，由同文件所有者书面同步导出接口；字段/版本/时钟政策不得各自另起名称。root调度同一时刻每文件只有一个writer。实现顺序：版本/输出/纯计划契约 → 共用mix与预览取消 → UI独立/同步试听 → 逐边界转场与预览 → 输出报告/恢复闭环 → 独立源码审查 → 独立媒体/UI测试。不得省略独立门槛或先交“设计演示”代替真实业务。

## 8. 必过验证与可交付门槛

以下均为待执行，不把本裁决中的代数或旧PoC当测试通过：

| 单独检查项 | 必须证据与通过线 |
| --- | --- |
| 版本/恢复 | legacy/schema1/schema2旧任务严格可读；project1/timeline1原样规则；schema3/project2/timeline2恢复所有新设置。未知更高schema/project/timeline/report为只读，拒写/删。旧meta字节hash不变，眼睛无需逐文件hash或restore。 |
| 五项模板/缓存 | 库version2五项不扩；默认仅新建；旧speed .5/1.5/2/4保留。A/B/C就绪后改增益、BGM、转场、fps、尺寸、标签、排序，Provider增量0；改B文案仅B增量1、C失败重试仅C。 |
| Node数学 | 30/60；奇偶转场帧；默认.5秒；零帧拒绝；1/2/3/4帧中段两边转场；所有半窗不交叠；chunks精确覆盖[0,T)，恶意枚举/浮点/未来版本/伪造报告被拒。 |
| 真实混音 | voice/music/mix，0/.5/1配音、0/.15/.5音乐，无音乐/音乐失效/循环/旧speed/fade0/1.5/5。mix WAV恰N样本，低幅增益按比例、峰值限幅、首/边界/尾脉冲原采样点，尾词完整；full预览与final mix PCM一致，窗口对应全稿采样一致。 |
| 至少4段3连续边界 | 30和60分别生成真实成片；五动效各做连续三边界或以覆盖表证明所有模式连续可用。色彩/移动标记/帧号与逐段频率/脉冲可辨，检查首段、每边界前/中/后、中后段、末段、尾音、末字幕/标签，不能只比总时长。 |
| 6段混5动效 | fade→slideleft→slideup→zoomin→wipeleft，30/60全程；非整帧样本如34225/43153/49777/1601/48001/60107，另含1至4帧极短段；混输入12/24/25/29.97/60及可本地合成的VFR、非0入点、混画幅。输出每个边界保持全局B，不能随序号漂移。补none与动效混接用例。 |
| 音画尾部 | 实际解码帧数=T=ceil(NF/R)；`0<=videoEnd-N/R<=1/F`（浮点只容1e-7）；AAC呈现完整覆盖N，padding单报，不截音凑长；最后cue与标签帧完整。首/边界/中后/末端标记相对统一时钟误差<=一输出帧，量化内部边界应<=半帧。 |
| 边界预览一致 | 同全稿global窗与mix采样比对，BGM不重启；有效mode/窗与正式一致。低分辨率只允许预览guard，生产入口拒绝。不同编码尺寸可用帧标记/图像特征，音频PCM做精确比较。 |
| 每个开放输出组合 | aspect×resolution×fps每一项真实成片+ffprobe实际W/H、avg/r帧率+完整解码PTS/帧数；全表开放则30组。最大开放组合额外4段压力片与取消，记录耗时/资源/进程退出；未验证项不开放。 |
| 取消/迟到/资源 | 慢请求期间同epoch改稿/音量/音乐/转场/fps、删段、撤销重做、切任务、新建、快速重复点击、开始生成、返回首页、退出。owner/epoch/request/revision/snapshot联合保护，旧结果不播放/污染；取消等待进程树退出、无本请求半文件/遗留进程，保留有效缓存和归档。 |
| 隔离真实UI | 生产dist，hidden/muted独立Electron harness；真实操作三种试听/两路增益/进度取消/边界选择预览/应用全部一次撤销/短段实际值/输出恢复；1536×900、840×650、125%/150%截图与交互；保留封面/下拉/Toast/自适应与眼睛快开。 |
| 数据边界 | 只在隔离tests/.cache及自有profile写入；不访问真实人工profile作测试输出，不恢复用户删除的样例。原片只复制且前后hash不变；真实任务/库/凭据/导出无副作用，缓存清理后归档仍可独立重制。 |

真实媒体测试必须保存命令、当前commit/工作树、样本构造、逐边界帧与音频标记测量、报告和全程产物路径；UI保存截图。受控静音测试不能声称人耳听过扬声器。仅运行既有已安装Node/Python/FFmpeg及npm run build，不安装、不联网、不调用真实Edge/付费厂商。现工程没有npm test脚本，不虚报npm test。

交付逐条六项UI日志：窗口控制分层、底部无死白、同排卡片/分栏等高、表单单列对齐、冗余说明、列表/图标/分页统一；不适用明确注明，纯报告不冒充运行通过。阶段6只有实现、自检、独立审查和独立实测全部满足才能交用户验收；本阶段不自动提交/合并/push、不覆盖正式包、不进入阶段7。

## 9. 回滚与尚待实证

回滚点为3cf1e2a；回滚只恢复代码，不删除任务、原片、用户profile或历史缓存。新schema3由旧应用识别future并只看已有产物，不能降版本强行编辑。生成错误保留诊断与可重试状态，不暗降无转场/30fps。仅本合同计划过的短段退化允许none且有真实报告。

尚待开发实证：本机limiter补偿后的样本位置、各模式xfade端点与短段行为、30/60全部边界、全部开放档位的真实产物/性能/取消。这些是明确的技术验证事项，不是重新规划产品的理由。若某高档组合不能通过则收紧能力表并列明；若混音或转场硬门槛失败则本阶段不得标完成。没有新增需要用户决定的产品范围；不因历史待启动文字再索要阶段6启动授权。

## 10. 本角色实际核对记录

- 在基线源码执行无落盘Node检查：normalizeProject(project1)确实保留未识别transition对象，buildTimeline(fps60)确实拒绝；这分别支持显式新工程版本和全链路fps升级的必要性。
- 对30/60fps、阶段核心长度1..100帧的所有三段组合（合计2,000,000组）枚举正式半段预算，断言普通区间非负且普通区间帧数加转场帧数严格等于三个核心帧数之和，全部通过。此项只证明预算覆盖，不证明FFmpeg端点、动效画面或真实音画通过。
- 核对运行时既有stage-media映射确实指向multistage_media.py，backend-runner已有Windows隐藏后台进程树终止与等待close机制；新服务须复用，而非另开裸spawn逃逸取消。
- 额外定位到 `cover-source.cjs` 的 originalSourceRelative 对schema2有多阶段分支，schema3须纳入同一多阶段语义，不能掉回schema1单原片路径；该文件归Node所有者。main与Vue初始draftEpoch为0，预览校验接受非负epoch，不改变既有初始化约定。
- 本角色正式写入范围仅本文件。未运行媒体生成、UI、云端配音或真实用户数据测试；这些由后续实现及独立测试按第8节完成。
