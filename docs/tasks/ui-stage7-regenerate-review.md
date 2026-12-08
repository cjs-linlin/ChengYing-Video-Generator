# 阶段7音量与二次生成：独立审查

反馈日期：2026-12-07；最终复审：2026-12-08。独立L2审查角色，未参与产品实现。结论：本轮已实施差异与隔离交付通过，无未关闭代码阻断。音量增益、发布页当前效果叠加、多阶段来源修正均已关联源码/实际产物复核；最终真打包版11项、双源恢复、完整源码桌面10项及离线195/85项均通过。用户已明确发布预览和实际成片两个地方都有问题，但未取得其失败成片/任务：实际成片原故障仍未定位，不能宣称找到或修复了缓存根因，也不等同于用户验收完成。

## 范围、基线与权限

- 接续 `feat/ui-stage7-delivery`，HEAD/main 为 `60ac3fca61ec5df89283e6db93d5e28111727b5a`。保留原阶段7全部未提交改动，不新建/切换分支，不提交、合并、push或覆盖正式包。
- 用户反馈音量最大仍偏小；主控已收到补充“能听到，但明显偏小”。本轮不按完全无声或系统设备故障处理，不改变系统音量。
- 用户另反馈：首次关闭字幕生成，再返回打开字幕/阶段标签后第二次仍像旧效果，并后续明确“两个地方都有问题”，包含发布预览和实际成片。已知截图位于标记“原片”的发布页；没有拿到用户失败成片/任务，旧后台与新包的受控off→on对照均未复现同样的成片失败。发布页缺少当前叠加是已证缺陷，不能据此解释全部实际成片反馈或推断缓存根因。
- 当前可见验收包为 `C:/Users/陈俊森/AppData/Local/Temp/short-video-audio-caption-ed804468-1bc0-4e1a-b225-ebba70356239`，显式manual profile保留9条任务。审查者不读取该用户profile、不接管或关闭其窗口；只读源码/任务记录，后续按授权可用CLI及独立隐藏测试。
- 已重新实际读取工作空间与项目AGENTS、个人偏好、软件开发技能、长期开发偏好、代码审查手册及审查规则。审查者在交付文件中仅新增本记录，测试缓存位于新隔离目录，产品文件不改。

## 修改前音量链路

`StageEditor.vue` 的配音滑块范围0–1，音乐0–0.5；显示值直接乘100，分别是最大100%与50%。`desktop/core/output-spec.cjs:17`、`stage6_audio.settings_values` 和任务/音乐配置保存校验也使用这些范围。配音1只保留原电平，音乐0.5会将源电平减半，当前UI无法增加较轻的原素材电平。这是已确认的能力边界；扩展增益需求不等于已证明原文件静音或系统设备错误。

`ProductionAudioPlayer.vue` 只消费准备好的混音文件：未设置HTML `muted`、未把HTML `volume`调低。`desktop/main.cjs:283` 唯一 `webContents.setAudioMuted(true)` 受显式 `launchProfile.headless` 条件约束，用于隔离隐藏测试。用户已明确“听得到”，不再把headless或系统输出列为本轮已证根因。

制作试听与成片都走 `stage6_audio.mix`：配音/音乐分别线性增益后，经过共享 `alimiter=limit=0.95:level=false:latency=true`，再按既定样本预算输出独立 `mix.wav`。该模块明确原 `voice.wav` 不经过增益。`narrationFingerprint` / TTS内容键不含voiceVolume或BGM音量，因此只改混音增益无需重新TTS。

`useProductionPreview` 的sample signature包含voiceVolume与volume；修改任一音量会取消当前示例试听，重新点击按新参数准备。`previewKey` 包含相同混音设置、音轨摘要与模式，`preview-service`还核对实际report的voice_volume/bgm_volume及样本/hash。暂未见音量变化仍命中旧增益文件的代码证据。

主控已将配音最高扩至2（200%）、音乐最高扩至1（100%），保持共享限幅与原始配音不变。复审同步覆盖UI、productionSettings、Python settings_values、任务校验、音乐配置/模板保存及旧值兼容。现有语音模板字段主要是音色/语速/provider；未为本轮擅增模板数据字段或重定义旧值。

## 修改前二次生成状态链路

