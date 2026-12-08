# 阶段7：回归与桌面交付

日期2026-12-03。用户在明确阶段6提交合并及阶段7工作的顺序后回复“开始”。阶段6已本地提交60ac3fca61ec5df89283e6db93d5e28111727b5a并快进合并main，合并后git status --porcelain为空；新分支feat/ui-stage7-delivery从该干净main建立。阶段7不提交合并、不push、不覆盖正式包。

## 范围与角色

按UI-07-01/02执行L2技术维护与交付验证：既有功能全链路回归、打包路径/资源核验、独立临时待验收目录与配置、一键启动说明。不重做UI、不恢复CLI/Skill/插件/自动发布，不修改正式任务数据。具体项目V12风格仍按已确认稿；2026-12-03新偏好用于本阶段适用检查，不据此重画主题。

主控负责打包入口、隔离启动参数和集成；独立审查核对差异与资源；独立测试只写测试及报告，不改产品，不操作用户现有窗口。既有回归优先离线与自身隐藏静音Electron；真实桌面保持现有书面授权边界，仅本任务窗口。

## 当前预检

现有打包入口打包本地应用.ps1固定.venv launcher与node_modules/electron/dist，和实际runtime.local解析不一致；默认输出也会覆盖旧output目录。实际Python312解释器可用，依赖从项目.venv/Lib/site-packages加载，但PyInstaller未安装。Electron41.10.7与FFmpeg9.0.2本地可定位。冻结依赖的安装不在现有“不可安装依赖”授权内，先完成代码/离线回归和可审查打包入口，必要时对隔离工具安装单独确认；不自动安装。

## 实施合同

- 打包脚本走现有runtime locator；全新临时输出目录，旧产物不删不覆盖；提供preflight和日志。
- 验收包显式--studio-profile-root指定所有配置/归档/缓存目录。正常无参数启动行为保持；隐藏验证模式必须同时指定独立profile，禁止挂接真实窗口或假造后台。
- 包内含真实冻结后台、FFmpeg/ffprobe、字体/音乐及对应许可，Electron使用本地runtime，不无意联网下载；依赖缺失明确失败。
- 先跑单元/Python/全链路，再在新包验证实际app.isPackaged、媒体与资源，记录未执行外部服务/跨机器/签名等边界。
- 打包完成交独立临时手测包和单一最新验收窗口；原片/正式配置/旧包不动。

## 执行记录

- 阶段6检查点60ac3fc已本地快进合并main，工作区干净后建立feat/ui-stage7-delivery。阶段7仍不提交合并。
- 用户明确批准例外：仅在本次隔离打包目录下载/使用缺失免费构建工具与FFmpeg对应许可。PyInstaller6.19.0及其依赖用pip --target写入tests/.cache/stage7-package/345b2abe-7969-4f21-9532-f5b188d80d02/tools，未安装到现有Python/venv。构建缓存同在该临时根。
- 官方FFmpeg9.0.2 essentials归档SHA256为4705843ccaaf54257c16ad90f3e952ece33c17df964ecf7bfdbb0f49c7171077，与官网校验一致；归档内ffmpeg/ffprobe与项目现有运行工具逐字节SHA一致，仅提取匹配版本的原始GPLv3许可和README。
- 首轮打包失败为winCodeSign同时解压macOS符号链接的权限问题。保留失败日志，仅向隔离工具缓存提取官方包的Windows文件，再从全新输出目录重跑，EXE图标编辑仍开启；第二轮完整构建成功。npmRebuild:false禁止包构建重装项目原生依赖。
- 独立审查发现并修复封面预览临时文件越出profile的问题；实际入口改用app.getPath('temp')。同时将一键启动改为等待本次Process对象并读取其ExitCode，避免PowerShell5.1成功打开GUI却因LASTEXITCODE为空误报失败。
- 首轮全量Node185/185、Python81/81通过，12个旧golden原文件前后哈希一致；新增profile隔离测试3/3通过。源码UI及实际打包运行由独立测试继续。
- 中间v2构建目录：D:/AI-Workspace/Temp/短视频验收-20261203-v2-26f54b1c；已被下文最终C盘系统临时目录替代，不作为本机运行入口。含真实EXE、冻结Python后台、FFmpeg/ffprobe、5款字体、内置音乐、原始许可与一键入口；b1e0375f包同样只保留为构建沿革。
- 普通无参数启动保留原路径；只有显式--studio-profile-root才重定向13类Electron路径；--studio-headless必须同时带独立根且窗口隐藏静音。包级验证允许既有启动流程读取免费Edge音色目录（不传稿件、不合成、不使用Key），其余媒体测试继续用声明的离线配音缓存，不将其冒充线上TTS。

- 额外回归修复：实际3任务截图中首页按任务数把grid行数降为1，导致少量卡片拉满主区。TaskHome.vue只移除动态行数，固定两行；窄屏与素材库采用同样两显式行及必要局部滚动。遵从已确认“少数据不拉伸”，未改任务数据/业务/主题。v2含新dist index-Ch7TCqXS.js/index-TQXyoZTg.css，冻结后台和EXE不变，单独补几何与截图回证。

## 最终运行目录与包级验证

最终入口为`C:/Users/陈俊森/AppData/Local/Temp/short-video-stage7-1580887d/`。D工作区包继承Low完整性标签，即使放入未编辑的原Electron，`--version`也在main前以0x80000003退出；相同全部文件复制到正常用户Temp后实际包运行通过。没有改系统或工作区ACL，没有关闭Electron sandbox，没有修改二进制来规避。builder默认输出改为用户Home下的AppData/Local/Temp新UUID，避免AppContainer的TEMP重定向及工作区Low标签。本机D包只作构建/诊断沿革，不作为可用运行入口。

