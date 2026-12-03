# 阶段6独立分析B

- 日期：2026-12-02；角色：独立分析B。没有读取同组另一分析，没有修改正式代码，没有提交/合并/联网/调用TTS或控制桌面。
- 任务：desktop-v1.0 的 UI-06-01、UI-06-02、UI-06-03。用户本轮已接受阶段5验收后先合并再启动阶段6，项目旧文档“阶段6未授权/待确认”是历史状态，不构成本轮停止条件。
- 观察基线：工作区实际阶段5代码；交稿前已收到主控确认检查点3cf1e2a快进合并main并核对干净，现分支feat/ui-stage6-audio-transitions，且已独立阅读docs/tasks/ui-stage6-brief.md。本报告不把尚未实施的阶段6能力称为已完成。
- 已读取：工作空间/项目AGENTS、software-development/SKILL.md及roles/analyst.md、docs/development-plan.md、design/ui-baseline.md、V12节点快照、timeline-plan/project-model/narration-service/stage-session/task-service/task-repository/main/preload/multistage_media、Vue阶段模块、模板解析/白名单、阶段5模型/媒体/任务/隔离UI用例、现有转场PoC JSON。

## 1. 结论与实施次序

建议复用阶段5的48000Hz单声道PCM与累计边界计划，新增一套共用的后期音频处理和转场画面处理。音频始终按原样本顺序拼接；转场仅在已经量化的画面边界两侧补克隆帧；字幕和标签最后按全局时间叠加。预览和成片必须调用同一算法，不能用两个播放器同时play，不能在Vue重新计算一份转场时间线。

实施顺序：先确定并测试工程参数/版本、帧窗口纯逻辑；再实现共用混音与单一有效预览会话；然后接入转场与边界预览；最后串通输出档位、任务报告和恢复编辑，跑真实媒体矩阵与隔离UI。App.vue/main/preload等共享文件由主控统一修改；独立分析不写正式实现。

有两个容易漏掉的生产入口：task-repository.cjs目前重新计算旧30fps时间线并硬性要求saved.fps===30；main.cjs的stageSession.sync只接收语音相关配置，无法使BGM/增益变化自动取消旧预览。只改Python和控件会出现“生成成功但重开损坏”及“旧混音迟到后自动播放”。

## 2. 已确认事实、推断及未知项

### 2.1 当前事实

| 位置 | 实际状态 | 阶段6影响 |
| --- | --- | --- |
| desktop/core/timeline-plan.cjs | 仅允许30fps；累计样本相加；内部边界四舍五入，最终ceil覆盖尾音；零帧阶段拒绝 | 保留这个时钟来源，允许30/60，并派生边界转场窗 |
| project-model.cjs | project.version只允许1；transition未经验证地JSON复制；语音key只含合成相关字段 | 要把transition收进有限枚举/时长校验；工程增益/输出参数不要加入语音key |
| narration-service.cjs | 缓存校验PCM/manifest/events及文件hash；prepare命中缓存不再合成；hold接口已有 | 预览先resolve/adopt，不隐式另发TTS；持有期间避免未来清理误删 |
| stage-session.cjs | owner+draftEpoch+阶段语音key防竞态；restore可采用任务自身归档配音 | 扩展预览会话，不破坏既有单段配音状态和撤销逻辑 |
| task-service.cjs | settingKeys白名单；runMultistage和报告核验固定30；归档原片/配音后渲染 | 新工程参数要贯穿冻结、验证、归档、恢复、报告，而不是只在renderer传递 |
| task-repository.cjs:66-99 | schema2下project.version!=1判未来；时间线saved.version=1/fps=30才可编辑 | 必须同步版本适配和重算，否则60fps任务打开变corrupt |
| multistage_media.py | FPS=30；每段video-only固定帧数；无转场concat；voice.wav顺序PCM；BGM独立amix；字幕在拼接后；标签在各段内 | 画面基础正确；需将fps变量化、插入补偿转场；标签改到最终画面层，避免两套标签一起转场 |
| 当前音频 | BGM volume 0..0.5，speed 0.5..4兼容，fadeOut 0..5；配音无后期音量；amix normalize=0但无共用限幅 | 默认配音增益1；统一预览/成片限幅及延迟补偿；保留旧BGM配置 |
| StageEditor.vue | 单段PCM播放与原片按倍率跟随；连续试听逐段切换；配音指纹只含文本/音色/语速/tts | 这是段级编辑试听，不是阶段6全片单音频同步混音；保留并清楚区分 |
| App.vue | stageSettings、generate、loadTask、脏状态signature均有各自映射 | 新参数必须四处闭合；模板应用不得覆盖工程参数 |
| material-library.cjs | 库version2；成套模板恰好voice/subtitle/music/cover/videoAspect五项；配置拒绝未知字段 | 不把转场、narrationVolume、fps、输出档位塞进模板/素材库 |
| media_prototype.py | 当前1080档映射：9:16=1080×1920，16:9=1920×1080，4:3=1440×1080，1:1=1080×1080，3:4=1080×1440 | 应以短边1080为已知像素口径，避免把现有1:1突然改为1920方图 |

