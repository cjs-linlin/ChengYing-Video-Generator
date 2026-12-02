# 阶段5反馈独立运行验证

2026-12-02，`feat/ui-stage5-production`。本角色没有参与产品实现，只新增 `src/app/tests/ui-stage5-feedback.cjs`、本记录和自有 `tests/.cache` 证据。依照软件开发 Skill 的独立操作测试职责，从真实 Electron main/preload/Vue 入口操作，并核验最终文件。未提交、合并或推送。

## 运行与隔离

- 使用 `tests/helpers/electron-ui-harness.cjs` 启动自有隐藏、静音 Electron；没有接管桌面、模拟系统鼠标键盘、读写系统剪贴板或真实素材。`queueClipboardVideo` 只设置测试进程内的 FileNameW。
- 全部 Node→Electron/Python/FFmpeg 测试命令使用经批准的非沙箱子进程运行，避免 Windows owned runner 在默认沙箱挂起；TEMP/TMP、用户数据、素材、任务及输出均在测试专属根。
- 配音明确使用离线 fixture。10项目录覆盖普通话、辽宁话、港台、wuu、yue；验证了现有目录经生产过滤及界面完整显示，**没有实际联网验收 Edge 的全部在线目录**。
- SiliconFlow 只使用临时假 Key。连接、模型选择、预设保存及卡片试听经过真实 IPC；试听音频由离线 fixture 提供，没有商业 API 请求，不能据此声称云端音质或计费接口已线上验收。
- 最终成功各运行 `audit.errors=[]`、窗口均隐藏/静音、无越界写入、无 renderer 网络请求；所有自有 Electron 均正常以 code 0 退出，没有强杀。

## 构建及证据根

以下路径均相对 `src/app/tests/.cache/stage2/ui/`，原始报告保留。

| 标识 | 证据根 | 实际构建与范围 |
| --- | --- | --- |
| A | `38c0a836-5e2e-4bf6-8bd6-fb1215421bbc` | `index-DETbBSZW.js` / `index-0LIueyjw.css`；focus/复制粘贴/预设及三、六段双尺寸矩阵。后续空白素材库没有模板，测试未先建模板而停止；该报告不是全流程通过报告，其前四个独立检查和四组截图有效。 |
| B | `13a2eb2d-560a-4f68-a575-7e9bc2b8fc9e` | P3前冻结版 `index-DlEiFLpa.js` / `index-CLlKAwJ1.css`；库编辑、蒙版、音乐、配音连接、五字体真实封面、完整媒体闭环，`ui-stage5-feedback-report.json` 六组通过。另有 `ui-stage5-feedback-sf-smoke.json`、`ui-stage5-feedback-connection-smoke.json` 成功补充。 |
| C | `723c0ffb-3398-4692-b151-935eb40053bd` | 同B构建；六段840×650、横向IP导入→实际Pillow圆形白边，`ui-stage5-feedback-final-smoke.json` 两组通过。 |
| D | `f9feb891-e083-43d0-ab34-5d2fa3aaefd3` | 最终 `index-Bl0vQUSq.js` / `index-CLlKAwJ1.css`；仅回归P3涉及的六段840×650空配音，`ui-stage5-feedback-empty-narration-smoke.json` 两组通过，未重新生成媒体。 |

A与B/C两次构建的JS实际SHA-256均为 `e166816e47d734ae1aa7ea69da03ed2ec697e7c17c29f9b7e22b9f495bd3645d`；P3后D的JS为 `77fe057b01fea8633a752d26276056a0b12683e62a59a02dfd653d9a00cbee79`。CSS前版为 `11d4884ecf7b531bd3cba7adff14b38ed769aa1906928258b9e105367dc305f0`，最终为 `c9836a6e6828552f12fd113cec92ae2fc10f3b3ffaf0274c5fe965fd5b31699d`。没有把A/B/C的旧截图标为D新构建。

准备期间保留了测试自身失败报告：设备像素量化使3px计算为2.666px；蒙版柔边使用maskImage而非backgroundImage；空库须先建模板；音乐筛选后须切回对应分类；Element Plus的id落在input而非外层选择器；动画展开完成前高度为0。均修正测试操作或等待，不通过放宽坏布局断言掩盖产品缺陷。失败截图中的旧音色浮层没有被当作连接弹窗通过证据；B中 `feedback-connection-clean-minimum.png` 是重新关闭浮层后的实际截图。

## 8+4项实测

