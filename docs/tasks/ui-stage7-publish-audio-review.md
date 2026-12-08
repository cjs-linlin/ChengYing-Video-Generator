# 阶段7发布页真实音画预览独立复审

## 当前结论

2026-12-08，L2独立审查。发布页无声的源码原因已确认：此前 `App.vue` 将 `MediaPreview.src` 连接所选阶段的原片，只在DOM上叠加标签/字幕；生产配音及BGM混音从未进入该媒体元素。原片4秒、配音约10.92秒的时间差也符合这一实现。该结论针对发布预览，不证明已定位用户此前实际成片异常的根因。

最终差异复审通过，无未关闭阻断。发布页已改播真实整段低清混音MP4；最后源码隔离UI四项与同一最终包13项报告均passed、正常退出。全量Node199/Python86在最后选帧钳制前完成，该三行增量另有相关19项和最终UI/同包回归，不冒称重新全量200项。最终资源一致及实际成片off/on帧已独立核实；残留一项原片元数据展示小问题列于末尾，不影响本轮音画功能通过。人工扬声器听感仍留给用户验收。

## 范围与约束

- 同 `feat/ui-stage7-delivery` 接续当前阶段7验收反馈，基线 `60ac3fc`；保留所有既有未提交改动。不提交、合并、push，不覆盖正式包。
- 本审查者仅只读核对源码与证据、写本文件，不参与产品实现，不读取用户当前profile/稿件，不接管桌面，不调用付费服务或真实密钥。
- 已实际读取工作区/项目AGENTS、个人偏好、软件开发Skill与code-review规则。相关Python/Electron/FFmpeg子进程如需独立复跑，整个exec调用使用require_escalated；验证使用自有隐藏profile及合成媒体。
- 本轮不把此前DOM视觉修复、音量范围修复或用户实际成片故障归并为同一根因。

## 已核实的实施边界

| 位置 | 现有合同与本轮要求 |
| --- | --- |
| `src/App.vue` 发布播放器 | 必须播放真实整段MP4及其内置音轨。字幕、标签已经烧入时移除同位置DOM叠加，播放器不再次应用生产增益。显示整段实际时长，不能继续以原片时长冒充成片。 |
| 原片封面选帧 | 现有 `originalPicker.currentTime()` 直接写入 `coverSource.original_seconds`，属于所选原片时钟。整段预览改为项目时钟后必须保留独立原片选帧或准确显式映射；不可将项目秒数直接存成原片秒数。切原片、阶段、恢复草稿时均需核对。 |
| `useProductionPreview.mjs` | 当前仅create页面enabled，离开会stop。publish需明确可用生命周期，沿用owner/epoch/request/revision和快照验证；旧请求不得晚到替换新播放器。进入publish停止制作页试听，离开/改稿/正式生成必须取消或退休旧预览。 |
| `preview-plan.cjs` | full scope明确全窗0至totalFrames/totalSamples，包含全部阶段、真实样本时间线/变速/转场及完整样式。单阶段及空transitions必须可用；不能依赖leftStageId或伪造边界。 |
| `preview-service.cjs` | 保留受控目录、文件哈希、报告校验、原子缓存、取消及发布URL前二次快照复核。full与boundary身份/缓存必须可区分；音量、字幕、标签、源文件、BGM或样式变化不得命中旧效果。返回full的帧数、样本数、宽高和时间起点。失败应明确可重试，不能悄悄回退成可播放但无生产音轨的原片。 |
| `multistage_media.py` | 复用共享render_v2与stage6_audio.mix，沿用限幅及真实配音缓存，不改voice.wav或重新TTS。当前boundary验证/报告强制选择转场，扩充full时需分别严格验证，不削弱production计划与原边界窗口约束。 |
| 正式任务/成本 | 正式start仍退休预览并读取当前明确设置，预览不产生归档任务、不替换正式生成文件、不修改用户数据。整段低清仍可能较耗时，应维持可取消、失败反馈与受控超时/缓存预算。 |

## 必要验证