V12节点快照明确包含“配音100%”“同步试听”“转场时长0.5秒”“预览转场”“应用到全部”“分辨率1080P”“30 fps/60 fps”。现有PoC用0.4秒、320×180、三段合成色卡，五种动效均119帧而纯切120帧，音频4秒。这个PoC仅证明本机滤镜可运行，不能证明本轮连续转场的正确帧数、阶段边界、尾音或实际任务兼容。

本次实际只读执行本机FFmpeg帮助：xfade有fade/slideleft/slideup/zoomin/wipeleft；tpad支持按整数start/stop帧补帧；alimiter默认latency=false、level=true（自动增益）；amix支持duration=first、normalize=0。报告没有运行转场成片，也没有复听声卡。

### 2.2 推断与待实证

- 任意逐段秒数相加、每段四舍五入、直接xfade原长度片段都会破坏已验收时钟；本报告的帧级补偿公式需要真实输出实证，不能仅凭代数判通过。
- 新增增益后直接amix可能削波；默认alimiter会增加延迟和自动增益，不宜直接无参数插入。
- 2160档/60fps理论上可由相同缩放链支持，但本次未测机器性能、峰值内存和取消耗时，未测前不能开放该组合并宣称可用。
- 源媒体VFR、非常短源区间可能没有可解码帧；已有“有效时长可探测”不代表任意微小区间都有帧，须给定位错误，不能生成空黑段。

## 3. 工程与兼容契约

### 3.1 推荐版本策略

推荐新编辑工程使用project.version=2，明确新增工程域，例如 `audio:{narrationVolume:1}`、`output:{resolution:'1080p',fps:30}`，stage.transition为 `{type:'none'|'fade'|'slideleft'|'slideup'|'zoomin'|'wipeleft',durationSeconds:0.5}`。名称可依工程约定调整，但要有一个唯一规范化入口、严格白名单、有限值及明确默认值。BGM的既有volume/musicSpeed/musicFadeOut保持原义，不能让新字段volume改变旧字段语义。

理由：现有旧应用会把project.version2安全判为future只读；若保持project.version1却增添会影响成片的字段，旧代码会静默剥离字段并按旧规则重制。尤其30fps新分辨率任务，旧代码未必能检测到丢配置。新任务仍可沿用meta schemaVersion2的归档外壳，因为原代码已经检查nested project版本；若选择升级meta也可，但要同时改所有工具的能力判断，不能借机升级素材库。

兼容读取分开：仓库验证旧project1/timeline1时采用阶段5默认30fps/原1080尺寸/配音增益1/无转场；在“继续编辑”的新会话里可显式适配成project2，随后生成另一个新任务。不得打开旧任务就改写其meta。未知未来project/plan/timeline版本维持只读，不猜测默认值覆盖。新媒体计划使用version2承载实际输出和转场帧事实；Python可继续读version1并走旧默认路径。缓存manifest和语音request版本保持原值，避免无谓重合成。

