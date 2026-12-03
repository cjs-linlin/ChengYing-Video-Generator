# 阶段6独立实际运行测试

- 日期：2026-12-02；角色：`stage6_test`，未参与产品实现或代码审查。仅新增独立测试脚本、本报告及自有测试缓存；未改正式业务源码、未提交/合并/push、未接管桌面或人工验收窗口。
- 基线：`3cf1e2a`，分支 `feat/ui-stage6-audio-transitions`。实际运行生产dist、真实Electron/IPC、Python/FFmpeg，语音使用明确的离线fixture，不发Edge或付费厂商请求。播放器隐藏且静音，不声称人工扬声器听感通过。
- **结论：独立运行通过。** 主链9组、兼容/恢复/真实播放4组、30组开放输出复解码、5多段抽检及最终4尺寸布局定向均满足。实际发现的IPC、音量与150%字幕可用性问题均已由作者修复并复测；当前无未解决P1/P2。本报告不替代用户听感与人工验收，不授权合并阶段6。

## 真实交互与结果

主链脚本 `src/app/tests/ui-stage6-independent.cjs`。最终业务及四种布局运行于 `index-CotfkDht.js` / `index-ByoiDS_2.css`。

| 检查 | 实际结果 |
| --- | --- |
| 未准备口播时独听音乐 | 音乐真实track-preview，28800样本；受控Provider调用0。 |
| 4段行内输入与准备 | 标签、口播、视频通过真实界面输入，4份音频实际完成，受控Provider调用4次。 |
| 两路音量、三种试听 | 实际键盘调整配音50%/音乐25%；voice报告voice=.5/bgm=0，music/mix报告bgm=.25。WAV可解析、播放器readyState>=2；没有额外TTS。 |
| 播放器互斥 | 混音播放时点击原片，原混音播放器立即关闭；当前草稿仅一个有效声音/边界播放入口。 |
| 六动效与全部应用 | 六种模式均真实选中；应用全部使3条边界生效，一次撤销恢复原边界、一次重做恢复全部。 |
| 真实第二边界预览 | 实际360×640局部MP4、报告含全局/局部边界帧，readyState>=2可播放。 |
| 取消、迟到 | 在途边界取消后不自动重播、`.prepare-*`半缓存清理；同稿改选阶段后旧边界不回流。 |
| 4段3连续转场成片 | fade→slideleft→zoomin，1080×1080 / 60fps；312帧、249600样本、尾差0。全稿试听mix PCM与归档mix.wav逐字节相等；Provider仍4次，源文件SHA不变。 |

最终主链证据：`src/app/tests/.cache/stage2/ui/56b6838d-8b62-411d-a261-44581e339119/stage6-independent-report.json`；9组实际业务均通过。脚本末尾重开步骤因测试在只读壳出现后过早查找尚未加载的按钮而中止，保留原失败日志，未把它描述为产品错误或整份脚本全通过。后续独立定向脚本明确等待按钮可用后完成以下恢复验证。

生成任务可供另名复制为人工验收样例：

`src/app/tests/.cache/stage2/ui/56b6838d-8b62-411d-a261-44581e339119/documents/短视频工作台/任务/2026-12-02T14-05-31-767Z-7541f141`

该任务为schema3/project2/timeline2。未恢复用户主动删除的两条样例，也没有向人工profile写测试结果。

## 重开、旧版本与真实播放时钟

独立定向脚本 `src/app/tests/ui-stage6-compatibility.cjs` 复制既有私有测试legacy/schema2及本次schema3任务到新的隔离归档，并另建schema999副本。未修改被复制来源。

证据：`src/app/tests/.cache/stage2/ui/e34d0f06-2146-4612-90b4-7fcc56d6f44d/stage6-compatibility-report.json`，4组通过，PID32680正常exit0。

- legacy/schema2/schema3/future均从首页眼睛直接查看已有视频与封面；打开期间无新增后台调用，meta/task.json字节SHA不变。
- future无编辑入口；schema2显式恢复3段，归档音频直接采用、0TTS，缺省配音增益100%/输出30fps；schema3显式恢复4段，保留配音50%/60fps及第二边界slideleft，0TTS。
- 归档重开后三种声音和边界视频实际时钟前进：配音0.051→0.465秒、音乐0.016→0.428秒、混音0→0.353秒、边界视频0.014→0.350秒。不是只判断存在src或成功Toast。
- `audit.errors`、`outsideWrites`、`blockedNetwork`均空；原生菜单移除、窗口icon指向太阳ico。未操作既有可见桌面。

## 媒体与全表输出的独立复解码

自建脚本 `src/app/tests/stage6_independent_media_audit.py` 不导入产品实现，直接以FFprobe/FFmpeg重解码已留存最终产物。

命令（使用既有私有FFmpeg9.0.2路径）：`python tests/stage6_independent_media_audit.py --ffmpeg <ffmpeg.exe> --ffprobe <ffprobe.exe>`；整个执行命令使用后台执行权限，无依赖安装/联网。

证据：`src/app/tests/.cache/stage6-independent-media-6dc2b679-09a5-4b30-a959-de4a46bae37a/independent-media-audit.json`，通过。

