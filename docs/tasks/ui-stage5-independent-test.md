# 阶段5独立实际运行测试

- 日期：2026-12-02；角色：`stage5_independent_test`，未参与正式实现或代码审查。只新增独立测试脚本、本报告及自有测试缓存；未改正式源码、既有测试、共享资产，未提交、合并或推送。
- 项目：`D:/AI-Workspace/Projects/短视频工具`；应用根：`src/app`；分支：`feat/ui-stage5-production`，HEAD 基准 `6314424`。保留既有已验收未提交 UI。
- 环境：Windows、Node 24.19.0、现有 Electron/Vue、Python/FFmpeg；通过 `tests/helpers/electron-ui-harness.cjs` 实际启动独立隐藏、静音 Electron。未使用 CUA、系统键鼠、系统剪贴板，未操作人工验收窗口或其数据。

**结论：独立运行通过。主链11组、最终差分3组通过，完成15组布局测量及实际截图检查；另补复制中退出1组通过。当前无未解决 P1/P2/P3。** 本结论不替代用户听感评审、人工验收或阶段6授权。

## 受测版本

完整业务及布局矩阵运行于 `index-BvSMDcqM.js` / `index-BJYjcKVR.css`；最后两处修补仅涉及进度状态防倒退及六段窄窗倍率行，已在最新构建独立定向复测。只读导出、复制取消/退出也在最终阶段实际运行。

| 最终文件（相对 `src/app`） | SHA-256 |
| --- | --- |
| `src/App.vue` | `194be4777ba870f49ce5738cc0404f47f42c334594424c2f223041b6f97635a7` |
| `src/stages/stage-editor.css` | `f0fd54ecc55d8df9d7d2d39e740a59f17d0bbaef49665ec48917c0ff9a5afadb` |
| `dist/assets/index-D2HlVMfw.js` | `2d307d7583ce565c9386802c899a4ce6446e290412a61e350581d3ccb2629b34` |
| `dist/assets/index-BfgKpzlD.css` | `7de2814d306f5ed163ea6c7ccfd0911efaedb91f39a34bc1c464ccb3abf126d6` |

原矩阵 JS SHA 为 `63e7989aedbdb8228f555dca362179fe2cf309606e33f2fa6832a92c78550f1a`，CSS SHA 为 `1963550115975e4685bc62bb87a65aa30b9b91459a04aaad23e3fb44ac22fc82`。最终差分证据没有冒称完整矩阵重跑。

## 实际执行与结果

| 组 | 实际操作与核验 | 结果 |
| --- | --- | --- |
| 1 | 标签 Enter 提交后单次撤销/重做；Esc 恢复；口播失焦；compositionstart/Enter/compositionend；失焦后同轮点击视频，实际 `paused=false/currentTime>0` | 通过 |
| 2 | A/B/C 排队准备，C 受控失败后仅重试 C；仅改 B 后 Provider 总调用由4变5；A/C维持原就绪音频 | 通过 |
| 3 | 时间轴 Ctrl+C/V 键事件及 ClipboardEvent/DataTransfer 流；复制视频到空槽和已有槽，ID/标签/口播/已就绪配音保留；文字输入 copy/paste 的 defaultPrevented 均 false | 通过；未使用系统剪贴板 |
| 4 | 配音后台实际启动后改稿；另一次后台启动后删除阶段，等待旧请求结束再撤销 | 新稿不关联旧音频；已删阶段不复活；撤销后未伪装已就绪 |
| 5 | 当前产物句界拆分、撤销、重做及再撤销 | 文本严格按句末边界分开，左阶段ID保持，恢复稿件复用缓存 |
| 6 | 9:16 / 16:9 / 1:1 真实 canvas 宽高比；3/6/7段 × 标准/最小/125%/150% | 15组测量通过；上半预览与双面板顶底齐平、无页面溢出及原生编辑滚动条；6段内适配，7段横滑；canvas与控件分离；字幕bottom未私调 |
| 7 | 发布页明确选择阶段 B、0.40秒；删除已选封面阶段再进入发布；撤销后重新选 B 并生成 | 缺阶段明确提示重选，未静默换源；实际schema2三段/逐段四音频文件、117帧MP4、187200样本及三封面完整，视频-PCM尾差0 |
| 8 | 成品继续编辑 B 并再次制作 | 新建第二任务；原任务meta及final.mp4 SHA不变 |
| 9 | 将已有真实Edge三段任务复制到自有归档，删除自有全局narration-cache，重开并实际试听/句界拆分 | 三段归档音频已就绪，音频播放时钟前进，拆分成功，Provider新增0次 |
| 10 | 未知meta schema999、旧task.json version2，实际打开只读页面、点击导出按钮 | 无继续编辑/制作入口；实际导出MP4与原文件SHA一致；两份原主记录SHA不变 |
| 11 | 32MiB自有原片、受控慢复制，观察真实字节进度并点击取消归档 | 取消结束，外部源SHA不变，既有5个任务目录保留，无 `.studio-stage-*` 残留 |
| 最终1 | 最新构建实际 queued/preparing/ready；向自有webContents重放同请求旧进度IPC | preparing不退回queued，ready不退回queued/preparing |
| 最终2 | 最新构建六段全部实际准备，840×650截图和每格元素rect | 六段倍率行均在视频格内，lineHeight=11px；倍率bottom约564.27，格bottom约569.94；菜单/名称不重叠，三轨名nowrap，canvas不遮footer |
| 最终3 | 最新构建在实际所属Python配音准备中请求退出 | Electron PID35700正常exit0，无forced |
| 退出补核 | 最新构建32MiB复制期间正常退出 | PID26956正常exit0，无forced；退出前后归档根目录名集合一致，外部源SHA不变 |