可行备选：project1不升级，在独立versioned production字段里携带工程参数，但需要额外机制使旧应用识别该任务为未来只读；否则是静默降级风险。相较之下直接project2更容易形成完整兼容合同。

### 3.2 必须走通的映射

1. Vue新建/恢复/脏状态/撤销中的工程域，Node normalizeProject及未来版本检测。
2. renderer请求→main冻结→task-service校验→meta工程快照→timelineSnapshot→Python plan。
3. stageSession.timeline读取实际fps；task-repository按该版本/fps重算全部帧、实际转场窗并核对；报告白名单保存宽高/fps/增益/实际转场事实。
4. loadTask恢复工程参数；套用配音/BGM/成套模板时只套五项模板快照，保持工程输出/后期配音增益/转场；新建空白工程才用工程默认。
5. splitStage保留原出场转场到后段，新边界none；最后一段没有实际出场边界，UI禁用，归档可规范为none，不应用“全部”到虚构末边界。

## 4. 共用混音与预览接口

### 4.1 后期音频路径

抽取可被音频预览/边界预览/正式成片共同调用的Python音频函数；继续使用runtime.backend('stage-media',...)，以互斥CLI动作区分音频预览、边界预览和正式渲染，可以避免新增打包backend路由。若另建Python共用模块，须同步冻结资源清单。

规范音频从逐段voice.wav完整顺序拼接得到N样本，保持48000Hz单声道时钟。配音volume→音乐旧speed处理/循环/volume/全片末尾fadeOut→amix(normalize=0,duration=first)→确定性限幅→精确N样本输出。建议限幅以 `alimiter=limit=0.95:level=false:latency=true` 为验证起点；必须测试首尾脉冲和完整有效样本，证明补偿没有推迟口播或吃尾。关闭自动增益，否则“50%”滑块可能被自动抬回去。不要在成片另做一份不同滤镜或用播放器volume模拟效果。

建议配音音量0..1（0–100%）默认1，BGM延续0..0.5（0–50%）默认0.15，保留既有值，不擅自扩大最大增益。可按已确认设计另行调整上限，但所有层一致校验。旧BGM speed非1只读展示，真正用于独立音乐试听、同步试听和渲染；新增音乐仍1。

预览模式voice/music/mix各生成一个本地音频文件，renderer只有一个有效播放器。voice/mix采用当前段序与已准备的真实配音，不调用“你好，这是试听”样例。缺哪段返回可定位未就绪状态，由现有更新配音入口准备。music独立试听不应为试听音乐发起TTS：若全片已就绪则按全片长度；否则明确为曲目预览，而不是声称已是全片同步版本。

### 4.2 Node预览服务边界

建议新增独立preview-service，由stage-session提供已授权source/artifact解析，由main提供当前选择的BGM路径与hash；renderer只传工程、模式、requestId、draftEpoch、mixRevision/工程后期签名，不接收任意输入/输出路径或FFmpeg参数。preload逐项暴露prepareAudioPreview/cancelPreview/prepareBoundaryPreview及受控progress订阅，不暴露完整ipc。

- 任一时刻仅一个有效预览。新请求先abort并等待旧进程树结束；迟到结果须再次核对owner、epoch、requestId、参数签名。
- 开始正式任务时取消预览并等待退出，再让渲染占用资源；正式任务运行中拒绝新预览。切任务、新建、关窗、套模板、改相关文案/音量/BGM/speed/fade、换源时取消相关预览。
- 更改增益不改speechRevision或语音key；只使mix缓存失效。拖动滑块可用change提交或短debounce，不能每一个input都启动FFmpeg。
- 音频缓存key：有序语音key+实际sampleCount/PCM hash、模式、总样本、两个后期音量、音乐内容hash、旧speed/fade、采样格式、混音算法版本。voice-only的key可投影排除BGM参数，减少无关重混。
- 边界视频key再含实际全局帧窗、相邻源hash/区间/倍率、转场有效参数、输出fps/比例、预览像素/字幕标签配置及渲染算法版本。不能只用stageId或mtime。
- 预览写独立userData缓存子目录，临时结果原子提交、带摘要/样本/帧事实后才命中；失败/取消不能留下可命中的半成品；回收时只清理自身拥有目录，保护正在播放/执行文件，撤销URL后再删。
- progress只显示真实阶段（检查/准备混音/渲染/完成）或FFmpeg真实time进度，不捏造百分比。进度事件也带request身份；cancel接口在busy时仍可调用。