- 独立复解码全部30组开放组合：五画幅×1080p/1440p/2160p×30/60fps。逐项核对实际W/H、avg/r_frame_rate、全部视频帧PTS、真实帧数、尾差；每份原始voice.wav与逐段PCM拼接逐字节相同，mix.wav样本数及实际SHA吻合。
- 最终多段证据取 `tests/.cache/stage6/59d40d47-0a6b-4c04-8393-de2546f3fad6`，没有用早期标签修复前的多段结果冒充最终版。独立重解码4段三fade/30、三wipeleft/60，及6段五动效长30/60、短60；全局PTS、首/每段中点/尾部AAC脉冲、普通区间阶段颜色均通过。
- 抽检AAC脉冲定位最大误差6样本，小于一输出帧；抽检视频−PCM尾差最大0.032秒（30fps，≤1/30秒）。原PCM未被截短、重叠或变速。
- 独立比较长30/60、短60三条边界预览：完整mix PCM与正式mix相同；局部audio.wav恰等于全稿mix的对应采样窗口，音乐未从曲首重启。
- 已实际查看六段60fps的首帧、各B−1/B/B+1与末帧filmstrip：`.../six-five-long-60-boundaries.jpg`，阶段标签、字幕保留在绝对阶段时钟上。
- 同时核对开发者最终18案例 `evidence.json` / `inspection-final.json`，覆盖全部五动效各三连续边界、30/60、长短段、真VFR源、每B−1/B标签及末字幕白字像素。该全18组为开发者执行的完整矩阵，独立角色实际重解码的五多段例另列如上，不混称全部18由测试者重新生成。

全部30输出单段矩阵原产物位于 `tests/.cache/stage6/5155625d-37cf-4136-a422-0753340a8904`。多段最终标签必须使用上述59d目录。最大4K60四段压力与整树取消证据另见 `ui-stage6-python-selftest.md`；独立角色查阅，不声称自己重新运行该压力生成。

## Node全量与失败处置

独立运行：

```powershell
$env:STUDIO_STAGE3_GOLDEN = '<app>/tests/.cache/stage2/ui/99e11935-6016-4501-bb40-63a7c19b25a5/stage3-legacy-golden.json'
node --test --test-concurrency=2 --test-timeout=60000 --test-reporter=tap <all .test.cjs/.test.mjs>
```

全量日志：`src/app/tests/.cache/stage6-independent-node-4e075160-b8c0-477c-9ea7-a189aa2489c5/node-test.log`。181项中180通过、1失败；失败为旧`task-inspect-fast`将schema3当未来版夹具，而schema3现为已实现版本。作者将夹具改为999后，本角色独立重跑该文件4/4通过。最终没有未解决失败；没有声称修复后从头重跑181项。

第一轮全量卡在旧`stage5-start-gate`的VM测试上下文未注入新previewService，`started.promise`永不resolve。本角色通过CIM核实根PID8612和确切测试命令后仅终止该自有测试树，交作者补stub、retire调用断言和防挂超时；随后上述全量正常结算。未关闭人工窗口或其他进程。

独立UI中实际发现的产品问题：首版IPC传Vue Proxy不能clone，已由root修为plain TTS并复测；两路受控Slider只监听change导致音量不变，已交root补update:modelValue并实测50%/25%及真实后端报告通过；150%字幕滚动区P2按下节最终定向关闭。

## 最终布局及六项自检

标准1536×900、840×650、125%（CSS1229×720）、150%（CSS1024×600）均已实际运行并截图，外框顶底齐、时间轴不重叠、无全局溢出/原生灰条。实际看图发现150%字幕滚动区近0，作者隐藏小高度冗余footer并留出参数滚动入口后，独立定向 `ui-stage6-layout-targeted.cjs` 已在最终 `index-DHjlnLhR.js` / `index-CK7rUpPy.css` 四尺寸复测通过。每个参数滚动视口至少32px，14项参数均能滚入至少30px可见范围；150%字幕实际最小视口48px。小高度采用内部滚动，不声称所有字段同时展示。

最终布局证据：`src/app/tests/.cache/stage2/ui/afee69c1-14e3-4dc9-824a-3063b73205aa/stage6-final-layout-report.json`；8张滚动前后截图，已实际查看150% top/scrolled及此前正常/最小截图。`audit.errors/outsideWrites`为空，PID1076正常exit0、0新增TTS。

组合结算和最终源码/dist SHA：`src/app/tests/.cache/stage6-independent-combined/verification.json`。没有把早期测试驱动的失败日志删除或改成通过。

1. [x] 窗口按钮：原生Electron窗口壳保留，菜单已移除、太阳ico存在；capturePage只含网页内容，未用截图冒充系统按钮像素验证。
2. [x] 底部无死白：时间轴贴底、同步试听与转场操作固定在面板内，无全局底部大空隙；小窗允许隐藏原生条的内部滚动。
3. [x] 分栏等高：标准/最小/125%/150%外框顶底差小于2px，最终字幕/声音内容均能滚入可见区域。
4. [x] 表单单列：配音参数标签/控件、两路音量和主题下拉规整排列，增益键盘调整真实生效。
5. [x] 文案：进度/取消用紧凑播放器状态，错误走顶部Toast；未恢复占高度的长提示条。
6. [x] 列表组件：首页眼睛/图标与旧任务快开作回归；未改素材库/分页组件，列表全面重设计不在本阶段。
