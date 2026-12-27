# 项目专属规则

## 通用研发规则

执行本项目的研发任务前，先读取并遵循工作空间通用研发规则 `D:\AI-Workspace\AGENTS.md`，以及 Codex 全局用户偏好。未经用户明确授权，不控制桌面、鼠标键盘或用户正在使用的浏览器界面。

## 项目约定

- 最新交接：用户明确要求当前检查点提交合并并推送GitHub、建立接续分支，后续转其他平台开发。A2未完成最终验收；以docs/tasks/platform-handoff-a2.md为最新状态，下面历史“禁止合并/push”仅为此前授权边界。

- 当前A2已由用户放行，独立分支perf/a2-frontend-preview从干净A1/ee9014a接续；L3双独立分析/裁决已完成，受控清单+有界PCM/单WebAudio时钟+双video实施中。三实时参数前端生效、Next立即切页后台补缺TTS；模板固定示例缓存，编辑/发布真实轨道。见docs/tasks/fast-export-a2.md。当前Vite构建、全量Node244/244与Python98/98通过；隐藏静音UI的15/30秒三轮通过，60秒、旧A1同探针与兼容专项仍在验证，尚不能标A2完成。严禁提前A3/B/C、操作正式窗口/资料或替换正式包、合并main/push。

- 当前2026-12-26快速出片：用户确认A1→A2→A3→B→C，每阶段实测汇报后停止。A1日志/基准完成：Node214/Python96/媒体92通过及独立复审；15/30/60秒诊断成片生成28.193/52.001/90.207s，真实Edge冷3.913s/热6.8ms。既有字幕修复先独立提交76265ee（本轮明确授权），A1从干净交付检查点新建perf/a1-timing-baseline；main旧60ac3fc保持。A2模板固定示例、编辑/发布实际轨道+BGM；A3硬编yuv420p兼容/体积；B去封面及平台选择、留稿件；C共享PNG输入防抖。见docs/tasks/fast-export-a1.md和development-plan当前增量。本条保留A1原始出口记录；用户已放行A2，最新状态见首条；不操作正式数据/窗口或替换正式包，不合并main或push。

- 当前修复：用户要求标签居中避开顶部安全区、字幕按时序短句淡入淡出，并追加要求验证后直接本机迭代。自e28fb35建立fix/stage-label-subtitle-timing（main旧60ac3fc未合并）。实现/验证完成：Node209、Python93、隐藏UI8、独立媒体3及冻结包运行通过，详见docs/tasks/caption-layout-timing.md。更新包在C:/Users/陈俊森/AppData/Local/Temp/chengying-caption-preview-0j9uqu；当前正式窗口仍开着，已问本次关闭/重启与未生成文案处理确认，未确认不控制窗口或执行替换。用户未授权本轮提交合并/push，前一上传授权不自动扩大到本轮。

- 最新2026-12-09：用户明确授权将已验收成映正式安装并上传指定公开空仓库 `https://github.com/cjs-linlin/ChengYing-Video-Generator`。本轮沿当前feat/ui-stage7-delivery收尾，授权本地提交及push该功能分支，不合并main、不改写历史/删分支；此前“目标待指定/不覆盖正式包”为历史边界，现按本条安装授权执行。未找到旧NSIS登记/快捷方式，目标当前用户Programs/成映，安装不搬迁或清理用户数据。见docs/tasks/chengying-install-upload.md。

- 本轮交付结果：NSIS构建及/currentuser安装均退出0；固定Programs/成映已登记「成映0.2.0」，桌面与开始菜单目标已验证。326个负载文件与验收包相同，529个正式/隔离资料文件核对无新增缺失或JSON变化。固定安装EXE以新隔离profile隐藏验证通过并退出0；不裸启动正式库。源码检查点b93b42a已上传指定origin的feat/ui-stage7-delivery，远端SHA一致；该分支为GitHub默认分支，本地main仍60ac3fc未合并。最终提交以Git实际记录为准，保留原11条隔离任务，不迁入正式库。

