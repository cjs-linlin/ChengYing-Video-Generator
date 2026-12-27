# A2 独立只读代码审查

范围：`ee9014a` → `perf/a2-frontend-preview` 当前未提交改动；新前端播放内核、双视频组件、neutral/PCM/清单服务及 App/StageEditor/main 接线。未修改业务代码、提交、控制桌面、访问正式 profile 或替换正式包。

已读工作区/项目 AGENTS、A2任务、独立裁决、质量审查技能与个人质量偏好。旧指定个人偏好路径不存在，实际读取现行 `Skills/ui-design/01-规范与流程/01-个人规范.md`。

## 结论

初审发现一个 P1 接线缺陷及四项 P2；主控已在审查过程中修正全部五项；模板试听 URL 乱序竞态追加复现与修复复测通过。当前范围未发现剩余阻断性代码问题。最终运行验收仍由独立测试负责，当前不据单元通过宣称真实 UI、视频过渡或音频首音验收通过。

## 已确认问题与复核状态

1. **P1，转场预览请求缺 mode**。ProductionTransitions 只发 `{leftStageId}`，useProductionPreview 只在 state 默认 mix，实际 payload 未设 mode，新服务严格拒绝。真实 Vue effectScope 调用 `request('boundary',{leftStageId})` 复现请求没有 mode，state=failed/前端播放请求无效。主控现已在 payload 默认 `mode:'mix',scope:'full'`，代码复核通过，交互回归待独立测试。
2. **P2，空稿 BGM 独听被组件拒绝**。服务合法返回 ready/track-preview、window 非空、timeline=null；原 FrontendPlaybackView.play/waiting/seek 强制 timeline，点击反复 prepare。主控已改为 window 判定，代码复核通过，交互回归待独立测试。
3. **P2，连播状态被准备动作清除**。auditionStage 设置 continuous=true 后，App.requestProductionPreview 和 StageEditor preparing watcher 均调用 stopPlayback 清回 false，导致停止连播按钮不出现。主控已移除 App 重复 stop，并将 preparing watcher 改为只停节点，代码复核通过，交互回归待独立测试。
4. **P2，封面阶段失效路径漏补 TTS**。openPublish 的封面失效分支 page=publish 后早退，跳过补缺。主控已在该分支补 `void prepareStageNarration({all:true})`，代码复核通过，交互回归待独立测试。
5. **P2，模板试听旧请求撤销新请求正在播放的 URL**。desktop/main.cjs preview-voice handler 只有 epoch 检查，缺 owner 请求序号。冷 A 在途时新 B 命中缓存先返回；旧 A 完成后 clearVoicePreviews(owner) 撤销 B URL/hold。使用实际 handler 源码与 VM 注入依赖复现：`newerReturnedUrl=studio:b.wav/1`，旧 A 完成后 `revokedAfterOlderCompletes=[studio:b.wav/1]`，hold B=false/A=true。renderer 即使忽略旧 A 响应，也无法保护 B 资源。建议按 owner 记录请求序号，旧完成不得替换或清理最新资源；关闭/epoch 切换使该序号失效。状态：已修复复审。主控加入 voicePreviewTurns 后，同一实际 handler VM 回放返回旧 A=STALE_DRAFT，revoked=[]，B hold=true；旧响应不再撤销 B。

## 已核实与验证

- 现有专项独立重跑 **29/29**：frontend-playback、video-frame-plan、frontend-stage-snapshot、frontend-preview-service、narration-fast-cache。
- 三实时参数从 App transport/timeline signature 中排除，FrontendPlaybackView 同步 updateMix，不触发清单 IPC；保留持久参数。内核 gain 0/1/5、fade/seek/暂停、旧块取消、长播放预算和两请求并发单测通过。
- 模板固定短句走 narration.prepare；热命中仍执行严格完整性与连接修订校验。
- editor 同步试听改 project，Next 正常路径立即 publish 并后台只补缺 TTS；发布自动清单 prepareMusic=false，来源/速度预热独立 warmMusic，不撤在播 lease。
- lease 按 owner/epoch/requestId 释放；PCM 由服务指定文件、有界 RIFF chunk 读取、精确独立 ArrayBuffer、两并发；内核 32MiB 总预算覆盖缓存/活动/在途。
- 正式导出链未改编码/封面/共享 PNG；新增 neutral-audio 为独立入口。
- 仍待独立真实 UI/媒体：单段/连续/全片/转场/跨段 seek、六种转场代表帧、极端倍率视频回退、真实首音/尾音及发布页等待/失败重试；本审查未接管用户电脑。

## 最终复审补充

- 重跑 production-preview-ui + frontend-stage-snapshot：8/8（含新增 background 不等 TTS、boundary 默认 mix、独立 stage 零基时钟）。
- 五项问题已修；前四项完成代码复核及适用 composable 测试，第五项实际 handler 乱序 VM 复测通过。
- 综合先前29项与本次8项（snapshot2项重复）共35个独立专项用例通过。真实隐藏 UI 尚未取得通过证据，主控报告启动0x80000003正在定位，不能据此升级为完成运行验收。


## 主控交接说明

本报告保存独立审查当时的结论，真实隐藏运行证据后续汇总到 `fast-export-a2.md` 及 `docs/performance/`；单元通过与 UI/声音图验证分别记录，不把待验证条目自动视为通过。
