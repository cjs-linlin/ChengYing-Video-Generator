# 阶段7试听与字幕修复：独立审查

日期：2026-12-07。角色：独立 L2 审查 Agent；未参与产品修改。最终结论：通过，无未关闭阻断项。试听UTF-8、字幕短句预览/真实cue、成片标点换行差异均已完成独立源码与相关回归复审；最终隔离包的资源、同包八项在线/播放报告和真实成片产物已关联核实。测试夹具及截图旧帧问题均已关闭。隐藏静音验证不等于人工扬声器听感、用户验收或正式发布授权。

## 基线与审查边界

- 任务说明：[ui-stage7-audition-fix.md](ui-stage7-audition-fix.md)。接续未验收的阶段7；分支 `feat/ui-stage7-delivery`，HEAD / main 为 `60ac3fca61ec5df89283e6db93d5e28111727b5a`。工作区包含原阶段7未提交改动，按任务授权保留，不要求清空工作区或创建新分支。
- 初始编码产品差异为 `src/app/narration_prepare.py:204`、`src/app/voice_service.py:24`：读取真实 stdin 字节后严格按 UTF-8 解码，再解析 JSON。用户追加字幕反馈后，新增 `src/app/src/stages/subtitle-preview.mjs`、`StageEditor.vue` 与 `src/app/media_prototype.py` 的局部差异，分别在后文审查。
- 测试差异为新增 `test_tts_stdin_encoding.py`、`subtitle-preview.test.cjs`、`ui-stage7-audition.cjs`、`stage7-caption-render.cjs`，修正 `test_stage5_tts_upgrade.py` 的 stdin 字节夹具，并扩充 `test_stage5_mask.py` 标点回归。原阶段7 UI、main、构建脚本等不算本次新增差异。
- 已实际读取工作空间与项目 AGENTS、完整个人偏好、软件开发技能、长期开发偏好、代码审查手册、审查规则与模板、第三方代码审查及安全边界方法。
- 审查者在需交付文件中只新增本文件；测试证据留在忽略的 `.cache` 临时目录。未改产品、提交、合并、推送、覆盖正式包或操作用户窗口。测试使用合成文本、受控服务与本地临时目录，不读取用户稿件、配置或密钥，不调用付费服务。

## 需求与输入输出合同审查

`desktop/core/backend-runner.cjs:56` 将对象序列化为 JSON 后写入子进程 stdin；字符串写入使用 Node 默认 UTF-8。Windows `run-owned-backend.ps1` 把标准句柄直接继承给后台，不把 JSON 按 PowerShell 文本重新编码。故消费端应从二进制 stdin 显式解码 UTF-8，不能依赖冻结 Python 的默认文本编码。

两入口沿用项目已有 `platform_assets.py:273` 的实现。中文、中文标点、补充平面字符都在解码后保留原值；未使用 `replace` / `ignore`，未删除或改写字符，内容 hash、请求字段校验、提供商选择与凭据传递仍走原逻辑。错误 UTF-8 会在边界直接失败，不会默默带损进入配音请求。冻结后台输出已有 `backend_entry.py:15–18` 明确设置 stdout / stderr UTF-8，与 Node 读取合同相符。

该改动没有依赖升级、额外网络入口或权限变化。`json.load` 原来同样一次读取完整输入，改为显式字节解码没有引入新的循环、并发或缓存职责。未发现本次产品差异的正确性、架构、敏感数据或性能阻断项。

## 编码回归与旧实现反证

新回归用合法 UTF-8 JSON 字节，外层刻意配置 `ascii` / `cp936` 文本编码及 `surrogateescape`。配音准备测试逐字核对完整请求并实际执行 `validate_request` / 内容 hash；音色试听测试核对中文及 emoji 音色到达 mock provider。两项测试共四个编码子场景，在当前源码通过。