- 最新重启2026-12-08：用户再次明确要求关闭旧验收后重启。旧验收35724已正常退出；首次成映47580受启动器Hidden模式影响无可见窗口，用户再次授权重启后已清理该自有后台残留，以Normal模式打开唯一成映窗口PID27352/句柄2626424。原manual隔离profile继续使用，11任务保留、meta/task哈希不变；临时启动器同步修正Normal，未动正式数据或业务代码。重启证明在src/app/tests/.cache/chengying-restart-proof.json。Computer Use只用于本任务窗口选择/关闭/显示，用户中途Esc时已停止，收到新的明确重启指令后才恢复。

- 最新2026-12-08：用户选定品牌「成映 / CHENGYING」及A连帧标志并明确启动实现；当前仍接续 `feat/ui-stage7-delivery` 的阶段7反馈（基线c045434），未提交合并push。品牌、标题/封面直接打开任务、新工程标签默认关、双500%音量及双16倍速度已实施，见 `docs/tasks/chengying-brand-audio.md`。Node204/204、Python89/89及追加短词专项4/4、隐藏UI6项、真实冻结Edge长短句/缓存/成片验证、独立复审通过。独立临时包 `C:/Users/陈俊森/AppData/Local/Temp/chengying-preview-3408db16-c0b0-4b4a-9578-e7d7680d4174/启动成映.cmd` 显式沿用原隔离manual profile，现11任务目录保留，不恢复用户删除项。仅运行自有隐藏测试实例；未关闭用户窗口或覆盖正式包。待人工验收，GitHub目标仍待用户指定。

- 2026-12-08用户明确要求上传GitHub：授权将当前阶段7交付与修复提交到独立分支并上传，不据此合并main或发布正式安装包。上传前核对源码/历史，缓存、任务、密钥、构建包未进入候选；8个既有提交中的643个文本blob扫描无实际密钥（旧测试记录task-UUID误匹配已排除）。GitHub账号为cjs-linlin，本地尚无remote；shipin经核对是另一录屏项目，不擅自复用。已向用户询问新建私有short-video-studio或指定地址，目标确认前不配置远程或上传。

- 最新2026-12-08：同stage7分支修发布页只播原片无配音，改受控完整低清muxed预览（真实稿件/BGM/变速/字幕/标签/转场），独立生命周期及原片选帧时钟。新增FFmpeg真实帧数/核验反馈；用户长等任务已completed，未证UI死锁。详见docs/tasks/ui-stage7-publish-audio.md及独立review。全量Node199/Python86、末端选帧增量19、最终源码UI4/真实Edge打包13通过；P3恢复后原片时长/尺寸可能待解析如实记录。最新隔离包C:/Users/陈俊森/AppData/Local/Temp/short-video-publish-fixed-2bdf6a5c-2d5f-4f87-8a00-1dd01ed806be，已显式复用原manual profile启动PID35724唯一窗口；9份meta哈希不变，10任务目录保留。未提交/合并/push、未覆盖正式包/数据。下条重启旧PID37660为沿革。

- 2026-12-08用户明确要求重新启动：确认旧验收进程已退出后，已用原manual隔离profile启动short-video-gain-preview-81b5dfbd...最新修复版，PID37660；首页9任务/分页正常，8份meta哈希不变，仅一个应用主进程并保持打开。本轮Computer Use仅按重启授权核对新包窗口，未放弃稿件、未动正式包/数据。下条“旧窗口仍在”为此前交付时状态，已由本条更新。

- 最新阶段7验收反馈（2026-12-07）：同feat/ui-stage7-delivery修复配音/音乐最大仍小（统一voice≤2、music≤1、保留默认值与限幅）及发布页原片不显示当前字幕标签；多源恢复预览绑定所选阶段。用户确认实际成片也有问题，但未取得故障产物；旧/新off→on真实生成均正确，不虚称发现成片缓存根因。全量Node195/Python85、源码Electron10项、最终真实Edge打包11项通过，详见docs/tasks/ui-stage7-regenerate.md及独立review。新隔离包C:/Users/陈俊森/AppData/Local/Temp/short-video-gain-preview-81b5dfbd-28f6-4341-9d0c-c8dd96542077，启动修复版.cmd保留原manual profile且拦截重复窗口。旧验收窗口仍有可能未生成稿件，未接管/关闭或另开可见窗口；用户上一次放弃稿件授权已消耗。待验收，不提交/合并/push、不覆盖正式包/数据。

