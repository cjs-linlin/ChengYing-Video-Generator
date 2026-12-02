# 桌面阶段3独立测试结果

- 任务：UI-03-01 / UI-03-02 / UI-03-03；日期：2026-12-02；角色：软件开发 Skill L3 独立测试 Agent，未参与分析、裁决、产品实现或代码审查。
- 依据：已确认的 stage3-draft1、desktop-v1.0、ui-stage3-decision.md、ui-stage3-execution.md 中的实施授权，以及两级 AGENTS.md 和 tester.md。仅评估阶段3，不进入阶段4、人工产品验收或合并。
- 受测分支：`feat/ui-stage3-cover-export`；HEAD `2c6fa665a388ae4df43e43fad9d86350cb155a9d`，受测差异未提交。最终构建 `index-RapvqWnH.js` / `index-yQYjpzCU.css`（Vite 17.47s）；最终文件 SHA256 见文末及产物报告。
- 环境：Windows、Node v24.19.0、Electron 41.10.7、Python 3.12、项目已配置的 FFmpeg 9.0.2 / Pillow；没有安装依赖或访问网络。使用生产 main/preload/Vue 与生产封面后台；配音/媒体使用既有离线合成夹具，文件选择和 shell 打开由隔离器排队记录。

结论：**阶段3独立测试通过，无本轮遗留的可复现阻断缺陷。**独立执行基础 UI 五组业务、独立补充 UI 四组、最终构建定点 UI 两组；Node 11/11、Python 9/9。最终定点包括真实播放帧、八种布局、真实导出错误清理；独立隔离审计没有 renderer 错误、越界写入或网络访问，测试 Electron 全部正常退出。此结论不替代用户验收。

## 实际命令与版本适用范围

工作目录均为 `D:/AI-Workspace/Projects/短视频工具/src/app`。启动真实 Electron/FFmpeg/Python 的命令均显式使用 `sandbox_permissions=require_escalated`；没有使用 CUA、鼠标键盘模拟、系统桌面截图、用户现有窗口、真实任务、真实账号或付费服务。

| 实际命令 | 实测结果及适用范围 | 日志 / 原始报告 |
| --- | --- | --- |
| `node tests/ui-cover-export.cjs` | 独立跑通五组业务；末端缩放截图名 `1.25.png` 不合隔离器文件名规则而 exit 1。属于测试脚本命名问题，主控随后修正；未将该次整体标为全绿。五组业务的生成、来源坐标、导出与持久化已实际核验。 | `tests/.cache/ui-stage3-independent-existing.log`；旧独立 root `91373b7c-fc9a-4a06-8c55-10ba15cf4ac6` |
| `node tests/ui-stage3-independent.cjs` | 独立新增四组全部通过、exit 0；最终完整业务重跑时间 10:11:11–10:11:44 北京时间。包含图片新建生成、删除外图重开、局部封面补出、TXT 关闭、失效默认目录及布局。该次前端为最后清旧错误提示前的构建；有效来源业务后端与最终冻结版一致。 | `tests/.cache/ui-stage3-independent-final.log`；归档 `evidence/ui-stage3-independent/stage3-independent-report.json` |
| `node tests/ui-stage3-independent.cjs --inspect-root <独立root>` | 在最终 `index-RapvqWnH.js` 上复用自有测试任务，10:17:52–10:18:06 北京时间两组通过、exit 0；真实失败后的编辑/切平台/重开清错、实际播放帧、八种稳定态截图。全部任务产物哈希不变。 | `tests/.cache/ui-stage3-independent-inspection.log`；归档 `evidence/ui-stage3-independent/stage3-final-ui-inspection.json` |
| `node --test tests/cover-stage3.test.cjs tests/export-stage3.test.cjs tests/ipc-stage3.test.cjs` | 最终后端冻结后独立执行，11/11、0失败、0跳过；真实 IPC / 媒体链路 25.5s。TEMP/TMP 定位到测试目录。 | `tests/.cache/ui-stage3-independent-node.log` |
| 用 `runtime-locator` 的 Python command/env 执行 `-B tests/test_stage3_cover_sources.py` | 9/9，20.575s；真实颜色视频取帧、Pillow 绘制与拒写，非生产服务。 | `tests/.cache/ui-stage3-independent-python.log` |
| `node <独立root>/artifact-inspection.cjs` | FFprobe / Pillow 独立读取实际视频与图片，记录源码、构建、测试脚本哈希和对比度；exit 0。检查脚本首次引用了过期 CSS 名称，改成读取实际构建清单后通过，未修改产物。 | `tests/.cache/ui-stage3-independent-artifacts.log`；归档 `evidence/ui-stage3-independent/stage3-artifact-inspection.json` |

