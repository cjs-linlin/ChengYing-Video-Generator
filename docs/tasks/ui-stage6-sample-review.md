# 阶段6追加：固定样例试听独立审查

- 日期：2026-12-02。
- 角色：L2 独立审查 Agent；未参与本次实现，未修改业务代码，唯一交付写入为本记录。
- 任务基线：`ui-stage6-sample-audition.md` 与项目 `AGENTS.md` 的“声音试听与阶段内容解耦”修订。
- 版本：`feat/ui-stage6-audio-transitions`，HEAD `3cf1e2ad2be30c674443e83d26ca63ca86c3c231`；审查对象为当前未提交工作副本，不是只审 HEAD。整阶段既有差异未纳入重新全量审查。
- 操作边界：无提交、合并、推送，无联网、付费 TTS、用户数据操作或电脑控制。

## 结论

本轮源码与专项逻辑独立审查通过，未发现有可复现证据的 P1/P2 缺陷。没有阻断项和待修复意见。本结论不代表用户验收或授权提交合并。

真实 Electron、FFmpeg 及截图验收由主控在独有隔离实例执行；本 Agent 未执行或冒领这些结果，已补读最终报告、产物清单与截图，见文末补充。本记录的独立执行证据为下述 11 项 Node 测试、4 项内存组合探针，以及补充的参数拒绝探针。

## 样例与阶段、正式成片隔离

- `desktop/core/sample-preview.cjs:14–33` 对样例限定 `full` 音频范围，固定内存文字为“这是我的声音。”，不读请求中的实际工程、口播或视频。构造的单段工程无视频、无标签，仅交给现有混音器。
- `src/stages/useProductionPreview.mjs:27–38` 在样例模式下跳过阶段 `prepare()` 和 `syncStageDraft()`，并仅传声音、音乐设置，未把当前工程带入样例请求。
- `desktop/main.cjs:84–91` 仅 `basis==='sample'` 分流到样例快照；正式阶段快照仍走 `stageSession.previewSnapshot()`。样例模块不调用 session、任务仓库、轨道写入或归档。
- `StageEditor.vue` 中同步试听、配音与音乐小喇叭使用样例入口；本段/连续仍走原 `auditionStage()`、阶段配音缓存。转场请求没有样例 basis，后台也拒绝样例边界预览。实际生成入口未改为样例。
- 独听音乐不请求 `narration.prepare()`，使用受控音乐路径和有界曲目时长；样例混音仍通过既有 audio plan 与正式共用混音器，应用当前两路音量、速度与淡出设置。

## 取消与过期

- 示例快照向 narration 传递 AbortSignal，成功与异常均释放 hold；取消后即便合成返回，也会在快照检查处拒绝交给混音。
- 预览服务继续按 owner、requestId、draftEpoch 和 revision 管理当前请求；替换请求先中止并等待旧请求，旧 URL 会撤销。终检重取样例快照时 `readOnly:true`，不会因为缓存缺失偷偷重新合成。
- 前端保留独立声音签名：改文案、阶段数量/选择不使示例过期；声音或音乐设置变更、离开制作页、停止及连续发起请求均通过 serial/current 守卫丢弃旧回复。StageEditor 切阶段不会额外停止 sample，主动播放本段会停止当前样例，避免混播。

## 缓存与音色边界

- 样例 narration key 复用既有 canonical key，包含固定文案、音色、语速、音调/连接版本，不含两路增益和音乐；改音量、音乐不重合成语音。
- 混音缓存仍按实际音频事实、音量、音乐摘要和窗口生成 key，并校验文件哈希、WAV 样本数、报告及终检快照；样例不会绕过这些检查。
- main 的样例 voice/mix 分支保留 TTS 配置检查和 Edge 可用音色白名单。连接服务在既有 narration service 中校验实现、密钥及连接 revision；缓存终检仅做读取。独听音乐跳过语音权限检查符合“不发 TTS、无需有效音色”的边界。

## 独立执行的检查

命令（工程根 `src/app/`）：

```text
node --test tests/sample-preview.test.cjs tests/production-preview-ui.test.cjs tests/stage6-preview.test.cjs
```

结果：11/11 通过，无失败、跳过或取消。覆盖固定文字/忽略坏工程、合成缓存复用、音调另建 key、音乐零 TTS、readonly 不合成、取消释放 hold、前端样例绕过 prepare/sync、声音签名失效、旧结果保护、缓存篡改重建及原阶段快照/边界回归。

另执行无落盘业务变更的 Node 内存探针，调用真实 `useProductionPreview()`、Vue effectScope/ref 与可控 pending API：

| 在途样例期间操作 | 观察 | 结果 |
| --- | --- | --- |
| 仅修改工程签名 | 允许当前样例完成，不调用阶段准备/同步 | 通过 |
| 修改声音签名 | 停止当前请求，旧回复不进入 ready | 通过 |
| 离开制作页 | 停止当前请求，旧回复不进入 ready | 通过 |
| 连续发起 mix、voice 请求 | 第一份回复不替代第二份，只接收第二份结果 | 通过 |

