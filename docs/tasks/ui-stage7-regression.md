# 阶段7独立回归记录

2026-12-03，独立测试角色。基线为阶段6检查点`60ac3fca61ec5df89283e6db93d5e28111727b5a`，本轮分支`feat/ui-stage7-delivery`。测试角色仅维护测试和本报告，不修改产品业务、不提交/合并/推送，不控制用户现有窗口，不读写人工验收profile。

## Node全量检查

执行`node tests/ui-stage7-unit-regression.cjs`。首次枚举包括全部`.test.cjs`和`.test.mjs`，185/185通过，0失败、0跳过，耗时208.7秒。阶段3golden已启用；用例先复制再导出，原始12个文件测试前后SHA-256一致。首次枚举后主控新增`profile-root.test.cjs`，独立补跑3/3通过：普通启动保持路径、显式隔离路径、重复/相对/磁盘根/链接路径拒绝。合计188个Node用例通过。

日志与可复查清单：`src/app/tests/.cache/stage7/7f925144-5526-4d7e-b22e-4a332e2935d7/`中的`unit-regression-report.json`、`node.stdout.log`、`node.stderr.log`。现有用例保留原有自清理UUID目录；本轮外层TEMP/TMP与证据为stage7独立目录。

## Python全量检查

同一入口执行`unittest discover('tests', pattern='test_*.py')`，81/81通过，耗时111.8秒。先检查Provider调用均为mock或本地合同，执行进程再增加外连socket拒绝保护。真实FFmpeg/Pillow处理照常运行；不是在线Edge或SiliconFlow验证。日志为同目录`python.stdout.log`与`python.stderr.log`。

## 源码生产dist桌面检查

新增可复用入口`src/app/tests/ui-stage7-regression.cjs`，通过真实生产dist/main/preload/IPC和真实FFmpeg处理；只有语音Provider明确替换为离线fixture。自身Electron隐藏、静音、无任务栏，所有profile、归档、导出、截图位于自身`tests/.cache/stage7/<UUID>`。harness仅增加受控stage7根支持，原stage2兼容、路径与symlink/write guard保留。

核心链路与补验通过，证据根`src/app/tests/.cache/stage7/795b3cda-b01e-4e65-85c3-046aa54e9561/`。首轮8条包括素材库保存/重开/另存、独立设置、空白及编辑后固定“这是我的声音”示例、单阶段1080p30、四段三连续转场1080p30/60、封面编辑/导出、首页眼睛metadata快开、64MiB异步归档取消。同步示例不读取轨道；示例及4段实际稿共5次受控TTS，改变转场/规格与生成均无新增TTS。

| 产物 | 帧数 | PCM样本数 | 尾差 |
| --- | --- | --- | --- |
| 单段1080p30 | 39 | 62400 | 0秒 |
| 四段/三连续边界1080p30 | 156 | 249600 | 0秒 |
| 四段/三连续边界1080p60 | 312 | 249600 | 0秒 |

三个产物逐帧PTS、帧数、归档逐段PCM完整拼接、全文件解码和三平台封面通过。封面编辑后视频与三平台封面导出逐字节一致；快开不发后台调用、不改写meta；64MiB复制出现真实字节反馈，取消后staging消失且源哈希不变。

首轮末尾删除断言误在renderer引用Node局部变量`single`，测试脚本失败，原始`ui-stage7-regression-report.json`保留失败。修正闭包并用可复用`ui-stage7-remainder.cjs`只补验受影响末尾，没有重新生成已验证媒体；`ui-stage7-remainder-report.json`3条通过：取消删除保持、确认仅回收受控归档且源/外部导出哈希不变、关闭重开后两份素材/设置/剩余任务持久化。该脚本错误不列为产品缺陷。

脚本调试时发生的设置按钮文本选择器、未开放的720p选项、异步音乐导入未等待问题均已修正为当前真实UI合同，没有修改产品或降低业务断言；失败证据保留在本轮各自UUID目录。

## 实际打包检查

当前已实际运行通过的包为`C:/Users/陈俊森/AppData/Local/Temp/short-video-stage7-1580887d/package/win-unpacked/短视频工作台.exe`。D盘v2目录作为构建源保留，不再作为本机运行入口。可复用入口`src/app/tests/ui-stage7-packaged.cjs`执行真实exe及冻结后台，也可用`--backend-only`分别定位后台能力。

本轮包级窄项授权：允许既有启动流程的免费只读Edge音色目录请求；不提交口播、不合成语音、不调用付费服务或用户API密钥。在线目录成功或失败兜底按实际记录，不将离线fixture冒充在线验证。