最终独立 root：`D:/AI-Workspace/Projects/短视频工具/src/app/tests/.cache/stage2/ui/55c751be-9185-4635-b688-b2afbb2e3411`。同目录保留隔离任务、导出副本、截图及原始 JSON；本报告的必要证据另保存于 `docs/tasks/evidence/ui-stage3-independent/`，没有清理真实数据。

## 验收路径与真实结果

| 验收条件 | 步骤与输入 | 预期 | 实际 | 证据 | 结果 |
| --- | --- | --- | --- | --- | --- |
| 生成前来源与坐标 | 独立基础 UI 从首页新建，原片时间设 0.7 秒；取消一次上传后选择有效 PNG，再切回原片生成 | 取消保留原选择、生成前无成片选帧、原片秒数落盘 | 三平台 JPG 均生成，source=original、original_seconds=0.7；无成品顶部目录条 | existing.log，原始 cover-export-report.json；Node / Python 各自坐标测试 | 通过 |
| 新建上传图生成及任务内副本 | 从新建发布设置选择自有夹具 PNG，关闭 TXT，生成真实任务；删除该外图，返回任务并重开，在编辑页改标题后保存 | 重开仍为 image，使用任务内副本再次生成封面 | task/settings 和三平台原始来源均为 image；副本 PNG 512916 字节；删外图后重开显示并保存成功；source.snapshot SHA 与实际副本相等，未保存 token | independent-report checks[0]、publish/reopen 截图、artifact-inspection | 通过 |
| 缺原片仍可成片选帧 | 基础独立 UI 删除测试外部原片，重开；成片播放器设约0.35秒，点击使用当前画面保存 | 当前平台 source=final，原片秒数仍0.7；其他平台不变 | final_seconds 约0.35；frame_seconds=0.7；其他两平台 JPG/JSON 哈希未变 | existing.log；Node11 / Python9 使用不同颜色与不同秒数复核 | 通过 |
| 部分封面缺失及单平台重试 | 独立任务仅删除小红书 JPG，保留其 JSON；重开查看、导出部分成品，再点重试当前封面 | 成片/其他封面保留；只补当前平台，不重跑TTS/媒体 | 缺封面提示可见，视频 metadata 和真实画面可读；先导出 MP4+其余两 JPG；重试生成实际小红书 JPG，后台调用只新增一次 platform；final、另外两平台 JPG/JSON 全部原哈希 | independent-report checks[1]、partial/repaired 截图 | 通过 |
| 三导出入口与 TXT | 基础 UI 整包导出并比较视频/三 JPG/TXT；Node真实IPC覆盖全部封面/当前封面；独立图片任务关闭 TXT 后整包导出 | 文件清单正确且与已保存产物字节相同；关闭/旧缺省不含 TXT | 整包、全部封面、当前封面真实文件均检查；独立关闭 TXT 部分整包3文件、完整整包4文件，无口播稿 | existing.log、Node export/IPС、independent-report checks[1/2] | 通过 |
| 默认目录与取消 | 选择目录后取消设置；显式保存默认，删除空默认目录；导出先取消再另选 | 取消不写默认/复制/打开/记成功；临时选择不污染默认 | 设置选择后取消不写；默认失效导出取消 shell调用数不变、没有成功反馈；重选导出成功；配置文件SHA始终未改 | independent-report checks[2]、基础UI设置截图、Node导出测试 | 通过 |
| 真实导出错误后清理反馈 | 最终构建导出时选择当前测试任务内部目录，触发实际拒绝；分别进入编辑、切平台、返回列表重开 | 进入新上下文后不残留旧目录错误/重选状态 | 三次真实拒绝均有错误反馈；进入编辑/切平台/重开均清除；所有持久产物哈希未变 | final-inspection checks[0]、final-export-error.png | 通过 |
| 未保存保护 | 基础 UI 改标题，取消→继续编辑，再取消→放弃修改 | 继续保留草稿，放弃恢复已保存值 | 两条分支实测通过，磁盘标题未被放弃的草稿改写 | existing.log | 通过 |
| 坏/未来记录与失败事务 | Node/Python 使用非法/未来 source、坏 JSON、图片变化、越界时间和失败注入 | 拒写、保持旧 JPG/JSON；失败记录不带未冻结来源或临时 token | Node/Python 全过，含 source-hash / copied-image 两个冻结失败增量；失败任务可兼容读取/重开 | Node11 / Python9 日志 | 通过 |
| 窗口布局与真实显示 | 最终构建打开独立任务，视频播放至真实帧后暂停，查看标准、最小、125%、150%的成品/编辑截图 | 分栏等高、主操作可达、无横溢、层级/对比清晰 | 八种布局 DOM测量和实际截图均检查；面板顶底差<1px，scrollWidth≤innerWidth；截图没有伪造系统按钮 | final-inspection layouts/screenshots | 通过 |

