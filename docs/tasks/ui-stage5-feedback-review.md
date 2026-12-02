# 阶段5验收反馈独立代码审查

2026-12-02。审查者 `stage5_feedback_review` 未参与本轮实现，仅写本记录并运行自有隔离检查。分支 `feat/ui-stage5-production`，HEAD/main 基准仍为 `6314424`。本报告覆盖 `ui-stage5-feedback.md` 的 8+4 项验收反馈增量，前轮 `ui-stage5-review.md` 为已审基线；不把全部相对 HEAD 差异重复认定为本轮新增。

**当前状态：冻结版独立代码审查通过，无未解决 P1/P2；新增并发问题已修复并独立复审。** 未操作用户窗口或系统剪贴板、未读写正式任务与素材库、未安装依赖、未提交、合并或推送，也未进入阶段6。运行/视觉测试和用户人工验收仍分别办理，不将代码审查结论替代完整验收。

## 已核对范围

- `StageEditor.vue` / `StageInlineEdit.vue` / CSS 的统一焦点、字幕预设选中、紧凑工具栏、空槽与本地文件粘贴、双行口播与阶段标题选择；`video-clipboard.cjs`、preload、main、App 的关联接线和源授权。
- 素材库模板点击编辑与二级页箭头；全站焦点和浮层 CSS；内置字体 manifest、随附 OFL/版权文件、Node 原字节接口、浏览器 FontFace 与 Pillow 同源字体选择。
- 字幕蒙版共享几何/透明度曲线、旧 null 字幕框保留、编码后蒙版帧；BGM 专属尾淡出及原始音频完整性。
- 配音选择、缓存请求规范化、连接私有存储、Python Provider/逐句合成与媒体读取门禁；重点检查 pitch / model / connectionRevision 入键、Key 仅在 stdin 与 secrets 中出现、无伪造词界、旧 Edge 零音调键兼容。
- 六首新增音乐 manifest/生成脚本/CC0 声明：均为项目确定性合成，新增文件独立于旧曲目；五款字体均随附对应官方 OFL 和版权声明。

## 本审查者实际执行

1. 初轮 Node 定向 23 项：11 通过，12 失败。通过项为内置字体 3 项、蒙版 helper 2 项、原逐段缓存 3 项和模型其余 3 项。失败项为 App VM 测试未注入新 `DEFAULT_COVER_FONT` 的 11 项，以及旧模型测试仍期待 connection 必须拒绝的 1 项；已通知主控适配，不能提前记为通过。这些是集成中测试合同缺口，未冒充产品缺陷。
2. Python `test_builtin_cover_fonts` 独立实跑 4/4 通过：五字体文件摘要、GB2312 一级 3755 常用字覆盖、真实 Pillow 字体渲染差异、安全边距与对比封面、圆形白边居中裁剪。通过现有 `runBackend` / runtime 定位器执行，无系统字体安装。
3. 剪贴板 helper 独立纯函数探针 10 个断言通过：引号绝对路径、file URL、普通 HDROP Unicode 多文件、文本本地路径与非法路径拒绝；只使用内存 fake clipboard，未触碰系统剪贴板。
4. 实际 MP4 蒙版与音乐尾淡出定向运行因 Windows 沙箱中的 Node → PowerShell 子进程链挂起，在现有 runner 180 秒超时后退出；没有取得媒体通过证据。SiliconFlow 本地 HTTP 契约同受该链路影响，已停止本轮重复运行。第一、二项纯 Node 配音键/连接测试在挂起前通过。按主控要求不并发重复大媒体，最终冻结后只做必要增量；该环境受限不作为产品缺陷。需真实子进程链时应使用已记录的提权执行方式。
5. 冻结后独立重跑前述 Node 定向 23/23 通过：App VM 11、内置字体 3、工程/内容键/累计样本/拆分 4、逐段缓存 3、蒙版 helper 2。初轮 12 项测试合同缺口已关闭。
6. 经主控明确授权，仅新增独立回归 `tests/stage5-start-gate.test.cjs`，实际提取生产 `start-job` handler，在内存替换连接/媒体 I/O。独立运行 1/1 通过：两个请求都先过初始门禁；第一进入制作并保持运行；第二连接解析完成后返回 `DRAFT_BUSY`，不再制作且不改第一任务的取消/进度标识；第一完成后正常释放门禁。
7. 独立核对六首新增音乐的实际文件 SHA-256、CC0 声明、三类各两首、默认 15% 和 1.5 秒淡出，全部通过。manifest 的 LUFS 元数据均在 -20±1 范围；本审查者未重新测量实际响度，不将元数据核对冒充频谱/响度实测。

## 中间态发现与复核