审查者在内存模块副本中把两处读取恢复为旧 `json.load(sys.stdin)`，未修改磁盘产品。相同测试得到 2 个 error、2 个 failure：包含 `UnicodeEncodeError: 'utf-8' codec can't encode ... surrogates not allowed`，证明测试会捕获此次原故障，而非只验证新写法。内存副本执行返回码0代表预期失败计数断言通过，不代表旧产品通过。

旧冻结包复现记录已读取：`src/app/tests/.cache/stage7/586f1773-bb28-497b-a433-78a1d00982da/old-frozen-result.json`，状态 `ok:false`、`BACKEND_FAILED`，错误为 `utf-8` 无法编码 `\\udc82`。此记录为主控产生；本审查未重复启动旧包。

## 既有回归与问题复审

| 问题 | 影响及优先级 | 证据 | 处理及复审结果 |
| --- | --- | --- | --- |
| 既有凭据测试以 `io.StringIO` 模拟 stdin，缺少 `.buffer` | 必须修正的测试回归；阻断相关离线回归通过，不是已证明的实际管道缺陷 | 首次有效离线组合回归15项中14通过、1 error，位于 `test_stage5_tts_upgrade.py:66–67`，异常 `AttributeError: '_io.StringIO' object has no attribute 'buffer'` | 主控改为 `TextIOWrapper(BytesIO(...encode('utf-8')))`，未删减原凭据不进 argv / stdout 的断言；审查者复跑15/15通过，问题关闭 |

审查者独立执行 Python 3.12 离线组合：`test_tts_stdin_encoding.py`、`test_stage5_narration.py`、`test_tts_provider.py`、`test_stage5_tts_upgrade.py`，使用 unittest discover，最终15/15通过（1.471秒）。包含本地 FFmpeg 的真实 MP3→PCM、完整样本数、manifest hash、中文 / UTF-16跨度、缓存参数校验与凭据传递回归。执行时只放行 Windows asyncio 自身需要的回环连接，外连被拒绝。首轮过严网络 guard 曾阻断 asyncio 的本机 socketpair，该轮属于审查脚本故障，修正 guard 后重跑；不将其算作产品失败或通过证据。

另独立执行 `node --test tests/stage5-tts-upgrade.test.cjs`，3/3通过（16.851秒，退出码0）。其中本地 HTTP 合同实际经过 `runBackend` → PowerShell wrapper → Python → 本地假服务 / FFmpeg，验证 `😀第一句。第二句！` 逐句原样、真实 PCM / manifest / events、缓存、失败不泄露假凭据。此项是本地集成证据，未调用真实 SiliconFlow 或 Edge。

所有 Python、FFmpeg 子进程及调用它们的 Node 测试，整个 `exec_command` 均使用 `require_escalated`；未借测试调用 Computer Use。

## 审查版本指纹

以下 SHA-256 对应本轮已审查、独立离线通过的文件：

| 文件（相对 src/app） | SHA-256 |
| --- | --- |
| `narration_prepare.py` | `43AED20CC2D904DEBD765BF88DDF6E0FE7EA4B28F03980E08AC386A78F754AF4` |
| `voice_service.py` | `AB5F37F361F91CCD80CDA6762785AD4AB32A2613B78F63BD67776773431DA851` |
| `tests/test_tts_stdin_encoding.py` | `EDEAB2FB39F207E88621159622BB60CAE92A6321815C643E1316652BA53630F4` |
| `tests/test_stage5_tts_upgrade.py` | `D33A1B036965F0BA22AE9D7B727C7CF123A5880E069DAFD58DB46D5D7F847BF3` |

## 冻结包资源独立复核

新包：`C:/Users/陈俊森/AppData/Local/Temp/short-video-audition-b0b8fef2-b712-41fc-8393-c1a3d5f72d80/package/win-unpacked/短视频工作台.exe`。原包 `C:/Users/陈俊森/AppData/Local/Temp/short-video-stage7-1580887d` 保留。

