# 阶段7验收反馈：真实试听失败

2026-12-07。用户报告新版两个试听失败，截图明确显示配音准备错误：utf-8 codec cannot encode surrogate。优先修复此可复现问题；旧安装包排障暂缓，不扩展新版功能。旧包CRC已通过、未签名、原D目录继承Low标签，未运行安装器；原样副本在C:/Users/陈俊森/AppData/Local/Temp/short-video-legacy-b913e87c，待具体安装弹窗。

## 范围与基线

接续尚未验收的阶段7，在feat/ui-stage7-delivery上修验收反馈；当前main/HEAD仍60ac3fc，保留原阶段7所有未提交改动，不提交、合并、推送或覆盖正式包。按L2 Bug修复处理，主控分析/实现/真实隔离验证，独立角色复审。只调整配音JSON输入的编码处理及回归测试，保持既有V12界面与业务。

## 已复现证据

使用实际已交付studio-backend.exe，沿生产runBackend/PowerShell wrapper发送固定“这是我的声音。”的合法UTF-8 JSON，在全新隔离目录失败：`处理失败：'utf-8' codec can't encode character '\udc82' in position 69: surrogates not allowed`。记录为src/app/tests/.cache/stage7/586f1773-bb28-497b-a433-78a1d00982da/old-frozen-result.json，与用户截图同类。没有使用用户稿件或真实配置/Key。

根因：narration_prepare与voice_service使用json.load(sys.stdin)，冻结Windows进程不能保证stdin的文本编码。Node写入UTF-8字节，Python按系统默认编码产生损坏字符，随后请求hash UTF-8编码失败。platform_assets早已使用stdin.buffer显式UTF-8解码，未覆盖到这两个入口。先做错误编码输入回归，确认修复前失败，再最小修复。

## 验证合同

- 单元回归使用真实UTF-8字节、故意非UTF-8的stdin文本包装，逐字保留中文及补充平面字符；不靠删字/替换字符消除错误。
- 固定示例与逐段配音分别验证，音乐单独试听不依赖TTS。真实Edge仅固定公开短句，不调用付费接口或用户密钥。
- 新冻结后台在新临时目录，完整走实际Electron/IPC/播放，检查音频非空、可解码和时钟前进；不把离线fixture通过冒充在线结果。
- 当前验收包/数据保持；新包只从正常用户Temp运行，显式profile，所有EXE探测不得使用无隔离参数的版本开关。用户现有窗口不通过CUA接管。

## 用户追加：字幕整段堆叠

2026-12-07 用户提供第二张截图并明确要求一并修复字幕显示。截图处于配音待更新状态；StageEditor 的旧静态回退只按句号拆分，逗号/破折号长段会整段展示。已在实际旧包的全新隐藏profile复现：`0a03f3bb-c0ac-4f86-96ec-6b3e60f6f944/audition-report.json` 中DOM显示39字首句。该目录静态截图抓到上一帧首页，不作为视觉证据。

按现有UI设计规范做L1局部修正，不重画页面、不猜测配音时间：未生成配音只展示首个14字以内的静态短句；准备好后使用真实Edge词事件的cue时段；静音/尾部无cue时不回退首句、不显示空蒙版。改稿/音色/选择阶段时清除旧字幕播放位置。前端辅助方法使用grapheme分割，避免截坏emoji。后端Edge原有14字/3.5秒词事件分段与本地缓存键均不改。

实际成片排版核查另发现句尾标点单独换行，与CSS不同；仅修正media_prototype.subtitle_box_layout的中文换行禁则（闭标点跟前字、开标点跟后文），不改稿件、cue时间、音频、变速或缓存。新test_stage5_mask标点回归修前失败，修后完整4项含真实FFmpeg媒体通过。

## 当前验证与构建

- UTF-8新2项/4子例修前失败、修后通过；独立审查Python相关15/15、本机HTTP真实pipe集成3/3。冻结voice --stdin本机HTTP中文emoji字节合同另通过（假凭据、非有效音频，不冒充在线）。
- 首个试听修复包：`C:/Users/陈俊森/AppData/Local/Temp/short-video-audition-b0b8fef2-b712-41fc-8393-c1a3d5f72d80`。真实Edge源服务、打包配音小喇叭、音乐小喇叭、同步混音、实际阶段中文配音、素材库音色IPC共6项通过。三种试听均有非静音PCM、SHA、完整FFmpeg解码、HTML readyState4与播放时钟前进证据。报告 `src/app/tests/.cache/stage7/5f482dfa-6353-482f-8205-44eea734fdef/audition-report.json`。
- 字幕前端包：`short-video-audition-subtitles-9688e78c-f7ac-4e16-a2cc-6bf23fc748fb`。同上并增加未生成字幕与真实词cue连续切换，共8项通过，10.224秒公开测试稿分4个短句；报告`11e80d32-0333-41e3-8e96-b0ef13a1c32c/audition-report.json`。准备状态截图已改等明确“试听本段”，不把缓存刚生成的截图当已就绪。最初静态图抓到首页，已加双rAF和绘制等待，在`1832023a-5ab2-4bdb-a5ab-9b2b2aa96310/subtitle-before-speech.png`补采且实际查看，确认只显示短句。
- 新增字幕helper+相关model 12/12，Vite构建通过。首次全构建在正常C Temp的esbuild临时文件删除遇Access denied；改用独立D测试缓存运行前端构建通过。没有降低ACL、安全设置或应用sandbox。最终运行包仍放正常用户C Temp。
- 测试过程纠正三处夹具假设：renderer fetch自定义音频受CORS限制，改对独立唯一新增缓存做hash/PCM校验；流式WAV的HTML duration可能Infinity，真实时长按生产合同取sampleCount/48000；ASS一个cue可有多个物理行/转义片段，按共享时段聚合核对。均未当成产品修复，不修改协议/CORS。

