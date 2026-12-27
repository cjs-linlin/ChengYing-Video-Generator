# 成映跨平台开发交接

用户要求将当前进度提交、合并推送GitHub，并新建接续分支。当前A2是实施中检查点，不是已验收版本。正式安装包及用户数据未替换。

## 已完成
- A1已验收；字幕检查点76265ee，日志基准1853c10/ee9014a。
- A2实现：分段TTS快速缓存命中、受控PCM清单、WebAudio真实轨道+BGM、实时增益/淡出、Next立即切页后台补缺TTS、共享双视频及字幕标签预览。
- Vite构建通过，Node244/244、Python98/98通过。独立代码审查35项通过，五项接线竞态已修。
- 同A1受控诊断素材15/30/60秒，A2各三轮通过。Next切页中位42.2/48.8/57.4ms；工程同步试听图首PCM102.7/98.1/100.3ms；Next至发布图首PCM191.2/200.3/348.2ms。

## 未完成，接手优先
1. A2最终验收尚未通过，不进入A3。双滑块测试曾同步派发事件覆盖旧props：旧九轮aria值不能证明两路增益最终都生效。已改顺序等待105%/16%及真实GainNode探针，须检查round11是否完成，未完成则重跑。
2. 运行tests/a2-ui-compatibility.cjs，覆盖音乐空稿独听、连续停止、跨三边界seek、字幕标签及六种双video样式、boundary按钮。脚本已编写，尚未确认通过。
3. A1同图探针8/9轮完整通过，最后60秒第三轮发布成功但固定示例首PCM超时，需保留失败并补测。旧版固定示例与A2真实工程口播不同口径，禁止混成一项提速结论。
4. 实际运行a2-prepare-a1-snapshot.cjs验证可复现快照构建（新增junction复用现有依赖，未安装）；汇总最终A1/A2表。旧服务基线不等于图首音。
5. 最终当前代码可能只有测试脚本后续变更，必要时重跑相关回归。禁止把未完成检查点写为交付通过。

## 验证限制与位置
- 全部自有隐藏静音Electron；无物理扬声器/听感验收，无正式窗口操作。隐藏RAF偶发1Hz，音频时钟仍推进。
- 基准配音是受控测试Provider/PCM，不是本轮真实Edge网络耗时。缓存原始证据未推送。
- A2原始数据src/app/tests/.cache/stage7/a2-*；汇总tests/.cache/a2-runtime-summary.json；A1补测D:/AI-Workspace/.tmp-a2/a1-*。
- 本机原A1素材src/app/tests/.cache/a1-performance/cd9dda41-a92e-483d-b14d-2e73bdf05cd6。其他机器先按脚本说明重建fixture并设置STUDIO_A1_BASELINE_ROOT。
- A1探针仅测试harness启用STUDIO_UI_MEDIA_GRAPH_CORS=1，以解决自定义协议MediaElementAudioSource的CORS零输出；包含额外重载开销，不修改生产协议或webSecurity。
- 归档恢复的原片时长00:00/尺寸待解析在A1同样复现，未在A2扩范围修复。

## 后续顺序
A2验收后等待用户放行A3（硬件编码/编码轮次），再B（砍封面及平台选择、保留稿件归档），再C（共享标签PNG，300ms防抖）。每阶段汇报后停下。详见development-plan.md、fast-export-a2.md和fast-export-a2-review.md。不得覆盖用户数据或安装包。