审查者只读比对新旧 `package/win-unpacked`：排除 `resources/backend` 后均280个文件，文件名集合和逐文件 SHA-256 全部一致。新包 `resources/backend` 与本轮 `backend/studio-backend` 构建输出均175个文件，文件名和逐文件 SHA-256 全部一致。因此本次试听修复冻结包在字幕增量前仅替换后台，未夹带界面或主进程改动。审查者未启动桌面 EXE 或重复调用真实配音 API；后续若加入字幕前端，需另核其包差异，不能套用此处的非后台文件一致结论。

| 文件 | SHA-256 |
| --- | --- |
| 新包桌面 `短视频工作台.exe`（与原包一致） | `AD525C32EAC2C13E3BA994C564B023633F92F21B0DE7E09489F037D3D1440976` |
| 新包 `resources/backend/studio-backend.exe` | `131683DC08583625A026FF3D7DF6662394096779C4EF58F3E948C61485348241` |
| 原包 `resources/backend/studio-backend.exe` | `825E1D61DA45E8FD593B2A4AE5B53271E641A59A3AC40D8B00D78EA049CF3638` |

## 隔离脚本与证据设计审查

已读取 `src/app/tests/ui-stage7-audition.cjs`。真实在线执行要求显式 `--live-edge`；测试只用公开固定短句，未注入服务 mock 或真实凭据。新随机目录下分离 source-service 和 packaged profile，清除 `STUDIO_` 环境覆盖，Electron 启动明确带 `--studio-profile-root` / `--studio-headless`；包内 `profile-root.cjs` 在服务初始化前重定向应用数据、临时文件、媒体、文档和日志路径，拒绝链接路径。脚本实际断言 `isPackaged`、userData、hidden 和 muted。

脚本连接的 inspector 仅来自此次 child 的 stderr，使用其本机临时端口；renderer 点击、截图和退出只针对该进程中的窗口，不使用用户桌面输入或其他窗口。正常调用该 app 的 quit，兜底只终止本次 child，未按通用进程名批量关闭或删除其他数据。

证据设计覆盖：音乐单独试听不创建 TTS 缓存；固定例句仅生成一次并被混音复用；实际阶段文字另建缓存；非空 PCM / RMS / peak、FFmpeg 解码、`studio-media:` 来源、readyState / duration 和播放时钟前进。隐藏静音的局限已写入报告模板，不能证明扬声器听感。素材库 Edge `previewVoice` IPC 在 `main.cjs` 走 voice CLI 参数，未传 `--stdin`，故其在线结果只能证明冻结 `voice_service` 的 Edge CLI 链路，不能单独证明本次 UTF-8 stdin 分支；这一分支的源码回归和凭据保护已由上述单元测试覆盖。已将此证据边界反馈主控。

## 试听证据夹具调整复核

第一次真实测试曾因 renderer `fetch(studio-media:)` 的 CORS 限制，以及既有 WAV 流的 HTML duration 为 `Infinity` 而误报。主控仅调整测试，未修改产品：每次点击要求同一新 profile 只有一个新增预览缓存，读取其 manifest 与 `audio.wav`，逐一比对 SHA-256、PCM 样本数，另做 FFmpeg 解码；真实 HTMLAudio 元素仍要求 readyState≥2、`studio-media:` 来源及 currentTime 前进。有限 duration 必须与 `samples/48000` 一致；非有限只接受并明确记录 `Infinity`。已核实产品 `ProductionAudioPlayer.vue:7` 本来就使用 `preview.sampleCount/48000` 显示时长，调整符合现有合同，属于测试夹具修正，不计为产品修复。

## 冻结 voice stdin 独立离线合同