包内冻结font后台、FFmpeg9.0.2、ffprobe、内置字体/字体授权、六首音乐哈希及CC0文件已通过。先前D盘目录出现启动P1障碍：独立profile下在main前以`2147483651`（`0x80000003`）退出、stderr为空，换main Inspector/renderer CDP均复现。两条原始证据为`tests/.cache/stage7/45a58f5a-5dcb-4061-b511-82d6837747e6/ui-stage7-package-report.json`和`530ac54b-b5e4-428e-8544-baccc6106b52/ui-stage7-package-launch-report.json`。主控定位D工作区继承Low完整性标签后，未改ACL、代码或sandbox开关，将同一完整包复制到正常系统临时目录。独立核对C/D两exe SHA-256同为`ad525c32eac2c13e3ba994c564b023633f92f21b0de7e09489f037d3d1440976`，C目录真实包复验成功，原启动障碍按交付目录调整关闭，不声称修改了产品二进制。

最终包UI报告为`tests/.cache/stage7/aab34598-4faa-4685-b99c-f5fc976ec656/ui-stage7-package-report.json`，`passed=true`、退出0无强杀。通过自有spawn返回的loopback Inspector，仅操作本轮进程；实测`app.isPackaged=true`，appPath/resourcesPath均为C实际包；userData/documents/temp/sessionData/home全部在自身stage7 profile，菜单null、窗口隐藏且静音。首页打开真实隔离归档，视频readyState4、1920×1080、currentTime从0到0.170087秒，封面naturalWidth1080，原与副本meta均不变。完整1929×1296截图已实际查看，成片、字幕、阶段标签及封面清晰加载。

为隐藏验证时钟，仅在自有窗口运行时设置`backgroundThrottling=false`，与源码harness一致；没有修改包或正常窗口行为。截图明确`stayHidden/stayAwake`并断言整窗尺寸。过程中的Inspector模块初始化竞态、默认隐窗节流和小块capture已分别完善测试等待/运行参数/截图断言，不放宽实际媒体断言。免费Edge目录请求属于获准启动流程，但未单独验证其在线返回，不列为在线Edge合成能力通过。

冻结后台已单独真实完成：`tests/.cache/stage7/415a4ef0-895d-4233-b76e-177a7e5f3a69/ui-stage7-package-report.json`，`mode=frozen-backend-only`且`passed=true`。四段三转场1080p30/60分别156/312帧，均249600样本、尾差0秒；逐帧PTS、voice完整PCM、mix样本数、全片解码和包内得意黑中文封面通过，独立查看60fps封面无缺字。`backend-fingerprints.json`记录冻结后台及两项媒体工具SHA-256。后续主程序修复若这三个二进制哈希一致，可用`--ui-only --backend-report=<该报告>`链接本次媒体验证，避免重复生成；这不会将backend通过冒充UI通过。

## 首页少数据与渲染缩放补验

主控发现并最小修复首页单行任务撑满网格的问题，测试角色未改产品。新dist独立复验根`tests/.cache/stage7/e689c172-e0eb-4b87-94c4-e42f3ce03f4a/`，`ui-stage7-layout-report.json`通过。初次3项卡片高332px，网格高680px；另在标准1536×900内容视口、100%渲染缩放、三张真实缩略图全部加载后补验：卡高350px、网格716px，仍为正常半格行高，分页底距24px。对应`ui-stage7-home-inspection-report.json`与`screenshots/stage7-three-task-home-loaded.png`通过。

最小840×650及150%渲染缩放各14个字段实际scrollIntoView，通过可视高度断言；真实scrollTop最大134px/182.67px，BGM滑杆可见36px，标签/画幅可达，0新增TTS。显式恢复4个归档源的默认10秒等待不足，改用120秒等待真实后台恢复后通过；首页眼睛快开与显式继续编辑分别记录。

125%/150%均为`webContents.setZoomFactor`渲染缩放；未声称Windows系统DPI或跨显示器缩放已手测。独立查看素材库、成品、最小与150%局部滚动截图，确认局部滚动可达、面板和轨道分层正常。

## 六项自检与限制

- 窗口/菜单/图标：源码隐藏窗口菜单为null且使用ICO；最终实际包app.isPackaged、菜单移除和隐藏静音运行通过，未操纵用户窗口。
- 高度/滚动：标准、最小、125%/150%渲染缩放截图及布局断言；少数据正常行高、局部参数实际可滚动。
- 控件/浮层：实际主题选择器完成规格切换，选中转场可识别；没有把本轮扩大成全组件状态穷举。
- 表单/列表/交互：素材保存、另存、重开及取消/确认删除通过；BGM/标签/画幅实际可达。
- 文案/反馈/主按钮：固定声音入口与真实稿件分离；复制进度、取消和导出真实反馈有记录；维持既有已验收主题，不重设计。
- 离线/运行/隔离：188个Node及81个Python通过；源码桌面/媒体、补验、冻结后台及最终包UI通过。本范围无未关闭P1/P2。未执行扬声器听感、真实TTS/付费厂商、安装器/签名、Windows系统DPI、跨机器验证；不将这些写为通过。WPF/XAML/STA不适用。