## 5. 六种转场与无累积漂移方案

### 5.1 唯一时间线和帧窗公式

令采样率R=48000、输出F∈{30,60}、各段有效样本N_i，累计样本S_i。保留阶段5规则：内部边界B_i=round(S_i×F/R)，最终总帧数N=ceil(ΣN_i×F/R)，段核心帧数n_i=B_i−B_(i−1)，零帧拒绝并定位。

边界i请求转场默认0.5s（来自V12节点），请求帧数round(0.5F)。有效t_i=min(请求帧数,floor(min(n_i,n_(i+1))/2))；type=none则0；t_i<2退化none，并在UI显示实际值/退化原因。左右半窗l_i=floor(t_i/2)，r_i=t_i−l_i，实际转场区间[B_i−l_i,B_i+r_i)。每个中间阶段须再断言上一个r与下一个l之和≤n_i；短段不能由两次转场覆盖。

先制出每段恰好n_i帧的纯画面核心，再把第i段头部克隆l_(i−1)帧、尾部克隆r_i帧（首尾不存在的边界为0）。片段总帧数为n_i+l_(i−1)+r_i。xfade持续t_i/F，开始offset=(B_i−l_i)/F；none边界用concat。于是片段总帧数增加Σt_i，而xfade只抵消Σt_i，最终仍严格N帧。音频完全不进入xfade，也不扣任何转场时长。

这是推荐设计，不代表已验证FFmpeg端点是否多/少一帧。实际实现应给所有参与输入统一尺寸、SAR、fps、pixel format、time_base及从0开始PTS，用tpad整数start/stop帧避免小数时长漂移；xfade之后重新规范PTS并按N核验。允许最多补一个已证实的画面尾帧以覆盖音频，必须有明确报告；不能用截音、-shortest或全局-t掩盖时钟错误。现有PoC动效少一帧应先在生产测试中解决。

### 5.2 转场映射、字幕标签与单边界预览

映射：无→concat/cut，淡入淡出→fade，左右滑入→slideleft，上下滑入→slideup，缩放切换→zoomin，擦除切换→wipeleft。界面名称是六个模式，不需要本轮再增加方向子菜单。已用本机help确认这些滤镜存在，仍需输出实测。

字幕与字幕底框维持最终全局事件层；标签也移到转场之后，按阶段全局帧边界切换。否则现在嵌在单段画面的标签会被xfade同时混入两个标签，违背“只改变画面衔接”。源区间按现有音频样本比计算倍率，不为转场增加源出入点，不越界取帧。

单边界预览从完整全局计划中选择一个边界及其附近范围，复用已经算好的B/l/r，不能把相邻两段重新从0独立round，尤其非整帧场景会改变半窗。BGM须截取全片的对应绝对相位，fadeOut也先按全片位置算再截取，不能每个边界重新从曲首播放或重新淡出。返回globalStartSample/globalStartFrame等映射，播放器相对进度能定位全局边界。可用较低预览分辨率，但fps、时间窗、音频、字幕/标签参数与成片相同。

“应用到全部”只改真实N−1个出场边界，一次历史操作，逐边界重新钳制实际时长；不能把一个长边界的实际帧数直接复制给短边界。单段工程按钮禁用且说明没有阶段边界。

## 6. 输出分辨率与帧率

默认维持1080档和30fps。建议按短边档位定义有限映射，UI选中时同时展示实际W×H，避免以“1080P/4K”模糊比例含义：