| 环节 | 只读发现 | 当前判断 |
| --- | --- | --- |
| 字幕开关 | `StageEditor` 发出update:settings，`App.stageSettings` setter写入 `subtitle.value` | 当前界面值有明确状态入口 |
| 阶段标签 | `updateProjectSetting('showTags',...)` 克隆工程并发update:project，进入stageDraft | 属于工程快照，与字幕setting分离 |
| 返回制作 | publish页 `navigateTo('create')` 只切页；result页处理封面草稿后切页，没有把字幕或showTags重置为旧值 | 未见返回本身覆盖这些字段 |
| 再次生成 | `App.generate:966` 每次传入当下 `subtitle.value` 与 `cloneProject(stageProject.value)` | 没有发送旧任务ID来复用成片 |
| 主进程启动 | start handler先 `stageSession.sync({...job})`，normalize当下project，再复制完整job为settings快照 | 不依赖滞后的自动同步设置覆盖此次job |
| 归档与渲染 | task-service从当次input分别捕获project/settings，分配新taskId；新render-plan明确传 `showTags:project.showTags` 与settings | TTS缓存可复用，成片仍重新渲染，不等于复用旧画面 |
| 渲染后端 | `multistage_media`按此次 `settings.subtitle`生成字幕资源/ASS，按 `plan.showTags`叠加标签 | 两个开关独立生效入口存在 |
| 成功与恢复 | generate成功后load新response.id；loadTask从新归档settings恢复subtitle，resetStageState恢复project/showTags | 本轮源码与打包版受控对照已生效；用户失败实例仍缺失 |

修改前发布页 `App.vue` 的 `MediaPreview` 使用 `:src="video?.url" tag="原片"`，只显示视频和参数，没有制作字幕/标签叠加；结果页才使用 `result.video` 且标记“成片”。因此原发布预览确实没有表现当前制作效果，本轮已补当前设置叠加，并明确原片与成片参数。用户后续还报告实际成片问题，该部分不由这张原片截图证明，也不能将预览修正写成缓存修复。

## 本轮隔离验证合同

1. 以公开固定短稿与合成视频在全新profile首次关闭字幕/标签生成，记录实际start payload、新任务settings/project、render-plan和产物字幕事件数。
2. 从真实结果/发布流程返回制作，打开两个开关、填标签，验证状态保持；再次生成新taskId，核对第二次payload、归档、render-plan、SRT/ASS与成片实际像素。第一任务产物应保持原样。
3. 区分发布“原片”预览与真正新成片。若两次归档字段与成片正确，只把所观察到的预览落差写成原因，不编造“旧缓存已修”。
4. 增益测试使用低幅度合成PCM验证voice1→2、music0.5→1的实际RMS约翻倍；高峰输入验证共享限幅、样本数/起止脉冲不变；原voice.wav字节和TTS调用次数不变。
5. 检查最大值在试听/成片/保存/恢复中一致，拒绝非有限值和越界值，旧有效设置原义保留；新旧音量下的试听key应不同、TTS内容键应相同。隐藏静音测试可验证文件电平与时钟，不能冒充人工扬声器听感。

本次用户原报的二次成片缓存缺陷尚无证据；主控已完成以下安全对照。新增预览显示差异与原先成片反馈分开审查，不能把新预览发现误当成已复现的旧成片缓存根因。

## 音量增量独立复审

稳定差异为：`stage6_audio.settings_values` 配音最大2/音乐最大1；`desktop/core/output-spec.cjs` 同步校验；`task-service.cjs` 和 `material-library.cjs` 同步音乐最大值；`StageEditor` 两滑块与 `src/LibraryConfigFields.vue` 音乐编辑边界同步。默认1/0.15和旧值含义保持；没有改增益公式、TTS键、采样预算或共享限幅。库的试听HTML volume本来可到1，继续按真实保存值播放。

审查者实际运行：

- `node --test tests/material-library.test.cjs tests/stage6-core.test.cjs tests/stage6-preview.test.cjs tests/stage7-gain.test.cjs`：24/24通过、退出0。覆盖边界/伪类型拒绝、保存重开music1、旧0.15含义、TTS键不变、缓存内容与混音报告核验。
- Python `test_stage6_audio.py`：7/7通过、退出0，证据目录 `src/app/tests/.cache/stage6/42dfef1b-545b-4dd7-b0f6-8475b797b7e8`。quiet voice200%输出样本精确翻倍；音乐100%相对同atempo链的50%基线约翻倍（±1LSB）；原voice PCM不变；高峰合成输入仍限幅≤0.95、样本及首尾脉冲无延迟。
- 将旧1/0.5上限仅恢复到内存模块，以原新增实际增益测试复跑得到 `ValueError: 配音音量无效`，证明新回归可捕获旧能力限制，未改磁盘产品。