审查者对上述 SHA-256 为 `131683DC…` 的真实冻结后台，通过实际 `runBackend` / PowerShell wrapper 执行 `voice preview --stdin`。服务设为本机 `127.0.0.1` 临时 HTTP 夹具，凭据为明示假值，未调用外网或付费接口。UTF-8 JSON 输入 `voice='中文音色🎤'`；本机收到 voice 逐字一致、固定 `PREVIEW_TEXT` 中文完整一致，仅1次请求，输出与38字节夹具一致，进程退出码0。目录：`src/app/tests/.cache/stage7/independent-voice-stdin-LYst9y`。

此项明确只证明冻结 stdin→provider 请求的原样字节合同。38字节夹具不是有效音频，不能作为音频质量、真实服务或播放证据；音频与真实在线结论来自下项单独报告。夹具 SHA-256 为 `1A97E6CC38D651899FDAEE634A4318B51B2B86A7AE8586AD0EC4EAFA1956D8A7`。

## 六项真实试听结果复核

已读取主控产生的 `src/app/tests/.cache/stage7/5f482dfa-6353-482f-8205-44eea734fdef/audition-report.json`，SHA-256 `3452B44BC5202CE57FEA45F14CAD192FBF8CB4C7214922C33D846B46FA87A4BD`。其 `passed=true`，6项检查通过，真实 packaged 进程退出码0、未强制退出；runtime记录 `isPackaged=true`、新profile、hidden=true、muted=true。审查者独立比对三份 WAV 与报告哈希一致，并查看混音与阶段配音截图。

| 实际检查 | 报告结果及独立复核范围 |
| --- | --- |
| 源码真实 Edge 中文配音 | 130176样本，RMS约0.109；主控在线生成，审查者读取报告 |
| 冻结音乐单独试听 | 480000样本、RMS约0.012、readyState4、时钟0→0.277秒；无TTS缓存；WAV哈希独立一致 |
| 冻结配音小喇叭 | 固定“这是我的声音。”，89856样本、RMS约0.112、readyState4、时钟0→0.282秒；WAV哈希独立一致 |
| 冻结同步试听 | 与固定示例同89856样本，bgm_volume=0.1，readyState4、时钟0→0.298秒；WAV哈希独立一致；截图有“示例+音乐”播放器 |
| 冻结实际阶段稿件生成 | 新增“这是第一阶段的中文口播。”130176样本缓存，与固定示例键分离；该次截图仍处“准备中”瞬态，不能单独作为ready界面证据，已反馈主控在字幕增量实测等待明确ready后再采图 |
| 素材库音色试听 | 真实IPC调用冻结Edge CLI，解码为338688样本、RMS约0.104；非stdin分支，证据边界同上 |

试听编码部分未发现未关闭阻断项。真实API及UI由主控运行，审查者没有重复调用；本独立审查区分了自行执行的离线检查与对主控线上报告的复核。静音测试不证明实际扬声器听感，用户人工验收、阶段7提交合并和正式发布仍分别办理。

## 字幕堆叠反馈：增量代码审查

主控收到用户新增截图，要求同轮修正未就绪口播整段挤入手机字幕预览。2026-12-07接续此增量时，审查者已再次实际读取个人偏好。已查看当前 `StageEditor.vue:56–60`：无对应cue时回退到按句号/换行拆出的首句，逗号/破折号长段可能仍整段显示；ready静默区或尾部也会误回到首句。

本增量目标：未配音只显示首个≤14字的静态短句；ready只按真实cue与播放样本显示，静默及尾部不回退首句，不伪造时间；现有后端Edge词时间分段策略保持。

已审 `src/app/src/stages/subtitle-preview.mjs` 与 `StageEditor.vue` 全部新差异。静态片段以 `Intl.Segmenter(grapheme)` 保留完整组合字符，遇逗号等标点、换行或14个grapheme结束；不更改真实稿件。ready未启动时只展示真实首cue，启动后按 `[startSample,endSample)` 匹配真实cue，静默与结束返回空。模板改为空时不渲染字幕框及蒙版；编辑稿件、音色或非播放请求的阶段切换时，清旧audioStageId和样本时钟。没有修改后端字幕策略或引入按字符伪造时间。