1. 离线计划/服务测试覆盖单阶段无转场和多阶段full，精确全窗，非法scope/window拒绝；原audio/boundary路径继续通过。覆盖缓存命中、音量/字幕/标签/源及素材变化失效、陈旧请求和取消、生成互斥。
2. 实际媒体使用无声短原片与明显更长的真实缓存配音，叠加BGM/增益/变速。独立解码MP4检查有音轨、音频非静音、样本与整段时长，查看不同cue/阶段画面及字幕标签；不能只以URL/readyState/报告自述认定有声。
3. 自有隐藏UI检查publish单个有声video、时钟推进、就绪/失败/重试、切页晚到结果丢弃；改字幕标签后重新预览。原片选帧仍对应所选原片与秒数，尤其第二阶段不同源、恢复任务后的场景。
4. 检查原配音PCM哈希/TTS调用次数、正式生成与归档回归；最后使用包含本次前端、desktop和后台的同一冻结包验证。源码或离线通过不可代替冻结包通过。

## 实施后复审

2026-12-08实际读取本轮最终候选差异，未参与产品实现：`preparePublishPreview` IPC进入独立publish kind，`buildPublishPlan`产生真实低清全窗，`--publish-plan`仍复用render_v2与共享混音。单段无转场可用；full严格0到累计终点、禁止leftStageId，production用途和像素校验保留。缓存key含kind、工程/设置、源哈希及音频/蒙版素材；现有原子发布、二次快照核验、owner取消未绕开。

`App.vue`使用独立publish身份和150ms准备调度，离开/改稿/正式生成令旧预览失效；不播放制作页固定声音示例，不再DOM重复叠字。`publish-clock.mjs`按阶段真实样本和倍率将整段播放器时间映射回所对应原片，并反向定位，封面仍从原片截取。helper边界/第二阶段及往返用例已独立执行；新增实际UI断言与截图确认整段2秒映射第二原片3.77秒。

## 编码进度专项

用户反馈“正在生成”时间很长。主控仅只读已知隔离档案，报告该任务已completed，成片10.933秒/1080p60/656帧；本审查者未进一步访问其用户档案。此事实不能推断当时UI死锁，也不能把增加进度反馈说成已定位/修复生成挂起。

新增`encoder_progress.py`只为现有chunk及最终mux编码增加FFmpeg `-progress pipe:1 -nostats`，不改输入、滤镜、编码器参数和混音算法。进度来自FFmpeg实际frame字段，输出到后台stderr；后台stdout继续保留最终JSON合同。画面编码百分比属于当前编码步骤，非整个任务的预估完成度；最终另发核验音轨/帧数/时长提示。

Popen在try/finally内关闭stdout，异常且子进程未退出时kill并wait；非零退出保留实际stderr尾部，未静默成功。Windows父后台仍由既有OwnedBackend Job承载，取消/超时会清理Python及其FFmpeg后代。未改变正式生成/归档状态或终止用户其他进程。

## 独立验证与证据分界