主控起初假设atempo=1的常量PCM仍逐样本等于1000，实际为998；改为同处理链50%/100%对照合理。这是夹具断言修正，未改混音算法来迎合测试。

全部Python/FFmpeg及调用它们的测试命令整个exec均使用require_escalated，仅合成媒体、假服务或临时库，无用户profile/密钥访问。音量代码未发现阻断，最终包的真实增益试听/成片证据见下文。

## 二次生成基线：真实两任务对照

主控报告：`src/app/tests/.cache/stage7/5b3fe097-41c5-49f1-935a-f32fd47c3ad5/regenerate-report.json`，SHA-256 `6AF45C75200C58367E23164FD327D52C18D017D1CEFF4E0CD0584A270A01604D`，通过且退出0。脚本使用真实renderer/IPC/归档/FFmpeg，TTS为明确离线fixture；不能把它写成线上TTS或扬声器听感验证。

审查者独立读取两个实际meta、render-plan、视频和PCM hash，并查看两张成片截帧：

| 产物 | 首次关闭 | 返回后第二次打开 |
| --- | --- | --- |
| taskId | `2026-12-07T15-35-17-095Z-233728b4` | `2026-12-07T15-35-44-728Z-4fcd1905` |
| meta/settings.subtitle | false | true |
| meta/project.showTags | false | true |
| render-plan两个开关 | false/false | true/true |
| SRT | 不存在 | 有“字幕随当前设置生成。” |
| 实际视频帧 | 无制作字幕、无“准备阶段”标签 | 有制作字幕和“准备阶段”标签 |

两个video hash不同；第二次完成后重新计算第一视频hash仍与首次报告相同，旧产物没有被覆盖。两个 `成片/voice.wav` hash相同，脚本实际断言narration调用仅1次。该对照未复现“新成片沿用关闭效果”。原反馈截图的发布原片没有当前叠加，仍是已证的预览信息缺口。

## 发布预览增量：独立审查与已关闭发现

主控局部增加 `MediaPreview` 可选aspect/overlay，保留原无aspect分支、player ref和seek；wrapper按ResizeObserver容纳所选画幅，字幕复用既有样式与真实cue辅助方法，标签采用独立CSS；页签文案区分阶段、原片时长/尺寸与成片时长。无重定义生成缓存或TTS逻辑。

当前发现：

| 发现 | 影响与优先级 | 证据 | 关闭条件 | 状态 |
| --- | --- | --- | --- | --- |
| 恢复多阶段工程后，发布画面可为第一原片，标签/字幕却来自封面阶段2 | P2，新预览正确性问题 | `task-repository.cjs:119` 固定inputVideo为project.stages[0]；`main` load-task把该inputVideo返回video；App新publishEffectStage按保留coverSource.stage_id取阶段2，而原增量MediaPreview仍src=video.url；有效v2封面来源进入openPublish不重新selectPublishCoverStage | 将预览src/metadata/error目标与同一实际stage source token绑定，并用两个不同来源/封面选阶段2/恢复后再发布的隔离用例核对画面与tag/cue | 已修，源码与双源实际运行复审通过，关闭 |

该发现属于本轮新增发布叠加差异，不是旧成片缓存缺陷。原一阶段off→on测试无法排除此路径。主控现将 `publishEffectSource` 按同stage source token解析，MediaPreview的src/error均绑定它；进入发布时watch同步旧 `video` 给选帧消费者，保留原选帧秒数，并清理重开/切阶段的时钟。审查者逐项读取修正，来源同一性逻辑成立。新增两阶段用例使用首段1.5秒彩条、次段2.4秒红片，第二次恢复后实际断言发布视频duration2.4及阶段2标签，通过并正常退出0；已查看实际红片、阶段2/“演示阶段”和相应短字幕的发布截图。

单段新预览报告 `39799b5a-617b-4c77-9a5a-a060bf2cab37/regenerate-report.json` 通过；其products未记录高增益字段，不单独据此宣称高增益UI通过。最终两阶段脚本已记录并断言voiceVolume/musicVolume与后端report均为2/1，已采用其新证据。其他MediaPreview resize/overlay基础结构未发现新增代码阻断，最终发布图的当前短字幕/标签可辨，画面与对应阶段一致。

## 最终冻结包与独立实际增益