## 实际产物与布局证据

任务 `2026-12-02T02-11-13-942Z-2aea2583`：FFprobe 解析出 H.264 1080×1920、AAC，容器1.5秒、549239字节。Pillow 解析任务内 PNG 为1376×768，小红书 JPEG 为1080×1440，抖音/视频号 JPEG 均1080×1920。实际副本与导出字节比较在脚本中执行，没有仅凭成功提示判定。

| 受保护/输出文件 | 字节 | SHA256 |
| --- | ---: | --- |
| 成片/final.mp4 | 549239 | `72aace9f60bebb85b84504f4d6c08a690d25a0babff258f3bee4cf36df7b224f` |
| 任务内封面 PNG | 512916 | `4594b5735d89661ba10135aed79c48b98c7a9f6129c7771808adf6e89f51b366` |
| 小红书/封面.jpg，重试补出后 | 162214 | `6a305d7c0adcdfdd4a30aa1c2dfd01b7e138a350b6c98dfeebeecdf190f2b106` |
| 抖音/封面.jpg | 160469 | `d5367bc78d18bcedde3bab7035b8efd7d8a78b28d58819b0d0c5b5691237cfff` |
| 视频号/封面.jpg | 160469 | `d5367bc78d18bcedde3bab7035b8efd7d8a78b28d58819b0d0c5b5691237cfff` |
| 抖音/编辑数据.json，重试前后相等 | 932 | `5789d6b75d6460deb69575c9348bd8271894426b228998130ecd64ba8038f93d` |
| 视频号/编辑数据.json，重试前后相等 | 932 | `5789d6b75d6460deb69575c9348bd8271894426b228998130ecd64ba8038f93d` |

标准内容窗口1536×900；请求最小818×594时系统原生窗口实际约束为826×614，报告记录实际值。125%页面缩放有效viewport为1229×720，150%为1024×600；没有切换Windows系统DPI。最终point补测在每次zoom/resize后显式等待renderer实际宽高，再逐项核对audit窗口zoom：两页125%均1229×720且zoom=1.25，两页150%均1024×600且zoom=1.5；此前未显式等待的缩放记录由本次证据替代。截图物理像素与CSS尺寸不同（本机会以1.5倍backing scale捕获），未冒称系统DPI切换测试。

已实际查看最终8张布局图和错误图，以及生成、缺封面、设置失效与图片重开等业务图。正常内容主色文字#202124对#FFE58A约12.90:1；信息文字#315EAB对#EDF3FF约5.68:1；次要文字#686D75对白约5.21:1。错误色计算约5.51:1；该值按样式固定色对检查，不作为整页自动可访问性审计。表单单列对齐，主要动作位于顶栏或沉底操作区；封面轻量预览随可用区域缩小，正式JPG尺寸和内容另经后台核验。

最终截图哈希如下（文件位于本报告同级 `evidence/ui-stage3-independent/`）；完整业务截图清单与其SHA在原始 report 中。