审查者查验相关 `stage-session.describeArtifact` / `validateArtifact` 入口：ready来自已校验、非空事件与cue，旧或无效缓存会校验失败。未将生产入口已排除的空ready事件假设列为缺陷。对异步播放、暂停/尾部与切段状态未发现本次新增阻断项。

## 字幕增量独立回归与反证

审查者执行 `node --test tests/subtitle-preview.test.cjs tests/stage5-ui-model.test.cjs tests/stage5-model.test.cjs`，12/12通过，退出码0。新4项覆盖有/无标点长段、换行、grapheme/emoji完整性、真实cue开始/结束边界、静默间隔、尾部与改稿旧cue隔离。

另在内存副本运行相同测试断言：把14字停止条件 `index >= limit` 改为 `index > limit`，2项失败；把cue结束的 `<` 改为 `<=`，真实cue/静默/尾部测试失败。原实现4项全部通过，磁盘产品未修改，确认边界测试能捕获对应退化。

主控旧包RED报告已读取：`src/app/tests/.cache/stage7/0a03f3bb-c0ac-4f86-96ec-6b3e60f6f944/audition-report.json`，冷任务长段实际DOM首句超过14字，触发 `Unprepared preview must show a short fragment`，并保留完整稿件。审查者查看其 `subtitle-before-speech.png`，发现抓到首页空列表旧帧；因此只把DOM和断言作为RED证据，不把该图当字幕对照图。已反馈主控在新包采图前等实际绘制并逐图查看，属于证据采集问题，未要求修改产品。

## 字幕新包差异与指纹

字幕新包：`C:/Users/陈俊森/AppData/Local/Temp/short-video-audition-subtitles-9688e78c-f7ac-4e16-a2cc-6bf23fc748fb/package/win-unpacked/短视频工作台.exe`。独立逐文件核对：相对前述试听修复包，排除 `resources/app/dist` 后均450文件，名称集合和SHA-256全部一致，包含175个后台文件与原主进程等；冻结后台仍为 `131683DC08583625A026FF3D7DF6662394096779C4EF58F3E948C61485348241`。本次打包只更新前端构建，不改变后端时间策略。

| 字幕增量文件（相对 src/app） | SHA-256 |
| --- | --- |
| `src/stages/subtitle-preview.mjs` | `07E9018F51F0E44E46DB8B3C9E7D97AE1EB53D08490BD6DE941CF3F0C0E67008` |
| `src/stages/StageEditor.vue` | `C01336DE4C3393C6441EA19F3A1ECC09F5CACFCD181FAEC0C341BB3DD331073D` |
| `tests/subtitle-preview.test.cjs` | `1ABC27A0B09FCD7A56223ED1CDCD7749FDE9E3F2F96792AA48D1051F839B1659` |

## 八项字幕与试听实测复核

已读取主控 `--live-edge --subtitle-check` 报告 `src/app/tests/.cache/stage7/11e80d32-0333-41e3-8e96-b0ef13a1c32c/audition-report.json`，SHA-256 `7B47918D29BCE606261B89517A8D1BD06D38CF2DDF72ED9148427B6F880EBE1E`。8项通过、退出码0；仍为新profile、真实packaged、隐藏静音。新增冷任务静态片段仅13字；真实46字公开稿件为490752样本（10.224秒），4个原有后端cue完整拼回稿件，没有字数造时或删字。

审查者另以实际抓取的三个HTML播放时间计算样本，逐一对照报告中的原始cue半开区间，均精确匹配：18134位于4800–118800；143563位于135600–211800；233965位于225600–333600，对应三个连续短句。此项对照由审查者独立执行，仅读取报告，没有重复调用Edge。