独立回归见[ui-stage7-regression.md](ui-stage7-regression.md)，独立审查见[ui-stage7-review.md](ui-stage7-review.md)。最终包与审查版本的456个运行文件及启动脚本逐字节一致；最终实际包报告为`src/app/tests/.cache/stage7/aab34598-4faa-4685-b99c-f5fc976ec656/ui-stage7-package-report.json`。`app.isPackaged=true`，13类路径重定向中的关键运行路径实测在自有profile；菜单已移除，隐藏测试窗口静音。真实视频readyState4、1920×1080、播放时钟0→0.170087秒，封面自然宽1080，meta未改写，测试进程正常退出0。仅对自身隐藏测试窗口关闭后台节流以测播放时钟，未改产品默认节流或显示用户窗口。

冻结后台及FFmpeg/ffprobe的SHA与`415a4ef0-895d-4233-b76e-177a7e5f3a69`实测一致。四段三转场1080p30/60分别156/312帧、均249600音频样本、该样例尾差0秒；逐帧PTS、全程解码、完整原voice PCM及mix样本数、内置字体中文封面通过。没有将离线配音缓存写成真实在线合成或人工扬声器听感。

## 误启动与用户授权恢复（必须保留）

14:38对照诊断时，主控错误地假设打包应用支持无profile的`--version`。该包忽略该开关，短暂以默认profile启动，而非保持隔离。已明确向用户报告；不能声称本轮全程零真实数据触碰。实际默认目录写入为3个内置封面预设、6个内置音乐预设与对应6音频、两项初始化标记，以及Chromium缓存。未执行制作/删除/导出；任务查看缩略图只写userData缓存，不重写任务meta。

用户明确选择“移除本次新增项”后，按恢复清单核对源SHA，锁定素材库，再仅移除9个精确ID和两项迁移标记，将6音频移动至已备份的临时目录；未删除音频。独立只读复核确认25→16、保留16项记录顺序/内容逐项一致、其他字段不变、6音频哈希完整、无锁残留。当前素材库SHA为`5b3376e4a76025d0f5f6315c383984b9af5f5408ce2c000b46969874c81ab05d`。Chromium缓存未回滚，不保证误启动前原始JSON字节完全复原。备份、恢复候选、精确清单和结果在最终目录的`默认素材库恢复备份/`，没有混入应用package资源。后续所有产品EXE探测必须显式指定独立profile，隐藏测试同时带headless；不能用无profile的版本探测。

## 当前交付与改动清单

- `desktop/main.cjs`、`desktop/core/profile-root.cjs`：启动时先设独立路径，隐藏验证必须明确隔离根，封面预览临时文件归应用temp；正常无参数启动兼容。
- `scripts/build-acceptance.cjs`、`scripts/collect-python-notices.py`、`scripts/collect-frontend-notices.cjs`、`打包本地应用.ps1`：runtime定位器、全新临时输出、拒绝旧目录、日志、真实冻结后台、本地Electron及工具/资源/许可、一键入口；不安装到原环境。
- `src/home/TaskHome.vue`：只修少任务行数拉伸，保持两行常规卡高和原分页/业务。
- `tests/profile-root.test.cjs`、stage7回归入口与`tests/helpers/electron-ui-harness.cjs`：隔离路径及完整业务/包/布局回归，原fixture/golden不改；测试调试失败保留并明确与产品缺陷区分。
- 本任务、计划、审查/回归报告与`docs/screenshots/ui-stage7-*.png`：更新交接和实际截图，没有共享规则/模板或正式包变更。

当前可见验收窗口PID16348已验证存活、有原生窗口句柄与标题“短视频工作台”，使用实际C目录EXE及显式原隔离profile`26b0855e-c6a7-41db-b6c8-b5329bf802a5`，保留启动前9条任务及两条已删除样例的状态；原任务窗口已不在，无强制关闭用户窗口操作。`继续现有验收.cmd`复用此profile，`启动验收.cmd`默认打开包旁的全新“验收数据”。程序包约671.5MiB，需保留整个package目录，不能只复制EXE。

## 六项自检与边界

- [x] 原生窗口控件配置保留，菜单移除；EXE7张图像匹配自有ICO，实际包运行验证。
- [x] 工作区/分栏/时间轴对齐；3项首页卡332px/网格680px，分页底距24px；少数据不拉伸。
- [x] 当前V12主题及预设选中态复用；标准/最小/125%/150%渲染缩放检查，局部字段实际可达；未穷举所有控件状态。
- [x] 素材保存/重开/另存、列表/分页、字段行内编辑及归档取消/删除/重启按适用用例通过；小窗口14字段实际滚动可达。
- [x] 固定示例与稿件分离、Toast/复制反馈、主要制作/导出操作维持已验收规范；没有新增通栏或悬空按钮。
- [x] Node188/Python81与独立源码UI/媒体/真实包回归有记录；当前手测包及profile独立。误启动事故及用户授权恢复已单列，不隐去该过程。

未执行真实在线TTS/付费服务、扬声器主观听感、Windows系统DPI切换/跨屏、跨机器、签名或安装器验收。交付为独立便携目录包；WPF/STA不适用。阶段7代码及验证交付完成，待用户验收，未提交/合并阶段7、未push，未覆盖正式运行包。