标准布局实测CSS视口1536×900；最小检查采用content size 840×650；125%/150%对应CSS视口约1229×720 / 1024×600。三画幅单项在初始外窗1536×900下实际内容1522×864完成，原始rect均保留。截图包含系统像素缩放，不把PNG像素尺寸当CSS视口。

## 真实 Edge 成片的独立核对

UI主链的 `stage_narration_backend.py` 是**明确离线Provider夹具**；PCM解码、缓存、媒体拼接和封面渲染仍走正式服务及真实FFmpeg。主链没有调用真实Edge，也没有声称听过扬声器。

另独立读取并核对已有真实Edge证据，未重新合成所有段：

| 真实任务 | PCM样本总数 | 实际视频帧数 | 实测视频−PCM尾差 | 封面 |
| --- | ---: | ---: | ---: | --- |
| `2026-12-02T07-11-35-061Z-ed95aee8` | 1037952 | 649 | 0.009333秒 | 3份有效JPEG |
| `2026-12-02T07-12-16-766Z-dd5f6c29` | 1140480 | 713 | 0.006667秒 | 3份有效JPEG |

逐段原片、raw/PCM/events/manifest SHA与归档记录一致；WAV数据样本数与meta一致；FFprobe计数实际帧，FFmpeg实际解码AAC核对样本。两轮A/C的音频键及SHA不变，B发生变化；生产者日志只有一次新增真实TTS。独立测试不重复请求网络。还核对 `stage5-real-media/ddd38155-f0b8-42e7-8d30-fbf874ab3aff/result-final/final.mp4`，最终实现实测649帧，与报告一致。

实际查看两轮起点、每处阶段边界前后及末帧拼图，红/绿/蓝原片与阶段标签对应；另查看各段字幕中点，字幕与当前阶段对应，末词/字幕事件在归档中保留。三平台封面也已实际看图。

## 证据及正常退出

- 主链根：`D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/8b485b32-d6f5-41a4-bbf7-2118aaca9802`；`ui-stage5-independent-report.json`：11组、15布局、29条截图记录，最终PID43084正常exit0。
- 最终定向根：`D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/281a9d3f-b761-45bf-af2c-b79c05a62c1a`；报告：`src/app/tests/.cache/stage5-independent-probe/final-targeted/targeted-verification.json`，PID35700正常exit0。
- 复制中退出：主链根内 `independent-quit-copy-report.json`，PID26956正常exit0。
- 真实产物核验：`src/app/tests/.cache/stage5-independent-probe/real-evidence/independent-real-verification.json`。
- 两个最终运行的 `audit.errors`、`outsideWrites` 为空，测试窗口隐藏且静音。未安装依赖、未接管或关闭人工窗口。

主要已实际查看截图（绝对路径）：

- `D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/281a9d3f-b761-45bf-af2c-b79c05a62c1a/screenshots/independent-final-six-minimum.png`
- `D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/281a9d3f-b761-45bf-af2c-b79c05a62c1a/screenshots/independent-final-progress.png`
- `D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/8b485b32-d6f5-41a4-bbf7-2118aaca9802/screenshots/independent-3-zoom150.png`
- `D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/8b485b32-d6f5-41a4-bbf7-2118aaca9802/screenshots/independent-aspect-16-9.png`
- `D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/8b485b32-d6f5-41a4-bbf7-2118aaca9802/screenshots/independent-result.png`
- `D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/8b485b32-d6f5-41a4-bbf7-2118aaca9802/screenshots/independent-reopen-real-split.png`
- `D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/8b485b32-d6f5-41a4-bbf7-2118aaca9802/screenshots/independent-copy-cancel.png`
- `D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/8b485b32-d6f5-41a4-bbf7-2118aaca9802/screenshots/independent-future-2.png`
- `D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage5-independent-probe/real-evidence/real-round-1-samples.jpg`、`real-round-2-samples.jpg`、`real-subtitle-midpoints.jpg`。

## 发现与复测、六项UI日志

