# 阶段 3：配音接口与连接配置

2026-12-01。阶段2已实施/独立审查/独立测试通过并向用户汇报，按用户授权直接继续。分支 `feat/template-bundles`，Git检查点仍为阶段1 `56806ae`，阶段2/3均不自动提交、合并或推送。

## 范围与分级

本阶段为L2功能迭代。阶段1已抽出EdgeProvider，阶段2已建好模板/单项配置快照。本阶段只增加可扩展契约及本地配置，真实执行仍只有Edge；没有厂商协议/模型/SDK选择，不引入付费、ASR、数据库或服务。保留library v2及旧Edge voice/rate记录，不做不兼容迁移。需要实际厂商联调或改变既有渲染/数据架构时重新评估，不扩大本期范围。

工作流：主控分析并锁定下述契约 → 分文件开发及自检 → 全新独立审查 → 修复/复审 → 全新独立操作测试。Python、存储开发可在互不重叠的文件并行，主控整合Node/界面。作者不担任独立审查/测试。

## 已确认结果

1. Edge TTS保持默认，旧预设、旧模板、旧任务可继续使用；Provider接口包含合成、试听、可选音色列表和时间信息能力，不把字幕生成塞回Provider。
2. 素材库配音编辑和整套模板配音分组共用字段，提供Edge/第三方连接选择、音色ID及语速。服务未适配时可保存配置，但清楚标注“未接入”，试听/套用/默认/生成不静默退回Edge。
3. 服务连接与配音预设分开。连接有名称（服务商标识）、Base URL、API Key；预设和模板只保存连接ID、音色、语速。密钥仅存在用户数据目录`secrets.json`，不进入素材库/模板/任务快照、命令行、日志或Git；不用keyring。
4. API Key编辑默认保持已有值、不回填；显式替换/清除。服务未接入时，不发送任何请求，不伪造试听成功。
5. 本阶段不实现归档/CLI/Skill、第三方真实HTTP协议或0.25秒尾差修复，不修改真实用户数据，不控制用户桌面。

## 简化设计与接口

- 为避免跨两个文件维护凭据/连接事务，连接的公开字段及其Key统一原子保存于独立`secrets.json`。IPC只能返回剔除Key的公开投影和`hasKey`；该文件独立于素材库/模板/任务。损坏、未知版本或写入失败保留原文件且错误不包含原始内容。
- Edge作为固定内置默认服务，无需凭据；第三方连接当前`provider='reserved'`、`implemented=false`。名称用于标识用户的服务商，本期不猜协议。
- 第三方配音预设/模板voice形状：`{provider:'connection',connectionId:UUID,voice:非空音色ID,rate:0.75..1.5}`。Edge规范仍为旧`{voice,rate}`，缺少provider表示Edge；仅允许这些字段，不允许URL/Key混进快照。
- 通用任务选择可选`tts={provider:'edge'}`或`{provider:'connection',connectionId:UUID}`，旧任务缺省Edge。公共核心和IPC都先验证选择；未接入在后台启动/新任务写入之前明确拒绝，不能凭音色字符串猜引擎。
- Provider本身用稳定id、能力声明及合成/试听接口扩展，Edge共享原行为。Python入口可显式传`--provider`，默认为edge；未知/预留引擎明确失败。凭据不通过argv/env发送，本期无第三方执行，因此无需新增凭据跨进程通道。
- 连接存储API：`createTtsConnections(userDataDir)`，`list()->public[]`，`save({id?,expectedRevision?,name,baseUrl,keyAction:'keep'|'set'|'clear',apiKey?})->public`，`remove({id,expectedRevision})->{ok:true}`。public为`{id,revision,name,baseUrl,hasKey,provider:'reserved',implemented:false,created,updated}`。同文件原子写、串行/锁、乐观修订；不得导出原始Key读取IPC。
- IPC：`ttsListConnections()`、`ttsSaveConnection(data)`、`ttsDeleteConnection(data)`。连接删除前保护仍被单项配音或模板引用的ID，UUID统一为小写。相关配置保存/删除通过`core/tts-mutation.cjs`的进程内短队列和同用户数据目录的跨进程锁保证“存在校验+写引用/删连接”的顺序，不持锁等待网络；未来CLI修改这些引用也须使用同一边界。
- `previewVoice(voice,rate,tts?)`兼容旧二参调用。未接入连接返回稳定`PROVIDER_UNAVAILABLE`，不创建试听文件、不调用Edge。Edge仍走相同Provider和受控试听链路。

## 局部界面基线

沿用`src/app/DESIGN_SYSTEM.md`、`LibraryConfigFields.vue`与现有Element Plus组件。配音表单加引擎/连接；Edge音色下拉保留，第三方为音色ID输入。“管理服务连接”打开简单对话框，复用现有圆角/间距/橙色按钮；不创建复杂设置系统。未接入状态与保存反馈用一句明确文字，试听按钮说明不可用原因。窄屏保持可滚动和控件不重叠；密钥输入password、不回显已存Key，关闭/成功保存后清空输入。

## 验证与边界

- 旧voice/rate、旧v2模板及任务不改写；Edge列表、试听、实际受控合成/字幕/三封面继续通过。
- 保存/重开/修改/清除/删除连接，修订冲突、同名、非法URL、损坏JSON/未知版本/原子写失败正确；原始错误不暴露Key。
- Canary假Key仅出现在隔离`secrets.json`，不在library/任务/argv/log/模板；公开IPC只有hasKey，不回传Key。测试不使用真实凭据。
- 未接入可保存预设/模板，禁止假试听/假生成和Edge回退；引用连接删除保护，旧模板加载/默认语义不变。
- UI真实隐藏Electron操作、正常1300×900及最小外840×650截图/交互与滚动检查。所有数据和shell/文件选择均为测试自身隔离实例，不操作当前用户工作台。
- 最后由独立审查和独立测试给出当前版本结论，记录未验证的真实网络/听感/冻结包，不冒称第三方已接通。