## 最终隔离交付与复核

最终包：`C:/Users/陈俊森/AppData/Local/Temp/short-video-audio-caption-ed804468-1bc0-4e1a-b225-ebba70356239`。一键入口`启动修复版.cmd`默认复用此前人工验收profile，并检查同profile不能重复启动；`启动验收.cmd`仍使用此包全新数据目录。最终backend SHA-256：`A78C689191C5A97E7BC7ECCE255AFDD51B57E22C0398367E913F2D5BBAE701C5`。

1. 同一最终包8项真实Edge/桌面检查通过，own隐藏进程正常退出0：`src/app/tests/.cache/stage7/bf97d71a-32e1-4eb5-a372-b10c2d63edaa/audition-report.json`。配音/音乐/混音非静音、解码、时钟；静态短句；实际阶段配音与固定示例独立；真实词cue连续切换；素材库音色IPC均有记录。人工扬声器听感仍待用户验收。
2. 同包冻结后台实际生产v2成片：`11e80d32-0333-41e3-8e96-b0ef13a1c32c/caption-render-93e34dc8-9f5a-42fb-9e88-0e60e902457d/caption-render-report.json`。复用已验证公开测试配音，无重复TTS；46字原文分4cue，490752个48kHz样本（10.224秒），307帧30fps，尾差0.009333秒。SRT、按时段聚合ASS文字完整，981504字节PCM与原配音完全相同。4张实际输出帧，已查看第1/2张，标点跟前字、蒙版随短句宽度，无整段叠字。
3. 独立复审完成，见[审查记录](ui-stage7-audition-review.md)。非后台文件280个与前端修复包全等，后台175文件与本轮构建输出全等；独立核对报告、样本/字幕、WAV哈希和实际帧，无未关闭阻断。
4. 用户明确回复“放弃当前未生成稿件，关闭旧窗口并打开修复版”。已实际读取电脑控制技能及授权规则，仅操作对应旧验收窗口的正常关闭/原生确认；没有强制终止。旧窗口退出后，以显式原隔离profile启动新包（PID39652）。实际查看新窗口，首页9条任务与分页可见，旧包窗口已无，只保留一个新验收窗口。启动前受控归档内8份meta已留哈希（另一条旧格式任务不使用meta），不重置任何任务或配置，不恢复用户删除项；正式包和真实默认数据不改。

## 本轮文件清单

产品：`src/app/narration_prepare.py`、`voice_service.py`（UTF-8输入）；`src/app/src/stages/StageEditor.vue`、新增`subtitle-preview.mjs`（短句/真实时段/清旧位置）；`src/app/media_prototype.py`（中文标点换行）。

测试：新增`test_tts_stdin_encoding.py`、`subtitle-preview.test.cjs`、`ui-stage7-audition.cjs`、`stage7-caption-render.cjs`；更新`test_stage5_tts_upgrade.py`的字节pipe夹具及`test_stage5_mask.py`的标点回归。补充本任务/审查记录和项目AGENTS接续状态。旧阶段7已有改动全部保留，不夹带提交、不合并、不push。

## 六项自检

- [x] 窗口：实际新桌面太阳图标、窗口按钮分层可见；旧窗口正常关闭，只保留一个新窗口。
- [x] 工作区：新截图沿用原布局；短句不整段占据预览，无新增滚动或撑高。
- [x] 控件/焦点/浮层：未更改主题控件；新截图无本轮遮挡重叠。全站焦点/浮层未重做全量回归。
- [x] 表单/列表：未改现有结构；实际原隔离任务列表和分页可见，行内编辑用于公开长句测试。
- [x] 文案/反馈：未增加说明条或主按钮；无cue时不显示空蒙版，不回跳首句。
- [x] 验证/隔离：相关单元、真实在线、打包播放、实际成片与独立复审均有证据；所有测试与包隔离，人工听感待验。

当前状态：本轮已修复并交付，待用户复核；阶段7保持当前分支，不提交、合并或推送。