包根目录：`C:/Users/陈俊森/AppData/Local/Temp/short-video-gain-preview-81b5dfbd-28f6-4341-9d0c-c8dd96542077`。审查者逐文件比对：175个包内后台文件与本次 `backend/studio-backend` 构建输出名称及SHA-256一致；当前源码树69个desktop/dist文件与包内对应文件SHA-256全等。桌面EXE仍为 `AD525C32EAC2C13E3BA994C564B023633F92F21B0DE7E09489F037D3D1440976`，后台为 `F2299298A1AED8FDBF91F83A12E36002EF9701E49087195F37DEFECF28826E15`。

审查者使用这个实际冻结后台，经 `runBackend` / Windows wrapper运行四组 `stage-media --audio-plan`。输入仅为此前隔离测试已生成的公开“这是我的声音。”PCM，未调用API或用户manual profile；音乐链用同份公开PCM充当本地音轨夹具。证据：`src/app/tests/.cache/stage7/independent-frozen-gain-029e0ad9-e321-4ae4-8a1b-0b73153f1de0/independent-gain-report.json`。

| 实际冻结输出 | RMS | 相对旧最大值 |
| --- | --- | --- |
| 配音100% | 0.112612 | 基准 |
| 配音200% | 0.224141 | 1.99038倍；峰值被共享限幅约束 |
| 音轨50% | 0.0571293 | 基准 |
| 音轨100% | 0.1142585 | 2.0000003倍 |

四份均为89856样本，原voice PCM逐字节保持；原缓存文件hash保持。配音200%峰值0.950012（PCM16量化误差小于1LSB）；其他峰值更低。这是实际冻结混音电平/限幅证据，不是线上TTS或扬声器人工听感结论。

## 发布预览修正版本指纹

| 文件（相对src/app） | SHA-256 |
| --- | --- |
| `src/App.vue` | `9691105AE733C244E0CEA5A0C85AF2959D45B16103834205735D76ACE2661D75` |
| `src/cover/MediaPreview.vue` | `CD55EC6B357BA63C2FE5BC7C284C05DA7E6571BD8E63B2762A70FD5AEB279411` |
| `src/cover/publish-effects.css` | `41A698BC88DCEF4F9C678A34FAF3E7F5C138B6314131C12DB6C2487FC8858330` |
| `src/stages/StageEditor.vue` | `55A5AD7B699FC8BEBE1CC983FF824E58D02D78F871F5084B888B8CC18D59B41D` |
| `src/LibraryConfigFields.vue` | `79BA9E959570C8E04ECC86465AA539CEDB507BAFD6B363A24E6A6F80D141F6C0` |

## 音量差异指纹

| 文件（相对src/app） | SHA-256 |
| --- | --- |
| `stage6_audio.py` | `CFCCBB9A1ADDCEB40D2BBF70FED1C833038C149AD370B2C59BC6F196DBEFAE50` |
| `desktop/core/output-spec.cjs` | `F54726E6EF9FE9ED7E4D8F3196D00F961642A281FB57DDC64E6322D52B329E29` |
| `desktop/core/task-service.cjs` | `89673E75E17FDAFE589DA42CAE82C62B29885CF14EED07063A7B2ACAF0FB999F` |
| `desktop/material-library.cjs` | `1B37EFBEA85856B0AA448AC56686AE72F53010FAF85AE2AC2153A01B02402A3E` |
| `tests/stage7-gain.test.cjs` | `F3B297BCBC6036DE0F12B4217DA96FEC0AA905F7DB7690E65811AFECC70CE08B` |

## 修改前指纹

| 文件（相对src/app） | SHA-256 |
| --- | --- |
| `src/App.vue` | `72639BB52C8C3BFE33DA8A2B662ACE26C186E32B708150872B3EEE061FE8EA1D` |
| `src/stages/ProductionAudioPlayer.vue` | `828D91D427B0F6E74FAF9973021D7B4D7AC98F5F100680233AA17E951BA38696` |
| `desktop/core/preview-plan.cjs` | `E8B04148D649C7015D7742D9ED0061E35885AD15F1EF85431B9389DBC9A34348` |
| `desktop/core/output-spec.cjs` | `ACBC4485EB42C710D722635F508FB0E3EE4F88BCE4E2147C1DA959F79507281E` |
| `stage6_audio.py` | `57004EF841E267FC8B39F645CFFF65268C38F097176830B27EFEFDF247D8BD4F` |

## 最终证据收口

以下由主控运行，审查者读取报告、日志、实际文件与截图复核；不冒称全部由审查者重复执行。