以上逻辑检查使用离线 fake narration/API 或受控本地混音输出，不是对语音听感的验证。未调用网络或厂商服务。真实声音质量与桌面布局以主控本轮隔离实测及用户验收为准。

## 审查版本指纹

以下为审查时文件 SHA-256 前 12 位，关联本次未提交工作副本：

| 文件（`src/app/` 下） | SHA-256 前缀 |
| --- | --- |
| `desktop/core/sample-preview.cjs` | `6ECF0F356762` |
| `desktop/core/preview-service.cjs` | `E23014CC1197` |
| `desktop/main.cjs` | `8DC75D301256` |
| `src/stages/useProductionPreview.mjs` | `EDB20E5E3BC7` |
| `src/App.vue` | `D1881F480A30` |
| `src/stages/StageEditor.vue` | `B0D271267985` |
| `src/stages/ProductionAudioPlayer.vue` | `1D44EBB75A77` |
| `tests/sample-preview.test.cjs` | `491C1C006400` |
| `tests/production-preview-ui.test.cjs` | `C76FF1C9A185` |

若上述入口再有实质修改，应针对受影响范围补复审；不把该结论泛化为整阶段再次验收。

## 离线 fixture 修正增量复审

增量仅为 `tests/fixtures/stage_narration_backend.py:39` 的离线 provider 工厂从 `lambda provider` 接收签名改为 `lambda provider, **options`；SHA-256 为 `A0F1346E7486EE9889696228920318DF7E1BB3AFFD2A20C03F9575C14367F63C`。7 个已审业务文件指纹均与上表一致，无业务源码后续变化。

正式 `tts_provider.get_provider(name, config=None, credentials=None)` 原本支持配置。`narration_prepare.prepare()` 在调用工厂之前执行真实 `validate_request()`，校验 canonical key、字段集合、音色、语速与 `pitchHz` 类型/范围，再由已校验的 pitch 构造 `config={'pitch': ...}`；写入 manifest 的仍是真实 prepare 返回的 canonical request。此次 fixture 修正只允许既有非零音调分支传入 kwargs，未改写上述校验、参数、manifest 或混音代码。首轮因 fixture 不接收 `config` 报错，最终证据已由修正后的完整重跑替代。

独立补充参数探针使用运行时 Python 与真实 narration 模块：为 6 个非法 pitch（布尔值、±11、0、非整数、字符串）、非法布尔语速和未知 provider 重新计算匹配 canonical key 后调用 `prepare()`；8/8 均在调用 fixture 工厂、创建输出目录之前拒绝。另直接构造正式 `tts_provider.get_provider('edge', config={'pitch': value})`，4/4 非法 pitch 配置被拒绝。未联网、未运行合成。

离线 fixture 固定拷贝同一声音文件，故最终实测能证明 pitch 参数传递、校验、缓存隔离与 manifest 留存，不能据此证明“+2Hz”的实际音高听感或厂商在线合成质量。provider 的网络、凭据和构造逻辑没有在此 fixture 中实际运行，不把它们纳入本轮实测结论。

## 主控真实隔离实测证据复核

主控最终报告为 `src/app/tests/.cache/stage2/ui/210a47b4-e88a-4803-b493-315c7b58b1ff/sample-audition-report.json`。本 Agent 独立补读报告、三个 narration manifest、缓存目录和空白/最小窗口截图，确认：

- `passed:true`，5 组业务检查通过，Electron 退出码 0。窗口 `visible:false`、`audioMuted:true`；`errors`、`outsideWrites`、`blockedNetwork`、`taskIpc` 均为空。
- 空白任务仍无视频、标签、真实口播，界面已显示样例播放器；样例 artifact 为 62400 samples。原始样例与 `pitchHz:2` 样例的 manifest 均为固定“这是我的声音。”，key 分离。
- 实际文案“这是实际任务口播，不要用于上方声音示例。”只在后续本段准备生成的第三份 manifest 中出现。独听音乐没有额外生成语音；报告与 UI 测试断言对应缓存复用计数。
- 真实混音报告为 `voice_volume:0.5`、`bgm_volume:0.25`、`sample_count:62400`、有效淡出 1.3 秒，混音 SHA-256 为 `e76138d5005ca004f071c253bdc5752b91ff1e02299e73c0ebdfe1208e524a25`。
- +3Hz 慢样例取消检查通过；最终 narration-cache 仅保留三份已提交内容目录，无 `.prepare-` 残留。840×650 截图保留同步试听入口及阶段实际口播；未发现本轮新增明显布局问题。

增量复审与证据复核后维持“通过、无 P1/P2”的结论。主控另报 Node 28/28 回归与构建通过；该两项为主控执行，本 Agent 不将其列为自己重跑的测试。
