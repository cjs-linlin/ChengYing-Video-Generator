# 阶段6 Python媒体实现与自检

日期：2026-12-02。基线：`3cf1e2a`；分支：`feat/ui-stage6-audio-transitions`。本记录为媒体开发者的实现、自检及实测证据，不代替独立审查、独立测试或用户验收。

## 实现范围

- `src/app/multistage_media.py`：严格分离旧plan1/30fps与新plan2；增加互斥`--audio-plan`、`--boundary-plan`。新生产计划独立重算实际尺寸、累计采样/帧边界及转场窗。生产入口拒绝预览像素；边界入口只接受固定短边360表。音频计划独立校验，不需要视频、fps或宽高。
- `stage6_audio.py`：完整拼接原PCM为`voice.wav`；配音增益、BGM旧speed/循环/增益/全稿末淡出；`amix normalize=0`；共同`alimiter limit=.95 level=false latency=true`；精确N样本`mix.wav`。试听先同路径完整混音再逐样本复制窗口，正式成片只消费mix.wav并编码一次AAC。
- `stage6_transitions.py`：普通片段与逐边界video-only xfade小片连续覆盖`[0,T)`。每块独立probe实际帧数。转场两侧用冻结首/尾帧补偿，不变速/截短/交叠口播。局部preview只编码相交chunk需要的core范围，保持全局取样相位。五动效映射沿冻结合同。
- 字幕与贴字底框仍调用已验证的`media_prototype.write_subtitle_assets`，未修改该helper。标签移到全部转场之后；360预览依据生产参考尺寸等比绘制。最终叠加前以`settb=1/F,setpts=N`重建整数帧钟，规避MP4 concat微秒余量使标签晚一帧的问题。边界字幕/蒙版使用全局PTS，最后恢复局部PTS。
- CLI stdout只输出JSON；阶段进度写stderr。report2含真实尺寸/两种帧率/time_base、解码帧数/音频终点/样本数、逐chunk实测预算、转场事实、mix版本/摘要/增益及实际淡出。无BGM的bgm_volume=0，speed/fade=null；有BGM淡出为`min(requestFade,N/48000)`。

## 共用混音检查

命令：`python -m unittest discover -s tests -p test_stage6_audio.py -v`，6项通过。证据：`src/app/tests/.cache/stage6/3c0dc988-f5fd-4e92-9f42-592c4f9eb031/`。

验证voice/music/mix、无完整口播的track-preview、0/.5/1配音增益、无BGM、独立窗口、旧speed .5/1.5/2/4、fade 0/1.5/5、无效参数。48001样本脉冲位于0/1/100/23999/24000/47999/48000，低幅0.5增益16000→8000且全部位置精确不变，最后样本保留。真正超满幅相加用例也通过.95峰值限制和末样本检查。全稿试听与正式共用混音文件摘要相等；窗口PCM为全稿对应样本的精确副本。

## 输出规格检查

命令：`python tests/stage6_media_evidence.py --matrix --transitions`。其中前30个`output-*`case是5画幅×3档位×30/60fps的真实生产成片，均带标签、字幕、贴字蒙版，逐帧解码PTS及实际W/H/r/avg帧率全部通过。

证据：`src/app/tests/.cache/stage6/5155625d-37cf-4136-a422-0753340a8904/evidence.json`。本次全30组均已实测，可开放全表；其早期多段case只作帧/音频初验，最终标签和全局相位证据采用下一节的最终版本。

同根`largest-four-stages-4k60`为2160×3840/60fps四段、三边界25帧，真实完成耗时21.75秒。该短片证明规格与多段执行能力，不代表长片实时速度。

## 连续转场和全局相位检查

最终命令：`python tests/stage6_media_evidence.py --transitions`。最终证据：`src/app/tests/.cache/stage6/59d40d47-0a6b-4c04-8393-de2546f3fad6/evidence.json`，18个case完成。