已查看该报告的 `subtitle-real-cue-playback.png`，画面为已就绪、约10秒轨道、手机预览一条真实短cue。旧 `packaged-stage-narration.png` 仍抓到准备中旧帧，故不采用其ready截图结论。主控加双rAF与80ms绘制等待后在 `src/app/tests/.cache/stage7/1832023a-5ab2-4bdb-a5ab-9b2b2aa96310/subtitle-before-speech.png` 补采；审查者已实际查看，正确显示制作页、完整配音轨稿件和手机内13字静态短句（两物理行），不再是首页。补采图 SHA-256 `5C34737732D809FA1BBD8DB4A56C29CD9EF7474D41F379912CD5BCF3410AC15F`。截图证据问题关闭，未修改产品来适配截图。

## 成片标点换行增量复审

接续此增量再次实际读取个人偏好。主控实际成片检查发现12个汉字后逗号单独落为一行，而CSS会把末字与逗号同行；本次新产品差异仅 `media_prototype.py`：新增开/闭标点集合，在原测宽换行位置有限回退，闭标点与前一字、开标点与后续文字保持同一物理行。函数返回的字符拼接不变；不修改cue时间、配音请求、缓存、变速或音频处理。

审查者独立运行新增 `test_wrapping_does_not_leave_chinese_punctuation_alone`，当前实现通过；将HEAD旧 `media_prototype.py` 装入内存模块执行同一测试，得到1个failure、0个error。实际文字 `字幕应该跟着声音逐句出现，` 新排版为 `字幕应该跟着声音逐句出` / `现，`，保留全部字符。产品磁盘未改。新测试同时检查句号、括号与引号的行首/行尾规则；主控另报告完整4项mask回归及FFmpeg媒体通过，最终冻结包与成片的独立文件核验见后文。

已审查 `tests/stage7-caption-render.cjs`：只读取指定、已通过的公开Edge测试缓存，真实冻结后台渲染合成视频；校验SRT逐cue文本与完整稿件、ASS按共享时段聚合的文字、样本数、帧数、源WAV hash不变及前后PCM data一致，并逐cue截成片帧。最初“ASS行数=cue数”的假设修正合理，因为同一cue可包含多个定位物理行/转义片段；WAV只比较data而不比较容器header也符合音频不变合同。这些是测试修正，不算产品修复。

| 成片增量文件（相对 src/app） | SHA-256 |
| --- | --- |
| `media_prototype.py` | `CEADC8A7952C7A6AB1F8B6B386475FB9292A72D82526076574301BD224BC2DAA` |
| `tests/test_stage5_mask.py` | `703B6F498C231ABFF71D5AF30FDE7330913A846F05C331750D2CBF36940F0822` |
| `tests/stage7-caption-render.cjs` | `A7AF524ADE836CD73FA36673DD1DC49B6F517645B78F1C0DCEBDD085EC2059C4` |

## 最终冻结交付复核

最终隔离包：`C:/Users/陈俊森/AppData/Local/Temp/short-video-audio-caption-ed804468-1bc0-4e1a-b225-ebba70356239/package/win-unpacked/短视频工作台.exe`。审查者独立比对：除 `resources/backend` 外280个文件与字幕前端包 `9688e78c…` 名称及SHA-256全等；包内backend与该次 `backend/studio-backend` 构建输出175个文件名称及SHA-256全等。最终桌面EXE仍为 `AD525C32EAC2C13E3BA994C564B023633F92F21B0DE7E09489F037D3D1440976`；前端bundle `index-CEu7rLs-.js` 为 `574B4804C592A5E2733BC0F05173F0FDAFBC8E4085E6441792EA14F6E3A6B4EC`。

最终后台为 `A78C689191C5A97E7BC7ECCE255AFDD51B57E22C0398367E913F2D5BBAE701C5`。此前 `131683DC…` 后台的结论作为过程证据保留；最终结果使用下列相同包的新实测，不混用旧版完成状态。

