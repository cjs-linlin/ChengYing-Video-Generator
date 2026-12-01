# 阶段 3 独立代码审查

2026-12-01。审查角色为全新 `stage3_review` Agent，未参与本阶段实现，不修改生产代码或现有测试，不提交。依据 `stage3-brief.md`、连接和 Provider 交接、软件开发 Skill 的 reviewer/code-review/review-rules 执行。本阶段为 L2；独立操作测试在修复与复审通过后启动。

## 当前结论

**修复版独立代码审查通过，可进入独立操作测试。** 首轮 2 项 P2 引用保护缺陷均已修复并由本审查者实跑复验，当前无未解决阻断。未发现本轮凭据出库、未知 Provider 静默回退 Edge、旧 Edge 数据必须迁移的证据。代码审查通过不代替后续独立操作测试、人工验收或发布。

| 问题 | 影响和优先级 | 文件／复现证据 | 复审条件 | 状态 |
| --- | --- | --- | --- | --- |
| 删除引用检查与存储对 UUID 大小写处理不一致 | P2，必修。合法大写 UUID 可删除仍被配音预设或模板引用的连接及 Key，留下悬挂引用；普通小写调用的保护不能覆盖此输入 | 首轮 `src/app/desktop/main.cjs:160`–164 用原始 `data.id` 精确比较引用；`tts-connections.cjs` 的 `idOf()` 之后转小写并删除。同一记录小写删除返回 `CONNECTION_IN_USE`，大写返回 `{ok:true}`，预设仍存在 | 连接选择、存在校验、引用比较和删除在同一规范 ID 上进行；覆盖预设、模板和大小写输入 | 已修复，独立复验通过 |
| 引用事务只在单个主进程内串行 | P2，必修。两工作台共享用户目录时，保存与删除可交错，两个操作均成功且预设指向不存在的连接。应用没有单实例限制，底层库/连接各有锁但不能保护跨库检查与写入 | 首轮 `src/app/desktop/main.cjs:24`–28、143–164、236–248。A 保存预设通过连接存在校验后、进入 `library.saveConfig` 前暂停；B 检查库尚无引用并删除；A 继续保存成功 | 对同用户目录的连接存在校验+引用写入、检查引用+删除形成跨进程互斥事务；保持底层锁顺序一致、失败可恢复，不持锁等待网络 | 已修复，独立复验通过 |

原始可运行探针：在 `src/app` 执行 `node tests/.cache/stage3/review-references.cjs`。该探针只 mock Electron 对象以注册真实 IPC，并通过包装 A 实例 `saveConfig` 暂停固定实际异步间隙；仍调用真实 main、素材库和连接存储。不会启动窗口、后台或联网，数据仅写 `tests/.cache/stage3/review-references-data`。首轮实际输出：

```json
{"probe":"uppercase-delete-bypasses-reference-check","result":{"ok":true},"presetRetained":true,"remainingConnections":0}
{"probe":"two-main-instances-delete-during-save","deleteResult":{"ok":true},"saveSucceeded":true,"presetRetained":true,"remainingConnections":0}
```

## 基准与覆盖范围

- 分支 `feat/template-bundles`，HEAD `56806aebf14b44f459c28b5f66f10431b6fbb37a`；工作树含已验证的阶段 2，因此不以该 Git 提交差异直接代表阶段 3。
- 实际基线为 `src/app/tests/.cache/stage3/baseline/manifest.json` 及其 61 文件；本审查重新计算全部快照 SHA-256，61/61 与 manifest 相符。
- 逐文件比较本阶段 11 个改动生产文件：`desktop/core/task-service.cjs`、`desktop/core/template-resolver.cjs`、`desktop/main.cjs`、`desktop/material-library.cjs`、`desktop/preload.cjs`、`src/App.vue`、`src/LibraryConfigFields.vue`、`src/MaterialLibrary.vue`、`media_prototype.py`、`tts_provider.py`、`voice_service.py`；另审查 3 个新增生产模块 `desktop/core/tts-selection.cjs`、`desktop/tts-connections.cjs`、`src/TtsConnectionsDialog.vue`。
- 相关测试、旧入口调用方、后台入口、构建清单与 UI harness 一并阅读。新增的音乐和图片在快照覆盖目录之外，但不是本阶段新增源码，不据目录缺失误报。首轮生产版本哈希保存在 `src/app/tests/.cache/stage3/review-version-1.json`。