- 独立运行 `node --test tests/stage6-preview.test.cjs tests/production-preview-ui.test.cjs tests/publish-clock.test.cjs tests/runtime-runner.test.cjs`，22/22通过。覆盖full单段/缓存、不同声音失效、示例拒绝、身份/取消、时钟映射，以及后台真实取消/超时/后代清理；退出码0。
- 独立离线实际FFmpeg6帧：产物存在、实际帧进度包含6帧、后台stdout空；实际无效filter非零退出保留原因。受控异常进度触发finally，断言kill/wait/close。三项通过；退出码0。
- 独立实际 `runBackend → Python encode_with_progress → FFmpeg`，观察真实帧后取消：返回ABORT_ERR，所记录FFmpeg PID已退出。未调用TTS、未写产品文件，退出码0。
- 主控源码旧实现RED `c5184b31-394a-4691-874b-a2e9f25a4961`，修后初次报告 `tests/.cache/stage7/1e33e714-11b6-4bf8-918a-b77c33877a81/publish-audio-report.json` 已读取：两项通过，2.6秒MP4视频和音频同长、360×640/78帧/124800样本、解码RMS0.084695717、HTML muted=false/volume=1，播放与暂停时钟正常。报告自有隐藏窗口/写入隔离、无异常；截图已实际查看，标签/字幕和原片/成片时长分别显示。
- 新增完整源码报告 `tests/.cache/stage7/97713352-3de7-4fb2-ac0c-9508a97af9b1/publish-audio-report.json` 已独立读取：四项全部通过，包含真实音画/播放暂停、2秒对应第二原片3.77秒、预览之后正式生成完成。11条实际进度依次含混音、逐片编码、完整音画0/65/100%、最终核验。backend审计包含一次--publish-plan和一次--plan，仅两次narration；无越界写入/网络/错误。截图已独立查看，显示第二段字幕/标签、原片时间3.77、成片时长2.60秒。
- 双源恢复/高增益报告 `tests/.cache/stage7/90dac9af-c008-4f1d-8588-a993649210e4/regenerate-report.json` 已读取，并核对脚本当前断言：两次正式产品分别off/on，meta与render-plan一致，报告voice2/music1，第二次SRT含两阶段真实cue；视频哈希不同，voice.wav PCM哈希保持 `5d61ad1d58617dd6f94f23a3b97954826cf9ab8c00eaa8d109921f4b4fee8941`。该脚本passed仅在隔离核验及零重复TTS断言后设置；该report未持久化完整audit对象，不能凭空引用其中不存在的审计字段。
- 全量首轮app-draft VM缺少clearTimeout属于夹具环境缺口。已核对test差异仅注入浏览器本有的setTimeout/clearTimeout及publish-clock函数，没有修改产品迁就该失败；最终全量结果见下文。
- 最终 `git diff --check` 通过。主控Python计划4项结果已收到；本审查者未冒称独立重跑该组。最终冻结包已built，资源一致与真实打包运行及全量证据均已核实。人工扬声器听感未执行，隐藏窗口是主动静音隔离测试。

本轮源码候选SHA256：App.vue `77562D0490FEEFA1871A647E3D261A612F9D57683A5EF9A4C388E571A901C6AA`；preview-service.cjs `C82256662BDA13D4A8DEA882249F6F06A9791F510A52B5EDF7448E19B359E69B`；multistage_media.py `C2C225D0BECA51BE70B0109E926A0B5B13C1A008AA29812F88D681D33ADD50BA`；encoder_progress.py `869827FDC3D32197B374761583386EF9FF6834C2D870810E85D0B62894A29D40`。后续冻结包须对应这些已复审实现。

## 冻结包资源独立核对

索引`tests/.cache/stage7-publish-active.json`已实际标记built=`2026-12-07T16:37:23.1573332Z`；包根为`C:/Users/陈俊森/AppData/Local/Temp/short-video-publish-fixed-2bdf6a5c-2d5f-4f87-8a00-1dd01ed806be`。只读逐文件SHA256核对：当前desktop与resources/app/desktop共64/64文件、dist与resources/app/dist共5/5文件全部相同；构建产物root/backend/studio-backend与resources/backend共175/175文件全部相同，无缺失/多余/不同文件。

关键SHA256：桌面`短视频工作台.exe`=`AD525C32EAC2C13E3BA994C564B023633F92F21B0DE7E09489F037D3D1440976`；构建及包内`studio-backend.exe`均=`39ACFA60B89E4C808A7098DEAFBA006B9EB3A0E4990F6A04562BA1A7A5762B85`。四个上列产品源码哈希仍未变；PyInstaller spec/Analysis TOC包含当前D盘绝对backend_entry、multistage_media与encoder_progress模块，build-retry日志确认EXE/COLLECT完成，frontend日志确认构建成功。

包资源一致不等于运行通过。首次真实免费Edge打包根`e19e1cb3-d8ab-4bae-ac69-c29a23de41ba`已有13项功能断言，但最终仍因旧总缓存断言7≠5而失败，报告没有passed标记，不能称该整套通过。已独立读取实际缓存manifest，确为audio5+publish2；新脚本分别严格断言audio5/publish2/总7，符合新增整段预览合同，未放宽为任意数量。同包完整重跑`7fd78856-6f0a-4c56-865a-16b4d4505fca`已通过，最后选帧增量的最终重跑见下文。