| 发现 | 影响与证据 | 当前状态 |
| --- | --- | --- |
| task-service 单一旧 Edge 正则仍验证所有服务音色 | 原 `validate` 的 `zh-(CN\|HK\|TW)` 规则拒绝新增 wuu/yue 方言音色和第三方 alex；已及时通知主控 | 现已改用 `normalizeVoiceSettings({...requireImplemented(s.tts), voice, rate})`，静态复核关闭，待冻结回归 |
| main 新 `normalizeSelection(job.tts)` 缺对应 import | 集成中一次读取显示调用已加入而 import 尚未加入，会阻断正式生成；已即时通知主控 | 随后读取 import 已补，静态缺口关闭 |
| single-job 后端仍硬编码 Edge | 原旧单片 runTask 分支写入 tts 配置后，调用 media 时固定 `--provider edge`、未传 pitch；会使记录与声音不符 | 已在复制前以 `STAGE_PROJECT_REQUIRED` 显式拒绝非 Edge 或非零 pitch。桌面正式 schema2 入口不受该兼容门禁限制，静态复核关闭 |

## 冻结版独立发现

| 问题 | 级别与影响 | 独立复现 | 复审状态 |
| --- | --- | --- | --- |
| 连接校验的 await 打开重复启动窗口 | P2：`main.cjs` 的 `start-job` 初始忙碌检查后新增 `await ttsConnections.resolve`，返回后不再核对运行状态。两个 SiliconFlow 启动请求都能穿过最初门禁，第二个在第一个已运行时继续启动，覆盖当前 job/取消控制器并并行制作，可能重复付费和错误任务进度 | 从冻结文件直接提取实际 handler，在无文件/无媒体 VM 中延迟两个连接解析并保持首个 runTask 不结束；修前实际观察 `afterFirst=1, afterSecond=2, concurrentWork=true`。未重写产品状态算法，未调用真实 TTS/媒体 | 主控在异步校验后至设置 running 之前重查完整门禁；随后路径同步。原实际 handler 探针已落为新独立测试，修后 1/1 通过，已关闭 |

## 12项需求代码覆盖

| 用户要求 | 冻结版核查结果与边界 |
| --- | --- |
| 全站暖黄焦点 | `focus-theme.css` 在入口全局加载，原生 focus-visible 与 Element Plus wrapper 使用同一暖黄变量；已有业务区域继续沿用 V12 |
| 字幕预设强选中 | 三款按钮具有选中边框/角标和 `aria-pressed`，状态由实际字幕颜色/蒙版设置驱动 |
| 模板/音乐紧凑顶部栏 | 已并入 StageEditor 项目名右侧，模板、管理按钮及下一步均为真实入口 |
| 空视频槽及本地文件粘贴 | 内部源仅复制引用/区间；文件经 preload webUtils、main 路径解析与 stageSession 授权。epoch 与 stage 仍校验；编辑文本时不劫持剪贴板 |
| 双行口播、阶段标题选择 | 口播按钮双行截断，textarea 真双行；标题为可聚焦按钮并维护选中状态；原 Enter/IME/Esc 合同保留 |
| 模板卡进入编辑 | 卡片标题和预览使用 edit 入口；明确套用按钮仍保留原套用行为 |
| 柔边字幕蒙版与成片 | 共享几何和透明度曲线，明确 color/image 使用柔边，旧 null 保留字幕框；本审查者 helper 检查通过，实际 MP4 像素由运行测试补齐 |
| 五款内置标题字体 | Node 和 FontFace 返回 manifest 同一原始文件，Pillow 按相同 ID/摘要选字体；随附 OFL、版权和来源，系统/自定义字体仍兼容。无 asar 打包配置会分发整个 desktop 资产目录；本轮未制作安装包 |
| 二级页箭头、配音浮层 | 二级页采用独立返回箭头+标题；弹层 append-to-body、popper 使用共享高层。按钮可聚焦并有 aria-label；实际键盘/遮挡结果归运行测试 |
| 三套高对比封面、安全边距、圆形白边 IP | 追加预设不覆盖用户旧配置；标题有字重/描边且图形边距按实际 ink 调整，Pillow 真实圆形居中裁剪和白边已独立通过 |
| 三类各两首音乐、统一响度/15%/尾淡出 | 六个独立新增 CC0 文件和 manifest/原创合成脚本完整；旧音乐与已存音量/倍速保留。fadeOut 经配置、模板、App、任务白名单到两个渲染器，仅处理音乐支路 |
| 中文 Edge 全音色/音调、SiliconFlow | 音色正则/在线过滤覆盖 zh/wuu/yue，Edge pitch 为整数 -10至10；预览/逐段实际准备同参数。SiliconFlow 模型/连接修订入键；连接保留私有 secrets；Provider 错误脱敏且禁重定向，逐句各自真实合成/解码/累计 PCM 边界，words/rawEvents 为空，未伪造词界。无用户 Key，未调用真实付费服务 |