| 用户反馈 | 实测结果 |
| --- | --- |
| 1. 暖黄focus | 实际聚焦原生input、textarea、Element Plus select；焦点边框为 `rgb(255,220,112)`，非仅检查CSS声明。最小连接表单的选择器也显示暖黄环。通过。 |
| 2. 三字幕预设强选中 | 依次选极简白字、醒目黄字、底部蒙版；唯一active、aria-pressed、粗黄边框、右上角勾均出现。通过。 |
| 3. 紧凑顶栏 | 模板、库、音乐和下一步同排；三/六段与标准/最小尺寸均无顶栏换行和全局溢出。通过。 |
| 4. 两类视频粘贴 | fake FileNameW本地视频空槽点击与Ctrl+V成功；工程内复制视频后点击新增空槽成功；不弹文件选择器；新建任务后内存复制状态重置，仍可粘贴本地视频。通过。 |
| 5. 双行与标题选择 | 三/六段×1300×900/840×650四组截图及几何检查；点阶段标题选中，再复制、删除、撤销命中该阶段。通过。 |
| 6. 模板卡片进入编辑 | 空库先创建自有模板，点卡片预览进入模板编辑，未跳制作页。通过。 |
| 7. 贴底柔蒙版 | 制作页和库预览蒙版bottom=0、实际底边齐平，maskImage柔渐变；真实成片抽帧已实际查看，无悬空硬条。通过。 |
| 8. 五内置字体 | 生产IPC返回五项置顶；逐个从UI选中，生成五份不同SHA-256的实际Pillow封面；实际查看五份字形，均可辨且未截边；本次成片三平台封面使用得意黑。通过。 |
| 追加1. 箭头和配音浮层 | 二级页返回按钮只有箭头，辅助名称保留。最终版展开10项目录，浮层z=5000，覆盖slider位置的elementsFromPoint首项是el-select-dropdown__item；干净的840×650连接弹窗位于x=102.33–722.33、y=97.5–624.83，无遮挡。通过。 |
| 追加2. 三封面和圆形IP | 三套高反差预设的bold/outline、无白蒙版参数核验；横向160×100测试IP经真实上传和Pillow生成圆形白边，已实际查看原JPG及UI截图。通过。 |
| 追加3. 三类音乐 | 科技感、口播讲解、动感节奏各2首，分类筛选各显示2张，文件可用；配置和表单为15%与1.5秒淡出；真实成片report短片限制为1.3秒。通过。响度及频率衰减专项沿用媒体专责的真实媒体证据，本角色没有进行人耳听感评价。 |
| 追加4. Edge/SiliconFlow | 10项受控中文目录完整展示及音调控件；SF连接/模型/可用预设/离线卡片试听；假Key保存后不回填，public IPC、素材库、归档meta均不含Key。通过；真实商业线上合成未执行。 |

双行最小值：A三段标准34.82px/行高16.8px，三段最小33.59px/16.8px；六段标准36.67px/15.4px，六段最小33.90px/14px；C最终版六段最小同为33.90px/14px。各组均无口播单元格自身纵向溢出、唯一选中且全部六格在视口内。

## 实际媒体核验

B的实际任务：`documents/短视频工作台/任务/2026-12-02T09-05-40-253Z-51ca52b5/`。`independent-media-verification.json`由独立FFprobe/FFmpeg读取产物取得，并非引用界面成功提示。

- 归档口播62400个48kHz样本，实际视频39帧，1.3秒；FFmpeg再次解码AAC仍为62400样本，视频相对PCM尾差0秒。
- 对正式字段直接断言 `meta.settings.volume===0.15`、`musicFadeOut===1.5`、`music===true`，没有缺字段默认兜底。实际 `成片/report.json.bgm_fade_out_seconds===1.3`，符合 `min(1.5,口播时长)`。
- `subtitleMaskStyle`为黑色、50%贴底柔边；抽帧 `independent-rendered-frame.png` 已实际打开检查。
- 小红书、抖音、视频号三份实际封面JPEG均存在且字节非空；扫描归档JSON/文本无假Key前缀。五字体原始Pillow图另存B的 `font-previews/`。

## 复跑入口

工程目录 `src/app` 中运行 `node tests/ui-stage5-feedback.cjs` 可覆盖整套用例。实际最终分段运行用了 `FEEDBACK_LIBRARY_ONLY=1`，另通过 `FEEDBACK_SMOKE_ONLY=1` 生成C；SF和干净连接补充用 `FEEDBACK_SF_SMOKE=1` / `FEEDBACK_CONNECTION_SMOKE=1`，同时将 `FEEDBACK_REUSE_ROOT` 指向B这一自有根。所有模式共用生产入口和隔离测试壳。原产物补强命令为 `node tests/.cache/stage5-feedback-media-verify.cjs <B绝对路径>`。

## 六项桌面自检

1. 窗口按钮：未修改原生窗口；自有窗口隐藏静音，未操作人工验收窗口。
2. 底部空白：顶栏紧凑、时间轴贴近底部；蒙版与画面底边齐平，无额外悬空带。
3. 等高对齐：配音/字幕栏上下边一致；预览画面与控制区无交叠；三/六格高度一致。
4. 表单对齐：配音和封面沿用ConfigRow；最小连接弹窗所有按钮在窗口内且无遮挡。
5. 文案降噪：库编辑返回无“返回”文字；音色和服务状态可辨。
6. 组件统一：三预设同结构角勾，字体/音乐复用既有库控件，最小六段选中明显。

主控追加观察（P3）：C的六段最小窗口中，未准备口播仍显示被面板底部裁切的禁用scrub拇指。该控件当前无可播放音频，属于低优先级显示问题。主控将其与clock限定为ready状态显示。本角色在D新构建对相同六段空配音窄窗追加独立回归：断言 `.stage5-audio-scrub,.stage5-audio-clock` 数量为0，布局断言仍全部通过；实际打开 `screenshots/feedback-final-six-minimum.png` 检查，半截灰色控件已消失。D窗口隐藏/静音、audit.errors为空、code 0正常退出。C原图与报告保留。

结论：本轮8+4项的授权离线/UI/本地媒体范围通过，主控观察的P3已修补并通过最后窄窗回归，无遗留产品阻断。真实Edge线上目录及SiliconFlow线上合成、音质和账户模型可用性仍需相应网络/真实Key条件，未伪称完成。人工验收与正式发布不由本记录代替。