发现六段840×650倍率行轻微裁切，已通知主控；作者改为两行Grid后，最终截图及六格rect均证实修复。早期隐藏Harness的BrowserWindow子类未出现在native getAllWindows，导致配音进度事件缺失；私有只读探针证实native/subclass列表均空但自有窗口存在，主控仅补共享Harness静态契约后，真实queued/preparing事件已收到。测试脚本对程序失焦、新增插入位置、异步切页及旧Toast的等待假设也已修正；这些早期失败未记为生产缺陷，原日志保留。

六项自检：

1. 窗口控制分层：实际隔离窗口由Electron管理；内容工具栏及下一步可用，不接管系统窗口按钮；系统标题栏像素不在capturePage范围。
2. 底部无死白：标准、最小及缩放截图中时间轴贴合内容底部，主要操作未被裁掉。
3. 同排等高：预览/配音/字幕区域顶底及双面板一致，测量差小于2px。
4. 表单单列对齐：音色/语速、字体/字号/位置使用统一单列；窄窗内部可滚动，编辑区原生滚动条隐藏。
5. 冗余说明：未恢复独立长口播框或成品顶部目录条；失败/缺封面阶段/只读反馈可定位，顶部Toast不占布局。
6. 列表/图标/分页统一：三轨对齐、阶段菜单和新增控件一致；6段轨名不换行，7段横滑按钮可用。已有首页分页只作本轮访问回归，未扩成阶段7全面审查。

未执行：扬声器实际听感评审、安装包制作/安装、生产部署、阶段6转场及BGM同步试听。全Node130用例由主控运行，本报告没有把其结果记成独立测试者执行。人工验收数据及最终可见窗口由主控维护，本测试者未操作。

## 最后补充：AVI兼容预览回归（最终新构建）

主控补回阶段5的原片兼容预览，并以draftEpoch、仍登记的源对象及原URL保护阶段转换关联。新增独立脚本 `src/app/tests/ui-stage5-compat-preview.cjs`，使用**全新**隐藏静音Electron根实际完成2组定向测试，未重跑无关全套。

本次最终版本（覆盖上文较早版本的兼容预览实现）：

| 文件 | SHA-256 |
| --- | --- |
| `src/App.vue` | `74841f4749f343f5388b204c424eeacb4c313e38daf03727ce00e2b1bb486db2` |
| `src/stages/StageEditor.vue` | `e77aa9e82945dcc532628c7767627aa29f8ea138eb999a4378d59d0f00eaf2b4` |
| `dist/assets/index-e1bOBqOS.js` | `1d328d803ca80524f24a79aedf94d6cb39ea24b577813b70688e8f5eb1b8cd40` |
| `dist/assets/index-DI0xzdsC.css` | `50e05073648a5771d307fcd32a97fe36b7ba888e8fad74f5359b91c1661f16e2` |

1. 从自有fixture用真实FFmpeg生成MPEG4 AVI，经正常UI选择导入；document实际捕获原生 `MediaError.code=4`，随后应用自动生成 `video-previews/90173cb4dded3dfa6c3942637e3e9a425bd755b4756c25cd49d7c5d97e344e74.mp4`，视频 `readyState=4/error=null`，点击后实际播放。格内仍显示“独立MPEG4原片.avi”，原片区间仍为0–1.50秒。原AVI SHA始终为 `359e2bc67731e9bca156be08d6ec672517989256a56a8cfdc05dc848ed0319ee`。
2. 从该编辑态实际准备口播并生成单段成品和三平台封面；任务 `2026-12-02T08-10-06-917Z-b576cb84` 为schema2，`project.stages[0].source.token == sources[0].id`，归档仍为 `原片/source-71ced1e9-534a-4aa2-b37a-ca76e78363a2.avi`，归档源SHA与原AVI相同，render-plan明确读取该AVI及0–1.50秒区间，未把预览MP4变成制作原片。成品页面实际 `readyState=4/paused=false`。两张截图已实际查看，预览、标签、字幕与成品/封面均正常。

证据根：`D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/e3ca08f6-eb4e-4389-afd4-57166dc51e4e`；报告 `ui-stage5-compat-preview-report.json`；截图 `screenshots/independent-avi-compatible-preview.png`、`screenshots/independent-avi-result.png`。PID42068正常exit0、无forced，audit.errors/outsideWrites/blockedNetwork均为空。仍是明确离线口播Provider及真实转换/媒体/封面FFmpeg，没有联系真实Edge。

早一轮旧构建已通过自动转码，但脚本曾错误地把独立的mediaUrl播放token当成工程源token比较；已按正式模型修正测试，未把该断言失败记为产品问题。最终本轮两组全部通过。转换中套模板/换epoch/替换源的迟到保护由主控和审查者另做实际App VM回归；本测试未额外声称执行其真实UI竞态，也未创建大fixture扩大范围。未操作可见人工窗口或其数据、未提交代码。