## 凭据隔离与文件保全

连接公开对象逐字段生成，只含 `hasKey`，未提供原始 Key 读取 IPC。Key 的 keep/set/clear 参数严格白名单，错误为静态文案，不拼接原输入、文件内容或底层异常。连接公开信息和 Key 同文件原子写；损坏 JSON、未来版本或非法记录拒绝写入。前端旧 Key 不回填，成功保存、关闭与卸载清空输入；失败保留编辑便于重试。

`normalizeVoiceSettings` 对预设和模板字段白名单校验，`normalizeSelection` 对任务选择白名单校验；任务快照过滤允许字段，后台 argv 明确 `--provider edge`，不存在把 `secrets.json` 读入 Python、argv 或环境的路径。本期未接入服务不发送请求，URL 校验没有承诺真实供应商协议。没有以未来接入需求要求本轮实现 HTTP、keyring 或 ASR。

本审查独立运行连接存储 13 项测试，实测涵盖公开投影、原字节保全、未知版本、部分写入/rename 故障、并发修订和 3 个 Node 进程共享锁。连接存储内部正确；上表缺陷位于主进程组合事务和 ID 边界。

## 旧预设、v2 模板与任务兼容

缺省 provider 仍为 Edge；Edge 预设规范输出保持 `{voice,rate}`，不强制补 provider。素材库主版本保持 v2，相关差异未添加批量数据迁移。任务新增可选 `tts`，省略时公共核心仍接受旧请求；加载旧任务前端缺省 Edge，不改写历史 `task.json`。模板解析增加未接入拒绝，默认模板失效时继续按原语义明确提示并使用基础配置。

独立执行 `node --test tests/tts-connections.test.cjs tests/material-library.test.cjs tests/template-library.test.cjs tests/template-resolver.test.cjs`，**44/44 通过、0 跳过**（2026-12-01，duration 2979ms）。运行时 TEMP/TMP 指向审查自有 `tests/.cache/stage3/review-unit-temp`，未改真实用户配置。覆盖旧 v1 原字节备份、旧 v2 后续字段保留、模板素材 hash、默认语义、离线音色保留和原有配置校验。

## Provider 失败关闭与执行边界

Python 注册工厂不允许覆盖 Edge/预留 ID，产物 ID、类型和能力需匹配；未知/预留选择明确 `PROVIDER_UNAVAILABLE`，工厂错误通过 `raise ... from None` 隐藏可能带凭据的异常链。预览与合成共用入口和固定文本；字幕仍由媒体层生成，不在 Provider 中创建 SRT。媒体 CLI 在媒体探测、输入解析、输出目录创建前选 Provider，Edge 合成核心行为未改。

Node IPC、模板解析和无 UI 公共任务核心均先 `requireImplemented`，第三方即使用 Edge 格式音色也不能执行；拒绝发生在试听目录或新任务目录创建之前。可选能力不足明确失败，取消不被普通异常捕获吞掉。本审查阅读生产、测试和主控日志说明，未独立重跑 Python/真实媒体链；作者 37 项全量、补加取消后 6 项定向的证据保持原口径，不冒称 38 项全量。

## 前端门禁、异步与最小窗口

单项/模板共用配音字段，未接入的试听、选用、套用、默认按钮有门禁及原因；IPC/公共核心补强执行边界。`loadVoices()` 共享进行中的请求，套用旧 Edge 预设等待目录；音色、语速、Provider、连接变更使旧试听失效，加载任务也停止旧试听。连接管理打开时锁定外层编辑/离开，异步返回以 generation 和 disposed 检查防止过期回填。

独立实际查看主控最新 `d09d3601-4015-41fa-a2a6-9354e71538cc` 中 `tts-preset-unavailable.png` 与 `tts-connection-minimum.png`：未接入说明清楚，Key 为空并显示已存状态，最小尺寸无横向裁切；对话框超出视口纵向可滚动。主控 UI 测试根和报告仍归作者证据，本审查没有将查看截图冒称独立实际 UI 操作。新建连接选择器英文 `Select` 为主控已识别的轻微文案项，可同批修正，不单独作为阻断。

