# 阶段6独立源码审查

- 日期：2026-12-02；角色：`/root/stage6_review`，未参与本轮正式实现，不修改业务源码、不提交/合并/推送。
- 基线：`3cf1e2ad2be30c674443e83d26ca63ca86c3c231`；当前分支 `feat/ui-stage6-audio-transitions` 的已跟踪差异及新增正式模块/测试。不是仅审查已提交文件。
- 已读：工作空间/项目规则、软件开发 Skill 及审查规则、阶段6 brief、独立分析 A/B、独立裁决合同；以裁决中的 schema3 / project2 / timeline2 和生产计划2为准。
- 工具边界：只读源码和本地测试；不控制用户桌面、不联网、不调用 Edge/商业服务，不写人工验收 profile。正式修复由原所有者完成，本角色复审。

## 结论

**本轮源码审查通过，未发现尚未关闭的 P1/P2。** 该结论不替代独立真实媒体与桌面验收。全程连续转场、各输出组合实证、不同窗口/DPI 的视觉结果、退出和进程清理，仍由独立测试报告单独给出；不据纯逻辑测试宣称这些实测通过。

## 已核对的关键链路

| 检查 | 源码结论 |
| --- | --- |
| 旧任务和新版本 | 新写 schema3/project2/timeline2；旧 schema2 保留 project1/timeline1/30fps 重算，不读时重写。内部更高有效版本归 future，坏类型归 corrupt；未来记录保护延续既有能力门禁。显式恢复升级和生成升级均不改旧文件。 |
| 唯一时间线 | Node 累计样本 nearest/末尾 ceil，30/60fps；各边界半段预算、奇偶半窗、短段退化由同一 timeline 产生。Python重新计算并核对每个边界，不接受任意有效帧数。 |
| 纯画面转场 | `stage6_transitions.py` 输出精确全局普通片段/边界片段覆盖，逐块检查真实帧数；口播不进入 xfade。标签、字幕和贴字底框在转场后按全局时间叠加。预览复用同执行器与全局窗口，生产入口拒绝360预览尺寸。 |
| 共同混音 | 音频试听、边界预览、成片调用同一个 `stage6_audio.mix`；保留原始 voice.wav，后期 gain/loop/旧 speed/fade/amix normalize=0/禁自动增益的限幅只作用于 mix.wav。先全稿混音再切窗口，避免边界音乐从头播放。 |
| 缓存与取消 | owner/epoch/request/revision 和当前内容签名双端复核；替代请求等待旧进程退出，生成先占忙门禁再 retire，cancel 不被忙门禁挡住。缓存原子提交、实际音频样本检查、文件 hash、当前URL持有和受控目录清理已接通。 |
| 输入与路径 | 渲染器不能指定真实预览素材路径/滤镜；主进程从当前授权选择中解析并验证。新授权投影只检查实际消费素材，正式输入仍有 Node/Python 双层白名单。未引入新依赖、凭据存储或远端操作。 |
| 输出与报告 | 五画幅×三个短边档×30/60的前端镜像与 Node 表有契约测试；设置、归档、恢复、实际报告贯通。Node核对真实后端帧率/尺寸/转场/采样事实，并实际核对归档 mix.wav 样本和SHA。 |
| TTS缓存和模板 | 后期增益、音乐、转场、输出参数不进入原 narration key；模板仍为原五项 schema2，套用不覆盖输出和转场。旧非1音乐倍速只读显示并继续实际执行。 |
| 前端交互 | 三种当前稿件声音试听只有一份混音播放器；旧本段/原片与新播放器互斥，签名或页面变化废弃旧结果。边界由阶段ID定位，应用全部发一个工程变更，可一次撤销。原有格内编辑、V12下拉与Toast继续复用。 |
| 字体来源记录 | 本轮附带的许可证原字节恢复和 `.gitattributes` 文本转换保护，经官方OFL摘要回归通过；没有改manifest或许可文字来掩盖摘要差异。 |

## 发现、交回原作者修复与复审

| 问题 | 优先级及影响 | 证据/修复 | 状态 |
| --- | --- | --- | --- |
| 独立配音/纯音频依赖无关音乐和字幕图片 | P2：启用音乐或图片蒙版后，外部文件丢失会阻断本不消费该素材的独立配音或音频试听 | 初版 main.resolveSnapshot 无条件hash相应选择；作者提取 `desktop/preview-assets.cjs`，voice不解析music，所有纯audio不解析字幕，boundary才解析实际启用的字幕图。还补齐 subtitleMask=false 时不读取旧图片。`tests/preview-assets.test.cjs` 真实复跑通过。 | 已修复并复审 |
| 旧非1倍速在新音乐面板不可见 | 非阻断合同缺口：实际沿用旧speed但用户无法解释听感差异 | 作者在 stageSettings 透出 musicSpeed，音乐卡仅非1显示“旧配置 · X.XX×”，未重新开放倍速编辑、未改语音key。源码复审完成。 | 已修复并复审 |

没有把审美偏好、代码格式或既有大文件作为新阻断项。新增逻辑已按音频、转场、预览服务/计划、授权投影和前端组件分别封装；App.vue/main只保留集成入口。

## 本角色实际执行的检查