最终同包报告：`src/app/tests/.cache/stage7/bf97d71a-32e1-4eb5-a372-b10c2d63edaa/audition-report.json`，SHA-256 `D3C0B03296CEE4C8A98678509EC40A4FD2814326ED115CE27FBACC0C853935A1`。8项全部通过，正常退出0，实际包路径正确、显式新profile、hidden/muted/isPackaged均为true。审查者独立核三份WAV的SHA、三个字幕快照对应的真实cue样本区间，并实际查看最终 `subtitle-before-speech.png` 与 `subtitle-real-cue-playback.png`：均为正确制作页、只有当前短句，后者为已就绪/真实配音播放状态。此前截图旧帧不再用于最终结论。

最终成片报告：`src/app/tests/.cache/stage7/11e80d32-0333-41e3-8e96-b0ef13a1c32c/caption-render-93e34dc8-9f5a-42fb-9e88-0e60e902457d/caption-render-report.json`，SHA-256 `9C018D19CD9FCB76B13BFF3507A8D40536E59B560938574452206B567D5854A5`。报告明确记录最终包EXE、最终后台及上述A78C… hash；渲染仅复用已验证的公开测试PCM，不再调用TTS。审查者独立读取实际文件验证：

- 成片4cue、490752样本、307帧，尾差0.009333秒，小于1帧；SRT完整拼回46字稿件。
- 原配音与渲染 `voice.wav` 的PCM data共981504字节逐字节相同；原配音文件hash与报告一致。
- 4张实际成片帧hash均与报告一致。已查看第1/4帧：第1帧“现，”同行，末帧“最后一句也要完整保留。”完整；圆角蒙版随当前字幕布局，没有整段常驻堆叠或孤立句尾标点。
- 直接读取ASS物理行，实际为 `字幕应该跟着声音逐句出` / `现，`、`每次只显示一小段，`、`不能把整段文案堆在屏幕` / `里。`、`最后一句也要完整保留。`，没有闭标点独占行，聚合后仍为原4个时段/完整稿件。

`stage7-caption-render.cjs` 的最终 `--latest-package` 只替换所用包路径，并把actual executable与backend hash写入报告；再次审查后确认没有新增网络或用户数据入口。该脚本最终SHA-256为 `D2310BDE2DF2CC990481D0401EBA55ADC8E811BE48C48F1C6904CCFCFDFE67CE`（前表A7AF…为加入此版本绑定前的审查快照）。

## 收口与适用自检

代码与此次隔离交付检查通过。审查者自行执行的证据为Python相关15项、Node本机HTTP集成3项、字幕helper/model12项、标点新增测试及各内存RED反证、资源/PCM/hash/文字核验；真实在线/隐藏UI及完整mask媒体4项由主控执行，审查者读取记录、实际文件和截图复核。无桌面接管，无真实用户稿件/配置/密钥读取，无付费API调用。

- 窗口按钮、原生菜单/图标：本轮未改；未独立重验原生窗口框，不据内容截图宣称通过。
- 工作区高度/滚动/少量列表：最终制作页截图布局正常；未扩展为全窗口尺寸矩阵测试。
- 主题/焦点/浮层：本轮未改；字幕本身不再堆整段，相关预览与成片已查看；其他焦点/下拉层级未重验。
- 表单/列表/弹窗/快捷键：本轮仅沿现有行内稿件编辑；主控真实renderer流程已走，未宣称全量快捷键人工测试。
- 文案/反馈/单一主按钮：本轮未新增文案或主动作，既有行为保持。
- 离线/实际运行/隔离：上述证据齐全，最终包在独立用户Temp；profile与产物均隔离。WPF/STA不适用。扬声器听感、用户最终验收、提交合并和正式发布仍分别办理。

编码部分无 UI 差异，窗口层级、卡片高度、主题焦点、浮层、表单、文案等视觉检查不适用于两处 stdin 修复；字幕增量的适用视觉与运行证据已在本记录分别列明。