| 截图 | SHA256 |
| --- | --- |
| final-result-standard.png | `62d841bca7b1e711f7c8d727a11ba44019906f664f4e9fb466bb1d98d16022a1` |
| final-result-minimum.png | `ed6cfe0cd19afe4807aeeed8947a384de2a7cf6fce053e381195bfe08df97429` |
| final-result-125.png | `5dd0d0e87ba4b6be3e8c231510ca9cf36bfab334d332d825d0f13a7e3efd9624` |
| final-result-150.png | `4c167f844d4381c2e0119f8503eff1eb9c063064a06acb62be1750019748c759` |
| final-editor-standard.png | `f4a4ce0653ef987a90d6da1830e85719d334c26db1c825fae3848efb94d96ad0` |
| final-editor-minimum.png | `124be6dfe6ffa448370d57d1499ab8153e5fc73115ee921125bb1a7d878bac60` |
| final-editor-125.png | `9e95b7c3beb10fa587cf03b73a9de3a77a85de54b236b531a43c335812875814` |
| final-editor-150.png | `11c73fd9bb7a556d8298c4dfd252e735131a87714517edc9967cbd45be1e6c45` |
| final-export-error.png | `a2e5d69be7bcd2fc0b99658ace7c476e10e5eaf41c4da3560d4fed4411713a25` |

## 最终受测源码与构建指纹

完整SHA256与文件清单见 `stage3-artifact-inspection.json`。关键指纹：

| 文件（相对src/app） | SHA256 |
| --- | --- |
| desktop/main.cjs | `b042545c490b420b0b6f57ba0b17280c09560b14134d29bbefedcf19dce38874` |
| desktop/core/task-service.cjs | `f0141c50a286896bdc97b15a83130ca59e41832ec2519a279666324a8506bdff` |
| src/App.vue | `c616fe27ba797bf057737dad088e8d74af7b3067652edc88f459a2b3aaeaa5fd` |
| src/cover/MediaPreview.vue | `82a62959a7976ecf20db616f5b5b57b212aaf68f128336bb6e49f72fd1f587d0` |
| src/cover/stage3.css | `62394a4a1523baf0ea5befaef840b8e1f82ca7e6fbc70bb86d0a3da1b249153b` |
| dist/assets/index-RapvqWnH.js | `ccf8d51c1c9c8be637eddc0ec944311e1b034bcefd4857a3e71ab5de5fb7a793` |
| dist/assets/index-yQYjpzCU.css | `28846e0fef767ef38d765534593591582bd3cca7e5f3e6f96ae9f513c38cf917` |

媒体metadata未就绪时 seek 的最终防护及图片冻结失败记录修复已纳入受测版本：前者在最终真实播放/重开审计中无异常；后者在独立11项Node回归内覆盖两种冻结失败和真实IPC。最后清理旧导出状态的UI增量已在最终bundle定点实测，不用旧构建结果替代。

## 缺口与边界

- 原生系统文件/目录对话框通过隔离器排队输入，未接管用户桌面进行人工选择；shell.openPath只记录调用，没有打开用户资源管理器。窗口保留默认原生frame，截图仅内容区，不含原生最小化/最大化/关闭按钮；未对系统标题栏像素作视觉结论。
- 配音为受控离线夹具，视频为合成媒体；没有真实远程TTS、真实个人素材、长视频/大体积压力、系统休眠/断电或磁盘耗尽实机测试。系统权限失败/复制中断/openPath失败由已有服务级测试覆盖，未修改真实目录ACL。
- 125%/150%为页面缩放，非全系统DPI切换；未做完整读屏、所有键盘路径和所有主题的可访问性专项审查。当前任务没有新增列表样式。
- 初次独立基础脚本在末端截图文件名失败，未修改产品；主控修测试命名后有完整重跑证据。独立新增及最终定点脚本本身全部exit0，末端加载态截图由final-稳定帧截图补齐。

## 自检日志

本角色改动仅为独立测试脚本、证据和本报告，没有修改生产代码，也没有提交/推送/合并。

- [x] 窗口按钮：默认原生壳保留、与业务操作分层；系统按钮像素未纳入内容截图，见边界。
- [x] 底部无大片死白：实际截图与面板边界测量通过。
- [x] 卡片/分栏顶底等高：标准、最小、125%/150%均通过。
- [x] 表单单列与右边缘对齐：发布/编辑/设置截图已检查。
- [x] 文案：关键来源、保存、部分失败和导出动作可识别；错误采用错误色。
- [x] 列表组件统一：本轮无新增列表，适用部分沿用已验收首页。