1. `node --test tests/stage6-core.test.cjs tests/stage6-preview.test.cjs tests/stage5-task.test.cjs tests/output-spec-ui.test.cjs tests/production-preview-ui.test.cjs`：**20/20通过**。覆盖版本/旧meta字节不变/未来类型、累计时钟/短段、30组合尺寸映射、缓存篡改、迟到/取消、纯音频无视频依赖、音乐有界预览和前端请求身份。
2. 修复复审：`node --test tests/preview-assets.test.cjs tests/output-spec-ui.test.cjs tests/production-preview-ui.test.cjs`：**5/5通过**；再次单跑授权投影测试 **1/1通过**。
3. 授权投影测试有效性：只在新 Node 进程的内存 VM 中将 `usesSubtitle=boundary&&` 变为无条件真，再加载同一测试；测试如预期因 `missing missing-mask` 失败。正式源码未变。随后原测试重跑通过，证明它能捕获本次修复对应回归。
4. `node --test tests/builtin-cover-fonts.test.cjs`：**3/3通过**，包含五字体原始字节、OFL及摘要、系统/自定义字体兼容和保留已有库用户选择。
5. 只读核对旧眼睛快开入口未新增probe/hash/restore，新增较重源hash只在显式边界预览快照中进行；输出尺寸 UI 显示实际像素和实际成品fps。

这些是源码和针对测试证据。未由本角色编码全媒体矩阵、运行可见验收桌面或复听扬声器；不能写成已完成独立全程媒体/视觉验收。后续若因实测修改采样、窗口、版本、后期参数、授权或取消链路，须对受影响差异增量复审。

## 六项界面交付检查

- 窗口控制分层：源码入口保留；真实运行由独立测试核验。
- 底部无死白：未引入占位通知；新增面板的窗口/DPI结果待运行核验。
- 卡片/分栏等高：沿用阶段5结构；实际对齐待截图核验。
- 表单单列对齐：新增设置复用既有 ConfigRow / stage5-field；实际溢出待截图核验。
- 冗余说明清理：新增进度使用现有非占位Toast或紧凑播放器状态，没有恢复大面积内嵌提示条。
- 列表组件统一：本轮未改列表，属不适用；新增转场与声音操作复用现有主题按钮。

本结论没有阶段6提交/合并、正式包覆盖、发布或进入阶段7的授权含义。

## 最终增量复审：实际时钟、IPC和滑块

主控在独立桌面/媒体测试发现问题后，交回以下修复。本角色重新核对差异并复跑受影响检查，**增量源码复审通过，未新增未关闭P1/P2**。

| 修复 | 复审结论 |
| --- | --- |
| MP4 concat微秒PTS导致标签在B晚一帧 | 最终叠加前重建 `settb=1/F,setpts=N`；字幕/蒙版前明确 `N+window.startFrame` 恢复全稿相位；输出再重建本地 `N`。三处处理保持同一整数帧序，不改变原chunk数量、累计B、语音样本或全稿音乐相位。没有通过裁音/延长音频来掩盖帧差。 |
| Vue TTS代理对象不能穿过Electron IPC | `stageRequest` 在展开settings后用 `tts:{...ttsProfile.value}` 显式形成普通对象。当前TTS合同为扁平标量字段，工程已JSON克隆，字幕样式显式重建，未暴露新路径或丢失音调/连接选择。新增测试真正调用structuredClone，并核对旧musicSpeed/两路增益/输出字段。 |
| 受控gain slider仅监听change导致实际设置未更新 | 改为 `@update:model-value` 即时设置；没有在滑块事件内启动FFmpeg。签名watch会立刻停止旧播放器、递增revision并取消旧请求；旧进度/结果仍经过serial、epoch、revision检查，不会自动复播。音量不进入narration key。 |
| 声音面板压缩 | 保留同一组动作和全局状态，把本段时长合并状态、raw播放条按已选raw时钟显示，底部raw入口改紧凑文本操作。样式改动未改变任务权限或媒体输入。小窗/DPI及“播过本段→同步试听”的布局由独立桌面测试继续核验。 |

本角色本轮独立执行：

- `node --test tests/app-draft.test.cjs tests/production-preview-ui.test.cjs tests/preview-assets.test.cjs tests/output-spec-ui.test.cjs`：**21/21通过**（App实际setup16项，含真实structuredClone）。
- 使用 `runtime.local.json` 指定既有Python/FFmpeg，并设置 `PYTHONDONTWRITEBYTECODE=1`：`python tests/test_stage6_plan.py`：**3/3通过**。包含本轮实际360边界渲染、30/60下短段覆盖及标签 B−1/B 像素匹配、预览/生产尺寸guard和篡改计划拒绝。自有UUID产物：`src/app/tests/.cache/stage6/d6ef1f17-8720-4497-a4c4-136fd46e31e0/short-boundary-30` 与 `short-boundary-60`。未调用配音Provider或可见桌面。

复审对应SHA256：

| 文件 | SHA256 |
| --- | --- |
| `multistage_media.py` | `8e501cb773d393215162ee4a02126d92b76e20906c8bf0b6ebe2ed66dc725e12` |
| `src/App.vue` | `062b99b631b96d69faa79982f8cc37c83f4b816a8ea0f1d06944fb633bc415b9` |
| `src/stages/StageEditor.vue` | `3c055ad2106fda80ae40be96688df7695c781e62e4eb51d98281a0d60d92589e` |
| `src/stages/useProductionPreview.mjs` | `5c75fddd104f68b7c741e6fcd136f9413214f686ac0c6ff9aeb64de27a8e536e` |

本次实际短边界渲染是定点复审证据，不能替代五动效/30组合/四段三连续/六段混用和完整桌面独立测试的最终结果。六项视觉日志仍按上节的源码适用范围与待实测边界执行。