| 比例 | 720档候选 | 1080档（现有事实） | 2160档候选 |
| --- | --- | --- | --- |
| 9:16 | 720×1280 | 1080×1920 | 2160×3840 |
| 16:9 | 1280×720 | 1920×1080 | 3840×2160 |
| 4:3 | 960×720 | 1440×1080 | 2880×2160 |
| 1:1 | 720×720 | 1080×1080 | 2160×2160 |
| 3:4 | 720×960 | 1080×1440 | 2160×2880 |

720/2160是建议，并非已有产品验收事实；现有快照仅1080P。可先落实720/1080×30/60并逐项验证；2160档只有在本机短片性能、取消和真实输出均通过才加入支持表，未验证组合不出现在可选UI，不因界面已有字符串就称支持。不要把方形2160×2160直接宣传为3840横向的UHD。

建立共享的output规格表供Node/UI使用，Python镜像严格校验并在契约测试比较全部组合，拒绝任意宽高/字符串fps/NaN/非白名单组合。每段core、tpad/xfade、字幕/标签渲染尺寸、最终encoder、ffprobe报告和task-repository重算均使用实际F与W/H；不仅最终命令加-r60。

报告至少保存实际width/height/fps、totalSamples/Frames、videoFrameCount、呈现视频/音频终点、解码样本数、tailError、逐段边界、每个转场的requested/effective类型及时长/帧窗、实际后期两路音量与BGM旧speed/fade。Node核验报告时按F使用1/F门槛，并比对ffprobe帧率/尺寸事实；UI成品信息显示实际报告而不是控件请求值。

## 7. 风险与可行备选

| 风险 | 控制与可观察信号 |
| --- | --- |
| xfade连续少帧或时间基换算 | 先4段/3边界真实验证，再6段五动效；每个全局窗取帧比对，报告精确N帧 |
| 100段整图xfade峰值内存或Windows命令过长 | 延续阶段5分段中间文件；用filter_complex_script/受控脚本路径；若长链超预算可按边界局部片段渲染再concat，帧计划不变 |
| 限幅的lookahead延迟/尾损 | latency补偿、禁自动增益，首尾脉冲位置与真实解码样本对比；不只看容器duration |
| 旧任务打开被判坏/旧模板音速丢失 | v1/v2分版重算；旧meta字节哈希不变；旧1.5x音乐输出/试听频率和相位验证 |
| 新预览迟到覆盖现稿 | 请求身份+签名二次核对，取消等待进程退出；新建/切任务/正式生成同时抢门禁的race测试 |
| 缓存无上限/被删影响归档 | 独立预览容量/寿命策略、hold与URL释放，任务配音仍复制到自身；不清理验收profile |
| 边界预览与成片不一致 | 复用全局时间窗、BGM绝对相位、同音频函数和转场函数；真实输出截同范围比对 |
| 高输出尺寸字体/底框比例失真 | 继续使用既有按输出尺寸的subtitle/label生成，720/1080/2160分别截图检查，封面尺寸仍平台独立规格 |

备选的逐边界渲染比整图xfade链更节省峰值资源且易定位错误，但工程复杂一些，需明确每个core/transition chunk不重叠并覆盖[0,N)；若首选长链通过合理规模/4K性能则不为假设风险提前增加这一层。CSS转场、双播放器同步、旧整段TTS或把口播缩短让xfade凑长度均不符合合同。

## 8. 真实验证矩阵与交付证据

以下为建议验收计划，未在本分析中执行：