| 检查 | 最终证据（相对src/app） | 复核结论 |
| --- | --- | --- |
| 源码双源恢复、最大增益与两次生成 | `tests/.cache/stage7/dda78cbc-6fae-42e1-859e-d3e6faa1ef02/regenerate-report.json` | 通过、退出0；两份新meta/render-plan分别false/false与true/true；两份均保存/实际报告voice2、music1；2.4秒阶段2来源断言通过。已看 `screenshots/publish-effects-on.png` 的红片、阶段2、“演示阶段”与短字幕，P2关闭 |
| 最终真打包版、真实免费Edge与两次冻结成片 | `tests/.cache/stage7/4f9ccea7-3c6d-4a69-8e13-3f53c4337a63/audition-report.json` | 11项通过、退出0；isPackaged/hidden/muted均true，最终包路径正确；试听时钟、非静音文件、200%/100%增益和开启效果后的实际成片通过 |
| 完整源码桌面 | `tests/.cache/stage7/c065f2f0-fe04-49b1-b4cf-b692cdf2a10d/ui-stage7-regression-report.json` | 10项通过、首次退出与重启退出均0、隔离audit无error。覆盖库保存/重开、目录、试听、单段和4段3连续转场30/60fps、封面/导出、元数据快开、64MiB复制取消、受控删除、持久化 |
| 最终离线回归 | `tests/.cache/stage7/9f7a09ec-812d-47a6-8886-2af5224b3cde/unit-regression-report.json` | Node/Python两个run均code0；已实际读取日志末尾：Node195/195、Python85/85通过 |

对应报告SHA-256依次为：

- 双源：`28E6254D6B78452149EF89521DEE27902AF29C33F7691326561BEB04DF417B26`。
- 真打包：`60A96F07CF6278A3E348A61B0EA2BDD884DF831A61372DCB6A70D34BF8ED666D`。
- 源码桌面：`467982840D7CC12DDCF8458A11BF5136057FD9410D50722806E88D97D4F82F5A`。
- 离线：`81F2DF6D65EF64FBB23693305EC59F6AA48AFDD675677B451514360E89E20BCF`。

对最终打包版额外完成了独立文件核验：后台仍为前述F229…；7处报告引用的实际WAV hash均一致；两份实际meta、render-plan都按开关保存，voiceVolume=2、volume=1；首次字幕事件0，第二次4；均490752样本/307帧；两份video hash不同且完成第二次后首次video仍匹配原报告；原voice PCM逐字节相同。已实际查看 `package-publish-on.png`、`actual-off.png`、`actual-on.png`：发布页显示当前标签/短字幕；第一实际成片无标签字幕，第二实际成片有“准备阶段”与当前cue。新包此次受控二次生成可用，不以UI开关状态代替成片证据。

最终产品指纹与前文一致：App9691105A…、MediaPreviewCD55EC6B…、stage6_audioCFCCBB9A…；没有在复审过程中修改产品。未重复运行已经通过的全套测试。

## 结论边界与适用自检

本轮音量范围增强与发布预览缺少当前效果已完成；审查新增的阶段来源P2已修并复验，无未关闭代码阻断。**用户明确表示实际成片也有问题，但其失败成片/任务未取得，原故障根因仍未知**。旧后台和新包的受控off→on均通过，只能证明这些已记录路径可用；不得写成“已定位旧缓存”“缓存故障已修复”或用户实际失败已彻底排除。后续如提供失败实例，应按原始meta/计划/产物继续定位，不改写此结论。

主控记录旧可见验收进程仍在，当前新稿件不强制关闭或丢弃。本审查未接管该窗口，未读取manual profile；新包隔离验证通过不代表已替换用户可见验收桌面。正式包、用户数据、提交/合并/push均未触及。

- 窗口按钮/菜单/图标：本轮未改；不以内容截图宣称重验原生窗口框。
- 工作区/滚动/少数据：已看最终发布与阶段2画面；完整源码桌面报告另覆盖最小窗口/少数据，未扩展为全尺寸人工测试。
- 主题/焦点/浮层：本轮保留既有组件；新增字幕/标签在实际截图中可辨，未宣称全面焦点/浮层审计。
- 表单/列表/弹窗/快捷键：库配置保存/重开与滑块最大值、原片ref/seek入口、实际返回制作流程有证据；其余沿用原实现。
- 文案/主行动：画面预览、阶段N、原片/成片参数分明；发布页保留一个开始生成主动作。
- 验证/隔离交付：独立24/7项及冻结文件对照、主控最终11/10项与195/85项证据齐全；隐藏静音不等于扬声器人工听感。WPF/STA不适用，用户验收和版本同步另行办理。