- 五种动效分别做4段/3连续边界，各30/60fps；每一普通chunk/转场chunk的实际帧数与预算相等，最终50/100帧。
- 6段混合fade→slideleft→slideup→zoomin→wipeleft；长段与1601样本极短段两个版本，各30/60fps；长版174/347帧、短版149/297帧。含非整帧样本、非0源入点、横竖混源及12/24/25/29.97/60/VFR输入。实际转场退化保留TOO_SHORT原因。
- 每个plain区间首/中/末的实测颜色对应阶段；各阶段首/中/尾AAC脉冲定位最大误差6样本；所有尾差均小于一输出帧。全稿原PCM样本不变。
- 每个边界B−1/B用实际像素识别标签编号，首尾也检查；标签准确硬切，未随画面混动。末字幕补实际白字像素检查。追加测量见同根`inspection-final.json`。
- 四个全局边界preview与正式完整mix SHA相等；窗口PCM精确等于完整混音对应样本。最终独立30/60边界相位补验证：`8331cce9-abd2-4526-8eb3-a80bba45a730/boundary-integer-clock.json`及`label-subtitle-phase.json`。
- 可视证据：`93627d05-2e45-41c3-819e-135a9c3f88e0/four-three-fade-30/boundary-contact.png`，已实际查看三边界前后标签与字幕的固定位置。
- none/fade/none混接及VFR补例：`af27c8b7-776b-43f9-815a-df5f46e389c6/vfr-none-evidence.json`。VFR源帧间距约.03448/.06897秒，非仅修改标称fps。

端点实验：`7c4737d6-e1be-4fb4-9fd1-77a9b546a0fc/endpoints.json`对d=2/3/4/9/15/30、30/60测试。局部offset=0执行器不需要旧长链PoC的额外EOF克隆帧，最终实现未加该额外帧；每次小片仍独立核验严格d帧。

## 取消与资源检查

命令：`python tests/stage6_cancel_evidence.py`，Windows自有隔离后台进程，不操作桌面。最终证据：`src/app/tests/.cache/stage6/ce882d3a-3041-4b93-a1f2-546a9179c364/cancellation.json`。

4段各480001样本的2160×3840/60fps计划，在core编码实际开始后取消。采样记录峰值进程树working set约821.24MiB；整树取消0.547秒；存活子进程0；无完成report。取消只定位本脚本自有backend PID及子进程，不触及其他任务。

受限Windows环境内，原有asyncio Provider回归或进程树taskkill可能挂起/无法完整退出，须整条工具命令`require_escalated`运行。失败的自有测试进程已核实并结束；最终上述取消与旧回归均在完整可运行环境通过。此为本机测试环境限制，未更改产品权限策略。

## 旧合同与输入校验回归

- `python -m unittest discover -s tests -p test_stage6_plan.py -v`：3项通过，含1–4帧短段、30/60、全chunk连续覆盖、preview标签逐边界像素、非法版本/伪造窗口与生产/preview尺寸互相拒绝。
- `python -m unittest discover -s tests -p 'test_stage5_m*.py' -v`：8项通过，含旧plan1三段PCM/帧/尾差、真实video stream时长、manifest篡改、旧BGM speed、贴字蒙版/字体/透明图片及pause不残留底框。
- `python -m unittest discover -s tests -p test_music_fade.py -v`：1项通过，stage-media和旧单段media的BGM淡出不改变口播尾音。
- `python -m py_compile multistage_media.py stage6_audio.py stage6_transitions.py`及本次媒体文件`git diff --check`通过。旧0.2/0.25秒宽松尾差未恢复，仍按实际fps的一帧覆盖限制。

## 边界与交接

所有新增测试只写`tests/.cache/stage6/<UUID>`及原回归自有UUID目录；不联网、不调用真实/付费Provider、不读写人工profile，不提交/合并/push。没有新增第三方依赖。新增helper由multistage_media静态import；主控补核：仓库有`src/app/打包本地应用.ps1`，从`backend_entry.py`静态import进入PyInstaller；`multistage_media.py`对两个新helper的静态import可被同链分析。electron-builder引用该脚本预生成的backend目录；本轮未执行冻结/覆盖产物，阶段7仍须核验实际冻结包包含两模块。runtime/dispatcher路由不变。

本阶段尚未交付，mixVersion/renderVersion可保持1。所有本角色真实渲染调用均使用新UUID输出目录，未使用Node preview-service缓存，因此标签帧钟修复前的旧自测产物不会被最终证据复用。最终全动效59d40d47及8331cce9边界验证都是帧钟修复后新目录；后处理`inspection-final.json`对最终18case独立重解码并通过。主控的最终人工验收profile应继续采用未包含阶段6旧preview-cache的新隔离profile；无需触碰真实人工profile或清除既有任务。

本角色纯媒体层，窗口控制、底部留白、卡片等高、表单对齐、冗余说明、列表图标分页六项UI日志均不适用，交由UI实施者和独立UI测试填写。波形/像素/时钟验证不等于人耳听过扬声器。阶段6整体仍须独立审查、独立测试和用户验收。