- 当前阶段7验收反馈（2026-12-07）：在原feat/ui-stage7-delivery同分支修复冻结Windows后台UTF-8 stdin（两处配音入口）及字幕整段静态回退、静音/尾部回跳、成片中文标点换行。最终隔离包C:/Users/陈俊森/AppData/Local/Temp/short-video-audio-caption-ed804468-1bc0-4e1a-b225-ebba70356239，8项真实免费Edge/打包UI验证及4短句实际成片通过，独立复审无阻断。用户明确同意放弃当前未生成稿件后，使用原生关闭确认正常退出旧验收窗口，显式复用原manual-stage1-4/26b0855e...profile启动一个新窗口，首页9条任务可见；未恢复用户删除项、未动正式包/数据。详见docs/tasks/ui-stage7-audition-fix.md及review。仍待用户验收，不提交、合并或推送。

- 当前阶段7（2026-12-03）：阶段6检查点60ac3fc已按用户授权本地快进合并main；feat/ui-stage7-delivery已完成独立代码/资源复审、Node188/Python81及源码/冻结后台/真实app.isPackaged验证。最终临时包在C:/Users/陈俊森/AppData/Local/Temp/short-video-stage7-1580887d，实际可见验收窗口显式复用原隔离profile保留9条样例。D工作区继承Low完整性导致包main前崩溃，只作构建源；不得通过关sandbox/改ACL修复，默认构建输出改正常用户Temp。误用无profile --version曾短暂触碰默认素材库，已向用户披露并获明确授权移除本次9新增项、移动6音频备份；独立复核原16项一致，详见docs/tasks/ui-stage7-delivery.md。所有后续产品EXE探测必须带显式隔离profile。阶段7待用户验收，不自动提交合并、push、覆盖正式包；下方是沿革。

- 最新授权（2026-12-03）：用户在明确阶段6本地提交合并、从干净main新建阶段7分支、全流程回归与桌面打包交付的顺序后回复“开始”。本轮按该顺序执行，阶段6检查点见docs/tasks/ui-stage6-checkpoint.md。阶段7仍须独立验证和用户验收，不自动提交合并阶段7，不push、不覆盖正式包。下方阶段6“待验收/未提交”为上一轮沿革。

- 验收窗口管理：用户要求每次更新验收桌面后，正常关闭本任务打开的旧版窗口，只保留一个最新窗口；不再不断叠加旧验收窗口。不关闭其他项目/正式数据窗口，不删除旧profile或任务数据。关闭有未保存提示时先核实再处理。


- 最新阶段6修订：制作页同步试听和配音小喇叭用固定“这是我的声音”示例，与当前音乐/音量混音，空白任务可用，不读配音轨。本段/连续试听及转场/成片仍用实际稿件。见docs/tasks/ui-stage6-sample-audition.md及独立sample-review；仍未提交合并。

- 当前授权：2026-12-02 用户确认开始下一阶段，已接受先提交合并阶段5、再新建独立分支实施阶段6“混音与转场”的顺序。阶段5验收收口见`docs/tasks/ui-stage5-checkpoint.md`。仅本地提交/合并，不push，不覆盖正式包；阶段6已在feat/ui-stage6-audio-transitions完成并通过独立源码/媒体/桌面验证，最终隔离窗口保持打开，见docs/tasks/ui-stage6-delivery.md；待用户验收，不自动提交合并阶段6或进入阶段7。下方阶段5“待验收/不合并”为历史状态。

- 最新复核：同分支修字幕贴字圆角底框、彻底移除菜单/太阳ICO、封面五种蒙版与下拉层级、首页眼睛元数据快开；接续 `docs/tasks/ui-stage5-mask-open.md` 及对应 delivery/review/test。用户确认本轮后才提交合并并进入阶段6；当前仍不提交、不合并、不推送、不覆盖正式包。旧字幕“全宽底部渐变”合同已明确被本轮替换；查看产物与恢复编辑解耦。继续保留人工验收profile的9条任务及用户已删除两条样例的状态。

