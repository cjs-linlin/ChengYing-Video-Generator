# 阶段4旧回归契约适配

日期：2026-12-02。执行角色：stage4_analysis_a 后续测试适配任务；本阶段没有修改生产代码或测试 harness，没有提交 Git。

## 范围与契约

仅修改授权的八个测试/脚本：ipc-stage3、job-integration、template-integration、tts-integration、ui-cover-export、ui-home、ui-smoke、ui-stage3-independent。

- 新任务读取 meta.json，归档原片通过 source.relative，音乐通过 assets.music 解析，并验证副本字节。
- listTasks 使用 `{items,warnings}`，旧task.json夹具继续保留以验证兼容。
- start-job 完成后不隐式激活草稿；需要编辑/保存平台的测试显式 load-task。IPC图片授权测试保留旧token失效、跨窗口授权、失败打开不改变现有草稿等断言。
- cancel-job断言 `{accepted,jobId}`，用当前活动jobId发起取消；归档后媒体取消仍保留cancelled任务。
- 图片归档复制失败注入改为当前真实使用的fs.open目标独占创建点，断言未提交、任务列表为空、任务根没有临时残留。没有把新的生产失败改成假成功断言。
- 模拟Electron sender补充id/isDestroyed，字符串后台进度与结构化归档进度分开，避免旧mock错误。
- UI脚本使用完整StorageSettings和可访问目录按钮；取消复位草稿、保存留页、返回首页后重开成品。配置哈希检查改studio-settings.json。缺原片用例删除测试归档原片和外部fixture，继续验证成片选帧能力。

## 已执行

1. 八个文件 `node --check`：8/8通过。
2. 四个Node文件串行运行，合计5/5测试通过（tts文件含两项测试），总耗时59.4秒：

```text
node --test --test-concurrency=1 tests/ipc-stage3.test.cjs tests/job-integration.test.cjs tests/template-integration.test.cjs tests/tts-integration.test.cjs
```

实际使用当前用户权限的CLI执行，TEMP/TMP/TMPDIR均为项目 `src/app/tests/.cache/stage4-regression/temp`，PYTHONDONTWRITEBYTECODE=1，离线配音夹具、真实Python/FFmpeg媒体输出，不操作桌面/真实用户任务，不调用网络或付费服务。

日志：`src/app/tests/.cache/stage4-regression/node-regression-elevated.txt`。各项约20.5/21.5/8.9/0.003/8.0秒，退出码0。

首轮默认沙箱中，首项媒体子进程挂起并于120秒测试超时；以Ctrl-C结束该轮，退出码1。随后按主控确认的本机已知沙箱条件，用require_escalated保持同一隔离TEMP/TMP重跑，获得上述完整通过结果。沙箱超时记录为环境执行限制，不算阶段4生产回归失败，也没有删除/篡改其记录。

## UI执行

UI实施角色通知当前Vite生产构建完成后，四个脚本全部在自身隐藏、静音、独立数据的Electron实际运行，最终均通过。没有调用Computer Use、系统鼠标键盘、用户现有桌面窗口或浏览器。

| 脚本 | 最终结果 | 证据根（相对src/app） |
| --- | --- | --- |
| ui-smoke | 4组通过，退出0 | `tests/.cache/stage2/ui/7aef3d3c-ae11-4a2d-959a-6655e27a58dd/smoke-report.json` |
| ui-home | 5组通过，退出0；17项、分页/删除回退/旧任务/原片保全 | `tests/.cache/stage2/ui/fa48cb4e-ee85-419d-b06e-a6ee4a5f2817/home-report.json` |
| ui-cover-export | 重跑6组通过，退出0；真实MP4/三平台/稿件字节、设置/目录失效、源缺失及封面副本 | `tests/.cache/stage2/ui/cd1ea4b5-7339-4b94-b1ee-29e2d8255c9f/cover-export-report.json` |
| ui-stage3-independent | 4组通过，退出0；9组布局/12截图/9份产物hash记录 | `tests/.cache/stage2/ui/22067443-34b9-4721-a7a7-d23083a568e3/stage3-independent-report.json` |

四次最终运行的renderer错误、越界写入、外部网络请求均为0，均正常退出、没有强制终止。窗口音频静音，因此只证明真实媒体加载/播放状态与输出，不声称系统扬声器听感验收。UI-home回收采用隔离根内真实rename的回收站替身，不将它冒充系统回收站API专测。

日志分别为 `tests/.cache/stage4-regression/ui-smoke.txt`、`ui-home.txt`、`ui-stage3-independent.txt`、`ui-cover-export-retry.txt`。

### 如实保留的首轮问题

ui-cover-export首轮根为 `tests/.cache/stage2/ui/f29995a1-3276-4f8f-9437-a03fa3f0e1ee`，前三组（真实生成、导出、设置及目录失效）已通过，但点击抖音Tab后立即读取来源失败。failureDom显示仍处于“正在处理…”且小红书仍被选中，是旧脚本没有等待异步平台切换就绪的同步问题。

修正仅增加“目标Tab选中且按钮解锁”的可观察等待，**保留原片来源及其他平台字节不变断言**；没有修改生产代码或用放宽断言掩盖失败。原日志 `ui-cover-export.txt` 和失败截图/报告保留，最终重跑通过完整六组。

### 截图与自检

实际查看了素材库标准截图、完整设置页截图、独立编辑页150%截图；对应脚本还实际核对首页、成品与编辑页标准/最小/125%/150%布局。此次仅适配测试，没有重做设计。

- 窗口控制：测试自身隐藏窗口，未增加页面重复系统按钮；原生系统标题栏不在capturePage内容中，不把内容截图当整窗DPI证据。
- 底部：工作区满高，设置内容在面板内滚动；首页分页位置断言通过。
- 卡片/分栏：四列分页卡片等高，成品/编辑左右面板顶底对齐断言通过。
- 表单：设置两目录单列、控件对齐；缩放后的编辑动作可达。
- 文案：目录解释收在问号，保存/错误/归档反馈保留；新归档规则展示正确。
- 列表/图标/分页：17项、末页删除、9→8回退、空态和图标动作均实测；没有将模板数据当真实业务成功。

最终八文件语法检查8/8通过，授权文件范围的git diff --check通过。本轮没有发现需修改生产代码的缺陷；大文件字节进度、跨根定位、删除安全和取消清理的阶段4专项由主控/独立测试另行记录，本报告不代替该验收。