## 打包收录与验证界限

`electron-builder.yml` 的 `desktop/**` 包含两个新增 Node 模块，新增 Vue 对话框由静态 import 进入 Vite。`backend_entry.py` 静态导入媒体和配音入口，两者静态导入 `tts_provider`，没有新的动态 Python 模块收集要求；本阶段依赖和打包清单无差异。此为收录路径审查，未构建或运行冻结后台/安装包。

复审需核验上表两项、相关新模块与回归测试，随后由独立测试角色实测当前修复版。真实 Edge 网络/声音听感、真实第三方供应商、正式冻结包和阶段 4/5 交付不在本轮结论中。审查没有操作用户桌面、用户浏览器或真实用户素材库。

## 修复版独立复审

复审仍由未参与生产修复的原审查 Agent 执行，原始故障探针及其断言未修改。生产哈希见 `src/app/tests/.cache/stage3/review-version-2.json`（15 个本阶段生产文件）。相对首轮仅修改 `desktop/main.cjs`、`desktop/core/tts-selection.cjs`、`src/App.vue`、`src/TtsConnectionsDialog.vue`，另新增 `desktop/core/tts-mutation.cjs`，均已逐项审查。

### 引用删除与并发事务

`normalizeSelection()` 将连接 UUID 转小写；保存预设/模板经统一校验后写入规范 ID。删除在比较前规范化输入，同时兼容素材库中已有大写连接引用，不要求迁移旧库。新 `createTtsMutation(userDataDir)` 把主进程原短队列升级为共享目录锁：`tts-connections/.configuration-lock`。涉及引用的保存/删除与连接保存/删除均使用此边界；内层库与连接锁顺序执行且不同时持有，未见锁顺序倒置或网络等待。

独立运行新增真实两 Node 子进程回归与 App VM 测试：`node --test tests/tts-references.test.cjs tests/app-draft.test.cjs`，**7/7 通过，0 跳过**，duration 1755ms。该双进程测试在实际连接存在校验完成之后、实际写预设/模板之前暂停，确认删除尚未结束；恢复保存后，删除返回 `CONNECTION_IN_USE`，两种引用均保留。

另外新建并实跑独立探针 `node tests/.cache/stage3/review-references-fixed.cjs`，确认：

- 两个真实 main 模块实例：大写 ID 保存为小写；预设、模板各自的并发删除等待保存并拒绝。
- 在审查自有库中构造已有大写引用：小写删除仍受保护；完成原有首次内置预设初始化后，读取不改写这些旧引用字节。
- 事务回调抛错后队列和另一实例仍可继续；人为已有锁超时返回静态 `TTS_CONFIGURATION_BUSY`，不删除他人锁和所有权标记；释放后继续成功。

该探针首跑的字节比较断言曾失败，原因是审查夹具尚未执行原有首次内置预设初始化，第一次 `library-list` 正常补入预设；随后将初始化放在测量前并重跑，全部通过。该次仅修正审查自有探针，无产品代码修改，不据此误报产品缺陷。最终证据根 `tests/.cache/stage3/review-fixed-data-60dA71`。

### 任务恢复与局部文案

主控另补 `loadTask` 将 `s.tts || Edge` 改为 `s.tts ?? Edge`，仅缺省/null 保持旧 Edge 语义。显式 false/0/空串不再被改成 Edge；传往试听/生成时展开为无效选择，由执行层的 `normalizeSelection` 明确拒绝。新增 VM 测试执行真实 App setup，保留 false 的断言已由本审查者运行通过。新建连接选择器已提供中文“新建连接”placeholder，未增加交互分支。

### 复审结论与后续验证

两项 P2 已关闭，当前修复版**通过独立代码审查**。上文首轮 44 项为首轮版本结果，修复版新增 7 项与独立探针为本次实际执行结果，没有冒称本审查者完成修复版 Node 全量、Python 全量或真实 UI 操作。后续独立测试应在当前冻结生产版本运行全量适用回归、隐藏隔离 UI 与真实受控媒体，补齐最终阶段 3 交付证据。