全量第二轮`3e66aa3c-d84d-4faa-9a79-55b377423b70`未完成：stage6-preview受控runner在异步readFile后才添加abort监听，若此前已取消会漏事件。已独立核对夹具修正新增signal.aborted即时reject，真实产品runBackend原有此前置/补偿检查。主控仅停止核对身份后的自有测试叶进程并重跑相关21项，不把夹具挂起算成产品任务死锁或把部分通过等同全量通过。新的全量根`a166db4f-0ead-4c06-8a7c-20a43d25125c/unit-regression-report.json`已核实passed=true，Node/Python均退出0；日志确认Node199、Python86通过。

同包重跑`7fd78856-6f0a-4c56-865a-16b4d4505fca/audition-report.json`已核实passed=true、13项、无error，不能回填此前e19失败为通过。随后发现选帧最终toFixed(2)可能使末端1.236变1.24，主控在最终赋值后再次按选中原片in/out钳制。已独立核对新增三行及真实App setup测试（末帧结果精确保留1.236）；VM补空querySelectorAll集合只模拟该测试不依赖的DOM，真实DOM继续由隔离UI覆盖。该增量不改生成算法、后台或配音缓存。

最终App.vue SHA变为`9D6CC8CBF900F7BDC88D856FA1B229B6D7CD4C8D772B1F19C4A280CDF61287D5`，替代上列历史候选App哈希。重新构建并替换新包内dist后，独立再次核对desktop64/64、dist5/5逐文件哈希全等；包内backend EXE仍为`39ACFA60B89E4C808A7098DEAFBA006B9EB3A0E4990F6A04562BA1A7A5762B85`。

## 最终同包与界面证据

- `tests/.cache/stage7/7ccb98f4-5a2c-45af-80e2-eb029bf585b7/audition-report.json`已独立读取：passed=true，13项，正常exit0，无forced/error；runtime.isPackaged=true，执行路径为本review已核对的新包，独立隐藏profile。真实免费Edge稿件490752样本=10.224秒，发布预览60fps/614帧、呈现10.233333秒，偏差为帧取整9.33ms；播放器muted=false/volume1、时钟前进，解码RMS0.236117697。关闭/开启字幕两份预览分别0/4cue，缓存严格audio5+publish2。
- 同报告两份实际成片1080×1920/60fps，voice2/music1，分别0/4cue，PCM哈希同为`905b750beeb44a362e71bd19370f546736367167fcc976e5f81620bd31f0bd25`；零重复TTS断言完成。独立实际查看其`actual-off.png`与`actual-on.png`（从各final.mp4在1秒抽帧）：前者无标签字幕，后者有阶段标签、当前短句和贴字蒙版。`package-result-on.png`仍在加载首帧，未用它冒充成片字幕视觉证据。
- `tests/.cache/stage7/fbdbac14-b2f6-444d-a0e6-0fdd1aacf215/publish-audio-report.json`已独立读取：最终源码四项passed、正常exit0、无forced/error，隔离审计无越界写入/网络/错误。MutationObserver记录34条实际`.archive-feedback`变化，包含39/39、0/78、42/78、78/78及最后核验提示；不是仅收到IPC。截图已独立查看，第二阶段标签/短句、原片选帧3.77及成片2.60秒对应正确。

## 非阻断项与验收限制

P3：最终包`package-publish-on.png`在真实12秒原片下仍显示“原片时长00:00 / 原片尺寸待解析”，同屏成片10.22秒正确。该项属于`App.vue`发布页原片元数据展示，不影响已解码有声音轨、真实项目时长、原片时间映射或归档产物，本轮记录为非阻断小项；不能写成所有发布页元数据均已验证正确。

本轮结论仅为当前授权差异及隔离包验证通过；用户人工听感、此前未取得的异常实际成片根因仍未证实。本审查者没有操作用户桌面/现有窗口、启动人工验收进程、改动产品或正式数据、提交/合并/push。主控后续保留manual数据启动唯一新包属于其单独执行与验收记录，不在本review冒称已完成。

以上独立子进程检查均以require_escalated执行，只使用合成无文件媒体/独立临时目录；没有桌面控制、用户profile读取、付费服务访问或Git变更操作。