- 最新追加：用户认可阶段5底层配音/尾差，但要求同分支修8项体验及4项字体/封面/BGM/硅基流动能力。当前接续docs/tasks/ui-stage5-feedback.md；人工复核前不提交合并，不进入阶段6。

- 上轮基础授权：用户已验收阶段1–4三项UI打磨，正式启动阶段5；分支feat/ui-stage5-production，实施见docs/tasks/ui-stage5-execution.md。保留已验收UI和既有测试资料，已按L3流程完成真实多阶段业务、独立审查与运行验证，最终隔离桌面保持打开，待用户验收；交付见docs/tasks/ui-stage5-delivery.md。不merge main、不push、不覆盖正式包；阶段6仍未授权。

- 历史接续（此三项已在本轮用户确认通过）：用户手动检查阶段1–4后要求三项UI修复，已在fix/ui-stage1-4-feedback完成简短删除确认、非占位Toast及素材库两行常规卡高，并通过隔离运行及独立审查。已保留原测试数据刷新正式桌面，待用户确认；见docs/tasks/ui-stage1-4-polish.md。阶段5预览继续保留，正式多阶段业务未启动，不能据早期授权越过本次确认。

- 阶段1–4沿革（阶段5当前状态以首条最新授权为准）：项目定位为纯自用半自动短视频桌面工作台。2026-12-02 用户确认仅本地桌面应用、七阶段顺序及五条硬约定，正式规划为 `docs/development-plan.md` desktop-v1.0；桌面阶段1/2均已用户验收合并main（阶段2提交2c6fa66），合并后已确认工作区干净；阶段3已用户验收，并以77ca717本地提交、快进合并main，合并后git status --porcelain为空。已从该干净检查点新建feat/ui-stage4-archive-settings。阶段4已验收，以6314424本地提交并快进合并main，合并后工作区干净。已建立feat/ui-stage5-multistage，当前只补阶段5关键编辑态轻量预览，待用户确认后才做业务；阶段6–7未启动，不推送。当前接续见docs/tasks/ui-stage5-brief.md。当前接续见docs/tasks/ui-stage4-brief.md，历史阶段3交付见docs/tasks/ui-stage3-delivery.md，源契约/过程见ui-stage3-execution/decision/review/test记录。CLI、供 AI 调用的 Skill 和社媒自动推送暂缓；内部 Node/Python/FFmpeg 继续服务桌面，不据历史方案启动额外交付端。首版只逐阶段文字转TTS，按段缓存、局部失效和单段重试；异常倍率提示区间0.5x–2.5x；音乐倍速调节首版移除并兼容旧值。生成前封面支持原片截帧/上传图，从成片选帧仅在生成后成品编辑；默认导出目录仅设置页或导出弹窗，不恢复成品顶部目录栏。原片异步复制并反馈，删除任务清理其受控归档，外部源不删；第6阶段强制至少4段/3连续转场的全程同步验收。V12视觉及待补设计见 `design/ui-baseline.md`，与原稿冲突按本轮明确修订执行。旧核心v1.1已存 `docs/history/development-plan-core-v1.1-2026-12-02.md`，历史阶段1已验收、2/3已实施，不与新七阶段混淆。凭据仍独立secrets.json、不引入keyring；真实第三方厂商暂缓。历史交接文档不构成新的实施指令。
- 完整运行与构建工程根为 `src/app/`。保持 Electron/Vue/Python 及依赖、构建脚本的相对布局；原功能测试位于 `src/app/tests/`，历史交接资料位于 `docs/history/项目交接文档/`。现有视觉规范见 `src/app/DESIGN_SYSTEM.md`；文档中的历史路径、日期和进度仅作为来源记录，以当前代码与本次验证为准。不修改共享模板，重要决定和进度保存到 `docs/`。
- 验证按当前阶段范围执行；不安装依赖、不调用付费服务，默认以隔离合成媒体、受控配音和已有测试核对真实输出。涉及界面时按工作区要求实测，并遵循电脑控制授权规则；隔离验证不得改写真实素材库或历史任务。项目根为唯一 Git 仓库，初始化分支为 `main`，实质迭代在独立分支进行；不自动提交、推送或配置远程。