## 最终审查结论与限制

本轮中间态三个集成缺口、测试合同缺口和冻结后发现的一项 P2 并发缺陷均已关闭，冻结正式代码未发现剩余 P1/P2。本审查者执行的 24 项最终 Node 定向、4 项 Python 字体和纯剪贴板探针通过；曾超时/停止的媒体与 HTTP 运行保持未通过记录，不以开发者或其他测试者的通过结果替换。

主控正在执行完整 Node 回归，独立测试者另行执行隐藏静音 Electron 运行/视觉验证；真实桌面、系统剪贴板兼容性和听感仍由最终隔离运行/用户验收确认。本审查未操作用户界面，不声称已完成这些人工步骤。任何后续正式源码变动需针对增量复审；不据本结论提交合并或启动阶段6。

## 冻结源码指纹

在主控明确冻结、并发 P2 修复及新测试定稿后生成。路径均相对 `src/app`；后续变化按增量复审。

| 文件 | SHA-256 |
| --- | --- |
| `desktop/main.cjs` | `f25e46826fa338cd915aa0aa1cc758479c0d9d7b7e3f3dc8c75f959e0e04aed6` |
| `desktop/preload.cjs` | `ad3f4a242d3871eab29074b812d6ef4f719305699775a348ed5ac2415720788a` |
| `desktop/tts-connections.cjs` | `e4e3aca2a0088b42dfeaf7b77116969697a04bf80846e6058735090a7771d896` |
| `desktop/material-library.cjs` | `ccca51c72341d76de4a5b3665522b13ea82162308981f0586c5f30cc4adf23c6` |
| `desktop/core/tts-selection.cjs` | `53d5ed02f06481af6f5c92058b565f722fb52a8da2163746dc5dacd293de0496` |
| `desktop/core/project-model.cjs` | `22e9f96318038c2cc4975ebea6e2c3795a26b2145b14abdebba630f4e3340aca` |
| `desktop/core/narration-service.cjs` | `949d2798c23f969d54b679934aa16668b27168bed2e970269681ec660aa48e01` |
| `desktop/core/task-service.cjs` | `7352259defdc0b9d1c7ece6d5c4432e632599ce77d3e056bb6fc6d29d356691e` |
| `desktop/core/video-clipboard.cjs` | `407ec305131d142098c2369ea431af400c6517d5840240844eead857486c936f` |
| `desktop/cover-fonts.cjs` | `fdda470ca4256f37ba592f24939878721262c7e952f57afddaa4ef5ad0ca49ed` |
| `desktop/assets/fonts/manifest.json` | `664ec5e8ba8de9718c8d1fa58a1304bb5a7df9ca8ba0f82f56e31070d66dedec` |
| `desktop/assets/music/manifest-v2.json` | `55dd81125599642f8080b24a94d0f4fd84e189df16723312f85e3c96f9ffd02b` |
| `desktop/assets/music/CC0-V2.md` | `a942be053769d4882084352e752802cc3aec5c36bdc6ba7ef2ad418acfd2d4d3` |
| `src/App.vue` | `777536f77dc3bfe9ac0c4942fa7cd264eebb412db4f8a11f480fc976ade8c679` |
| `src/MaterialLibrary.vue` | `a9dd96d8be75be36d17c37e094858f2ebaea2b2de445f694c8e3bd2c6a090ffc` |
| `src/LibraryConfigFields.vue` | `ea0feaaa8a609713bb1aa6445af090923b2790119273ee00a23701582b3757d8` |
| `src/TtsConnectionsDialog.vue` | `065e799bb6aba02c2db3e5fe950b6d30be9929b88c50815ced54b21c87604731` |
| `src/stages/StageEditor.vue` | `4adc98e183288cfb03eae4975832388767f13a650fcbc89c335176b032a578db` |
| `src/stages/StageInlineEdit.vue` | `5d9402626f123a91bc3d97b5c1f8b9afba7dc15df91f20d1dc1b37c08f0e29bd` |
| `src/stages/stage-editor.css` | `6ff372d7f86ed3115daa25aacd47d7251aaadbfa817a036a2ef80a8c4fdd3d94` |
| `src/focus-theme.css` | `d644152a85f4dd6506af06a99f9e3c1e05057a227252756456a7972d1f037b8a` |
| `src/subtitle-mask.mjs` | `63e60f97255ed94618c70caa44a6126f7b5a6384511433b78d730c985afccffd` |
| `src/cover-fonts.mjs` | `baee8044289504555c5057d4bda10fa55d80827804884dd6a1791dd46296e265` |
| `src/tts-profile.mjs` | `bc39c953ecc415bb728f3a0685d5db6fb09125ce6d0869c603036e248cef4444` |
| `src/settings/ArchiveProgress.vue` | `a25940eabf44fa452617b3e79fac9cfb7ba5358d591b4d79af499c9000e0b455` |
| `src/settings/TaskReadOnlyView.vue` | `dec7333a55e49d7386bfe0490691dfb4c3aae018e70b70796db132343011198e` |
| `src/settings/StorageSettings.vue` | `740cbe39f4eb460a423b96b2fca11f733d74edde52e8258080e271737c5e9946` |
| `tts_provider.py` | `26555a4b9c7ef7c8f0ae0a5ee1b68168f73a623134364c765b1b88c196af8a76` |
| `voice_service.py` | `56a6922a78e898477430d549db2bb2058ba34c2f3e3f343b179f9200bae722b9` |
| `narration_prepare.py` | `52149b6b2a5dde76b75b700a8aaf244197bc5d64f4ebeb754461eba45a8462fe` |
| `multistage_media.py` | `69ba9724251f50f0cab5de9d4f59a9d334f9f237b67692211dd8c3273989f5d0` |
| `media_prototype.py` | `f8e9295cbd78ee0fee9a78d9d0137729322c0a02cdcb81ac49e89dea16341903` |
| `platform_assets.py` | `7c9b9142399bccd8826a55037672fc90adb800d5bad0f38698e6d8333719d52f` |
| `tests/stage5-start-gate.test.cjs` | `2a7d18252a85077b7228a70fd17242c71ec5785c88ae83dce4ede738cb28f285` |
| `src/cover/stage3.css` | `9533ba94809989665c99dbb84d913139538890bfe33210c55cd31ef45f0cc557` |
| `tests/fixtures/voice_backend.py` | `04b89736c4fd46a223a753e7d4098de62813b4f1a94edc3dd4c365cc4f6e5f5c` |