| 层级 | 必测内容 | 指标/证据 |
| --- | --- | --- |
| Node纯逻辑 | 30/60累计样本、奇偶t、.5默认量化、零帧拒绝、1/2/3/4帧短段退化、相邻窗不穿越、none与动效混合 | 所有boundaryFrame/window/pad整数；Σ补帧=Σ重叠；最终N=ceil(ΣsamplesF/R) |
| 版本/映射 | legacy task.json、schema1、stage5 project1、project2、未知future；模板5项完整、非1x旧speed、保存无关参数 | 可读旧/只读future；旧文件字节hash不变；新工程完整恢复；库版本及快照未扩展 |
| 缓存/竞态 | 准备ABC后改增益/BGM/转场/fps/排序；改B稿件；迟到预览、撤销/重做、切任务、生成/退出/取消 | 非语音变更Provider调用增量0；改B仅1次；旧预览不播放不写当前状态；进程全部退出 |
| 后期真实音频 | voice/music/mix；0、默认、最大；BGM短循环、无音乐/缺失、speed0.5/1.5/4、fade0/5；首/尾有标记样本 | WAV恰N样本；增益RMS/频谱与期望一致；无削波；首尾标记位置和尾音完整；music-only不TTS |
| 4段3连续边界强门槛 | 可辨认色彩+运动/帧号，分段不同频率/脉冲；每种动效分别做4段3边界，30及60 | 开头、每个边界前/中/后、中后段、末段画面/口播/字幕/标签；偏移不累计；不是只比总时长 |
| 6段混五动效强门槛 | fade→slideleft→slideup→zoomin→wipeleft；含短段、长段、有效样本如48001/34321、输入12/24/25/29.97/60/VFR候选 | 两种fps；转场窗无互相覆盖；音频顺序完整；每段标记时刻误差≤半帧量化容差，输出尾差0≤error≤1/F |
| 源与输入边界 | 原片非0入点、混横竖比/分辨率、音频比视频长、无源音频、极短可用窗、源被删/篡改 | 使用真实视频流区间；源hash不变；失败定位不生成假成品；禁止越区间取帧 |
| 输出支持表 | 每个可选比例×分辨率档×30/60做短真实成片；最大组合补4段压力片和取消 | ffprobe尺寸/avg_frame_rate/r_frame_rate及解码帧数，实际帧PTS间隔；资源耗时与取消耗时记录 |
| 边界预览 | 同一边界预览与最终成片相同绝对范围；换音量/模式/边界快速操作 | 音频波形/频谱/采样相位一致；画面边界时间一致；无曲首重启；只1份有效预览 |
| 隔离UI实操 | 音量/三种试听/进度/取消、六转场/应用全部、短段实际值、分辨率fps、重开任务；标准1536×900、840×650、125%/150% | 真实隐藏静音独立Electron harness、DOM/截图、布局无截断和浮层遮挡；无系统扬声器听感声明 |
| 原片/归档/验收profile保护 | 运行前后记录用户验收profile9条任务与已删除2样例状态，只在独立测试根写入 | 原片/外部素材hash不变；真实库/凭据/任务索引不变；缓存清理后新任务仍靠自身配音和音乐可重制 |

实际音画验证建议解码为原始音频/帧，不以播放器timeupdate低频事件作为同步证据。自动受控音频只能证明波形、时钟、样本与混音，不可称已经人耳听过真实扬声器。可复用已保存的阶段5真实Edge归档PCM作离线回归，但不得读写人工profile原文件作为测试输出；没有适当现成素材则明确使用受控Provider合成标记。

当前Python测试只三段、无连续转场；真实Edge脚本明确--real-edge联网，本轮不能运行它。隔离Electron helper明确不附着现有窗口、root限定tests/.cache/stage2/ui，适合本轮验证但本分析未启动。最终回归命令应采用已安装Node/Python及npm run build，没有npm test脚本则不能声称npm test通过。

交付六项UI日志：窗口控制分层、底部无死白、卡片/分栏等高、表单单列对齐、冗余说明、列表/图标/分页统一；本报告是只读分析，这六项均尚待实际UI运行核验，不应在分析阶段勾选通过。

## 9. 回滚与接续

阶段5检查点由主控保存，阶段6独立分支分小步实现。回滚代码不删除任务、原片、缓存或验收profile；新project2任务在阶段5应用中安全只读查看已有成片，不应强制降版本重写。若混音/转场链失败，保留失败任务与诊断，不能悄悄降为无转场或错误fps后显示完成。只对计划明确的短阶段退化允许none，并保存实际报告。

下一位开发可先落工程v2/输出支持表/帧窗公式及契约测试，再实现共用音频与预览。正式宣布阶段6完成前必须交齐A7逐边界真实证据、启用输出组合证据、独立审查与独立测试；阶段7全项目打包发布仍是另一个已规划阶段，不据本报告提前执行。
