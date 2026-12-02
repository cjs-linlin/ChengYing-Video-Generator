# 阶段5配音升级实施记录

日期：2026-12-02。分支 `feat/ui-stage5-production`，不提交、不合并、不推送。配音专责只修改分派文件；主进程、App、素材库仓储、媒体渲染和编辑器由主控/对应执行者接线。

## 选择及缓存合同

- Edge：`{provider:'edge',pitch?:整数Hz}`。范围为 -10 至 10；0在规范选择及canonical request中省略，旧零音调内容键逐字节保留。非零音调在canonical request末尾增加 `pitchHz`。音调由实际 `edge_tts.Communicate(...,pitch:'±NHz')`生效。
- Edge目录保留全部 `zh-*`，并接受在线目录中的 `wuu-*`、`yue-*`；不再硬限普通话/港台三种locale。主进程还应核对在线目录真实ID。
- SiliconFlow选择：`{provider:'connection',connectionId,connectionRevision,model}`。revision默认1，model默认 `FunAudioLLM/CosyVoice2-0.5B`。voice/rate继续为外层既有字段。8个预置短ID在内容请求中转换为 `model:voice`；完整自定义ID原样传递。模型支持自填，FishSpeech预选为 `fishaudio/fish-speech-1.5`，账户当前可用性以服务实际响应为准。
- 第三方canonical request使用 `provider:'siliconflow'`、`providerVersion:1`，在原字段后增加 `connectionId/connectionRevision/model`；不含URL、API Key、密钥摘要或可逆凭据。连接保存后的revision增加，旧绑定准备前明确拒绝，避免改地址/密钥后错用旧绑定缓存。

## 私有连接及主进程接线

`createTtsConnections(userDataDir)`保留version1秘密文件格式及旧reserved记录；读取和列出不迁移原字节。save可显式传 `provider:'siliconflow'`；未传provider时沿用原记录或旧reserved默认行为。list/save公开投影不返回key。

新增 `connections.resolve(id)`：只在主进程私有调用，返回 `{provider:'siliconflow',baseUrl,apiKey,revision}`；缺密钥/旧reserved返回 `CONNECTION_UNAVAILABLE`。此返回值不得发往渲染层、任务或日志。

`createNarrationService({userDataDir,runtime,runner,resolveConnection:id=>connections.resolve(id)})`。prepare在命中前核对连接修订，然后仅在后台stdin传 `{version:1,key,request,providerConfig:{baseUrl},credentials:{apiKey}}`；manifest只写request。请求身份、排队、取消和所属进程清理维持原逻辑。

固定试听入口：`voice_service.py preview --stdin --output <受控mp3>`，stdin为 `{version:1,provider:'edge'|'siliconflow',voice,rate,pitch?,model?,providerConfig?:{baseUrl},credentials?:{apiKey}}`。旧Edge argv仍兼容，新增 `--pitch`。API Key不进入argv或环境变量。

SiliconFlow连接只接受HTTPS根地址或 `/v1`；HTTP仅允许localhost/loopback隔离测试。拒绝userinfo、query、fragment及其他路径；禁止HTTP重定向以免认证头被转发。远端响应体和底层异常不会带入公共错误。秘密仅保存在本地userData/secrets.json。

## 真实句级时间

官方接口返回二进制音频，没有字时间戳。本轮选择逐句真实合成：按原文完整句末切分，各句分别请求MP3、解码48kHz mono PCM16，再按精确样本拼接 `voice.wav`。不截尾、不估计单字位置、不伪造WordBoundary。

events增加 `timingSource:'sentence-synthesis'`、`sentences:[{text,charStart,charEnd,startSample,endSample}]`；`rawEvents/words`为空。UTF-16原文跨度和样本跨度连续覆盖全部文本/PCM，cues逐句同源，splitPoints只来自真实句PCM接缝。支持按真实句界分割。字幕为整句显示，不能宣称有逐字字幕。

`narration_prepare.validate_speech_events(events,text,sample_count,request=None)`是准备/媒体共用严校验入口。句级分支严格检查字段、整数类型（拒绝bool/float冒充整数）、原稿句数、连续跨度、cues和splitPoints。Edge分支仍按原始WordBoundary重新计算并全对象比较。Node缓存同步执行等价结构及样本校验。

既有四角色文件接口保留：Edge raw.mp3仍为服务原始音频；SiliconFlow因多句响应，raw.mp3为拼接PCM的一次兼容编码副本，真实时钟始终为voice.wav，不以其编码时长回算边界。

逐句请求可能增加网络往返，语气连贯性和中文听感需有Key后实际评估；本轮未提供Key，未调用真实SiliconFlow收费接口。只有离线/本地HTTP合同测试，不将其写成供应商线上验收。

## 界面范围

- 素材库配音字段：Edge完整音色搜索、音调微调；SiliconFlow连接、模型预选/自填、8音色/自填ID。
- 连接弹窗：新增SiliconFlow类型、默认官方根地址，保留旧连接的显式转换入口；密钥不回填。
- 中文音色显示补方言/吴语/粤语名称；模型不可用显示服务实际失败，不静默切回Edge。
- 按主控追加：音乐配置增加尾部淡出0–5秒/步0.5/默认1.5；字幕蒙版帮助改为“画面底边柔和渐变”。

## 已运行验证

- Node：`stage5-tts-upgrade.test.cjs`、`stage5-model.test.cjs`、`tts-connections.test.cjs`，20/20通过。覆盖旧零音调key、中文扩展、模型/修订隔离、旧reserved不迁移、私有resolve/缺Key/非法地址拒绝、本地HTTP完整POST与生产owned runner、真实MP3→逐句PCM、缓存命中不再请求、错误体金丝雀密钥不泄露。
- Node：`stage5-narration.test.cjs`，3/3通过，原同键队列、局部失效、失败重试、坏缓存及取消仍通过。
- Python：新增 `test_stage5_tts_upgrade.py` 3/3；原 `test_stage5_narration.py` 4/4、`test_tts_provider.py` 6/6、`test_provider_contract.py` 10/10，共23/23通过。
- `LibraryConfigFields.vue`、`TtsConnectionsDialog.vue`通过现有Vue SFC compiler。UI实际运行/截图由主控整体验证；本记录不把编译当视觉验收。
- Windows生产owned runner测试需在受批准的非沙箱子进程执行，TEMP/TMP限定项目 `tests/.cache/stage5-build-temp`。默认沙箱启动曾被暂停，已终止本人测试session后使用新隔离根重跑；不复用未完成产物作通过证据。
- 旧 `tts-integration.test.cjs`尚有reserved预期错误码变更：主进程现在返回CONNECTION_UNAVAILABLE，旧断言仍期待PROVIDER_UNAVAILABLE。已通知主控核对并更新此旧集成用例；未改该测试或主进程边界。

## 六项桌面自检

- 窗口按钮：本轮不改外壳，不适用。
- 底部无死白：配置行沿用原单列，实际截图待主控。
- 卡片/分栏等高：本轮未改页面容器，不适用。
- 表单单列对齐：新增控件复用ConfigRow，编译通过，运行待核。
- 文案降噪：移除“第三方未接入”旧提示，保留必要字段/状态。
- 列表组件统一：复用既有Element Plus及library-floating主题，运行待核。

官方依据：[SiliconFlow语音能力](https://docs.siliconflow.cn/docs/userguide/capabilities/text-to-speech)、[语音生成API](https://docs.siliconflow.cn/docs/api/audio-speech-post)。已核对model/input/voice/speed/mp3请求及8个预置音色；接口未提供词时间戳。