## 最终两项小增量复审

本节只核查主控指定两文件，未重跑全套或大媒体。`main.cjs` 与新增门禁测试的指纹仍与上表一致。

1. `src/cover/stage3.css` 末尾的圆形头像明确使用 `object-position:center!important`，覆盖旧靠右/靠下定位，保持与 Pillow `ImageOps.fit` 默认中心裁剪一致。圆形、cover 裁剪、白底及白边保留；边框为 `max(2px,.75cqw)`，在默认 22% 头像宽度下接近 Pillow 的头像直径 3.5% 边框。该两项是展示细节修补，不改封面源、文件写入或任务状态。静态复审通过；实际浏览器截图继续由运行测试核验。
2. `tests/fixtures/voice_backend.py` 仅将离线音色目录扩至 10 项，覆盖辽宁话、港台、wuu/yue，并接受 Edge `--pitch` 与 SiliconFlow `--stdin` 请求。代码不导入 Provider 或网络模块，试听只把已存在的受控 fixture 音频复制到隔离根内；输入 fixture 与 resolve 后输出路径都必须位于 root。stdin 的凭据不落盘、不打印，也不进入正式 Provider；本次没有改变测试 helper 或其写入边界。该文件不等于真实厂商音色/音调听感验证。静态复审通过。

主控另报告其完整 Node 140/140 及新增门禁 1/1（总计 141 独立项）通过，属于主控实际运行结果，本审查者未重复执行或改记为自己执行。两项增量没有引入新的 P1/P2，维持独立代码审查通过；表中现保留 36 份源码/测试指纹。

## 配音空态滑块最后增量复审

只复核 `StageEditor.vue:313–314`。配音面板的滑块和时钟增加 `currentNarration.status === 'ready'` 渲染条件，使 empty/stale/queued/preparing/failed 状态不再显示不可用的拖动柄；ready 状态继续显示原样本范围、数值与 seek 事件，且仍在 locked 或尚未选为播放音轨时禁用。原 disabled 中重复的非 ready 条件移除后不影响行为，手机视频控件与配音数据/请求/播放函数未改。

本审查者将这两行按原文本在内存还原，得到 SHA-256 `135534019e00545475707b90bdfc28fa46be41deae35fc96dc9f0d81fc97e43d`，与此前冻结指纹完全相同，确认只有指定两行变化。静态增量复核通过，表中已更新为 `4adc98e183288cfb03eae4975832388767f13a650fcbc89c335176b032a578db`。六段窄窗空态的实际截图由独立测试者另行补测；本审查未重跑全套或大媒体，维持无未解决 P1/P2。
