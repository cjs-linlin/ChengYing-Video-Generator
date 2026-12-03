# 阶段6 Node核心开发与自检

2026-12-02。分支 `feat/ui-stage6-audio-transitions`，基线 `3cf1e2a`。本角色仅改Node纯核心、stage-session及对应测试；未改main/preload/Vue/Python、未提交/合并/push、未联网/TTS真实厂商、未接管桌面或使用真实验收profile。

## 已实施

- `project-model.cjs`同时严格读取project1/2，旧transition透传语义保留；`upgradeProject`仅供显式编辑恢复/生成升2。project2转场枚举、时长及未知字段严格校验，末段none。拆分新边界none，原出边界移至右新段，已覆盖测试。
- `timeline-plan.cjs`保留旧project1/timeline1的30fps；project2/timeline2允许30/60，累计样本nearest及末尾ceil不变。冻结半段预算、奇偶pre/post、短段TOO_SHORT/SHORT_STAGE_LIMIT逐边界保存。
- `output-spec.cjs`导出 `outputSpec`、`productionSettings`与固定五画幅/三档/30或60表，预览仅短边360派生表。生产设置平铺，新参数不进入配音key或五项模板。
- `task-service.cjs`显式升project2、新写schema3/timeline2、产MediaPlan2；报告2保留全部必要事实并核对实际WAV样本与SHA、尺寸/fps、逐段采样/帧、转场及尾差1/F。归档保存mix.wav。封面schema3按多阶段定位。
- `task-repository.cjs`schema2使用旧project1/timeline1/30fps严格重算，schema3使用新计划逐项重算；有效整数未来版本优先future/只读，坏类型与内部不一致corrupt，读取不改字节。
- `stage-session.cjs`sync保存完整后期签名；`previewSnapshot(request,owner)`只resolve/adopt现有配音，不prepare/TTS。返回裁决第6节内部shape；`isCurrent`/`sameSnapshot`复核owner/epoch及完整sync签名，原timeline异步末尾也有同签名终检。无源视频允许纯音频；music未齐可track-preview。
- `preview-plan.cjs`独立AudioPlan2，不要求原片/fps/尺寸；stage窗口保留完整全稿混音相位。BoundaryPlan2使用固定360表及全局帧/采样窗。audio cache key排除fps/转场/字幕/封面。
- `preview-service.cjs`提供冻结factory；send为 `(owner,event)`。同owner音频/视频互斥，替换/取消await旧runner退出；busy/epoch/request/snapshot反复终检，返回URL前再resolve并比较snapshotKey。授权路径由main闭包补入。独听音乐用受控runtime.tool('ffprobe')，样本数 `max(1,floor(min(10,duration/musicSpeed)*48000))`。缓存独立preview-cache、manifest/hash/WAV核验、原子提交、自有临时目录清理、32条/512MiB/7天回收及活跃URL保护。

## Node针对检查

最后运行：

```powershell
node --test tests/stage6-preview.test.cjs tests/stage6-core.test.cjs tests/stage5-task.test.cjs tests/stage5-model.test.cjs tests/stage5-narration.test.cjs tests/stage5-runtime.test.cjs tests/task-service.test.cjs tests/archive-stage4.test.cjs
```

43项：42通过，0失败，1项既有golden环境测试skip。新核心/预览/版本专项16/16通过，包括：

- 30/60累计量化、奇偶窗、1至4帧短段及各chunk帧预算覆盖全局；六模式/非法值/未知字段；全部30组输出数学映射。
- 拆分出边界语义；新设置不改TTS key；纯音频不要求原片；stage全局相位；固定360边界窗。
- 同epoch同revision内容变更仍拒绝迟到结果；新预览替代旧请求和跨epoch/busy取消等待runner退出；无TTS隐调用；缓存WAV篡改重建。
- music未配音时有界track-preview与旧1.5倍速；schema2旧记录读取字节不变；project/timeline/report未来整数只读与坏类型corrupt；保存转场篡改拒绝。

## 真实离线Node/Python/FFmpeg闭环

命令 `node tests/stage6-node-smoke.cjs`，整个exec使用已授权的Windows后台执行权限；仅自建隔离目录及受控Provider，无网络。

证据：`src/app/tests/.cache/stage6-node-smoke/68aa546d-49fc-4f1f-905f-1e809dc0e7df/verification.json`。

- 4段、3连续fade/slideleft/zoomin边界，1:1 / 1080p / 60fps；实际312帧、249600样本、尾差0。
- 真实AudioPlan2全稿混音、缓存重用、BoundaryPlan2局部360预览、MediaPlan2正式制作、schema3归档重开均通过。
- 全稿试听PCM与正式mix.wav数据逐字节相等。准备4次受控离线配音后，后续试听/边界/正式制作未增加Provider调用。
- 该smoke不是全部输出/五种动效/独立UI验收；这些由Python与独立tester矩阵覆盖。最后追加的缓存mix.wav SHA/样本终检已过Node针对测试，待独立真实媒体复测。

## 全量Node检查与已知障碍

尝试 `node --test`全部`.test.cjs/.test.mjs`，普通沙箱触发既有Windows后台执行挂起，未得到完整结算。已用CIM核对本次Node测试根PID2424及命令行后，只终止该测试树；用户既有验收桌面与其他Node进程未动。不能宣称全量通过。后续全量命令须整个exec使用require_escalated；不要普通沙箱运行所有含后台的旧集成测试。

独立重跑 `node --test tests/builtin-cover-fonts.test.cjs`：3项中1通过、2失败，均由`desktop/cover-fonts.cjs:26`抛“内置字体或许可文件校验失败，请恢复应用资源”。该文件及字体资产未被本角色修改；交root定位与处理，不能据本次针对通过忽略此失败。全量Node尚需独立tester在正确执行上下文重跑。

## 接口与剩余验收

main合入音乐/字幕授权文件后应组合 `snapshotKey=hash({stage:s.snapshotKey,assetHashes})`，包裹 `isCurrent`复核当前授权及文件事实，保留幂等release。service不接受renderer路径，也不调用TTS。

bgm报告采用实际事实：未启音乐volume=0/speed=null/fade=null；启用时fade=min(请求秒数,N/48000)。请求设置仍原样保存在settings。mix_sha256为整个mix.wav文件SHA。

待独立源码审查、真实媒体/全部开放输出/取消压力/UI实测。六项UI日志均不适用于本Node纯核心角色，不冒充视觉验收。阶段6仍待用户验收，不自动提交合并或进入阶段7。


主控最终补核：全量Node由独立tester在可运行环境结算180通过/1旧未来版本fixture失败；schema3本轮已为合法版本，将该future样本改为999后4项定向独立复验全部通过。start-job VM缺previewService的旧测试上下文已补齐并加启动失败/超时防挂及retire计数断言，未为测试放宽业务门禁。字体许可与COPYRIGHT的LF原始字节已按既有manifest SHA验证恢复，.gitattributes禁止换行转换，字体3/3通过。最终结论以ui-stage6-test.md为准，不把早期未结算/失败留作未处理事项。
