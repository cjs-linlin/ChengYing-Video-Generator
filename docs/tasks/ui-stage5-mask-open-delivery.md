# 阶段5复核四项修复交付

2026-12-02，当前分支 `feat/ui-stage5-production`。本轮未提交、未合并、未推送，`main/HEAD` 仍为 `6314424`；阶段6尚未启动，等待用户复核。

## 实际改动

1. **字幕底框**：改为包裹文字的圆角底框，设计坐标为384高、padding 6/12、radius 6，长句换行。透明度只作用于底框。逐条真实字幕生成ASS文字与同位置圆角背景，间隙保持透明；前端四处预览统一用同一几何合同。旧null/gradient样式兼容读取，历史成片不重绘。
2. **桌面窗口**：清除应用菜单与窗口菜单、隐藏菜单栏，保留原生窗口控制。太阳ICO包含16/24/32/48/64/128/256七尺寸，与V12侧栏配色一致。打包配置启用图标资源编辑；本轮只刷新运行桌面，没有重新发布/覆盖正式安装包。
3. **封面蒙版**：无、底部深色渐变、暗角、全屏选色、背景图片五模式；新默认为深色渐变、黑色、50%。颜色与不透明度贯通预览、模板、任务快照及Pillow。旧white/custom和缺少颜色字段的模板可读，读取不改历史字节。下拉浮层teleport至body、使用统一层级。
4. **首页查看**：眼睛立即用列表元数据切到预览，再读取主记录/已有平台数据与产物路径。查看不会恢复编辑素材、探测视频、重绘封面或传递字体/图片大字节。视频走本地Range协议、`preload="metadata"`。继续编辑与编辑封面才恢复编辑会话，未生成封面的平台也可直接编辑。

独立复测还发现并修正两处假“未保存”提示：恢复平台样式后才记录干净配置；旧封面缺省黑色与显式黑色按等价值比较，不写回旧记录。

## 验证与证据

- Node全量153/153，无跳过；最后两处假dirty新增回归通过，最终App专项15/15（覆盖全量中的原13项及新增2项，勿重复累加）。见 [全量日志](evidence/ui-stage5-mask-open/node-suite.tap)、[最终App日志](evidence/ui-stage5-mask-open/app-draft-final.tap)。
- 字幕Python16项、JS helper2项、前端/Python几何8组通过；含微软雅黑/黑体/宋体、短句/长句/双行、字面反斜杠与花括号、图片alpha、0/100透明度、横纵比例和小数像素。真实成片59376 PCM样本、38帧，尾差0.0296667秒（小于一帧），配音逐样本一致，无渲染期配音请求。见 [真实媒体](evidence/ui-stage5-mask-open/subtitle/verification.json)、[ASS边界](evidence/ui-stage5-mask-open/subtitle/ass-verification.json)、[预览几何](evidence/ui-stage5-mask-open/subtitle/preview-geometry.json)。
- 封面相关Node58项、Python23项通过（包含上述全量覆盖，不另计总数），五模式真实生成1080×1440 JPG，并检查选色/透明度、图像alpha、字体/IP及旧快照。见 [封面验证](evidence/ui-stage5-mask-open/cover-modes/summary.json)。
- 最终构建隐藏Electron专项5组通过。三次眼睛元数据IPC约10.6–50.6ms、约2KB，首次任务预览绘制约622–759ms；后台与工具调用增量均为0，无二进制或Data URL。实测下拉五选项位于滑块之上；不是只检查CSS数值。见 [实际桌面报告](evidence/ui-stage5-mask-open/ui-report.json)。性能数值为本机隔离用例，不外推到断开的归档磁盘。
- 独立源码审查与独立桌面补充记录分别见 [review](ui-stage5-mask-open-review.md)、[test](ui-stage5-mask-open-test.md)，各自区分亲自执行与采信证据。
- 独立桌面最终构建7项通过：元数据查看、显式继续/封面编辑、两处假dirty、纯色#336699与图片64%蒙版真实预览及保存重开、菜单/图标与隔离断言。其余三种蒙版在较早构建已通过，报告明确没有冒充最终构建重跑；额外配音/阶段菜单专项未完成，不列为本轮新增实测。最终隐藏实例正常退出，渲染错误和越界写入均为0。见 [独立实际报告](evidence/ui-stage5-mask-open/ui-independent-report.json)。
- `npm run build`成功（现有大chunk提示保留），`git diff --check`通过。最终资源 `index-CznBgV5L.js` / `index-BbylA2y-.css`，散列见 [本轮文件清单](ui-stage5-mask-open-files.json)。

## 隔离验收桌面

正式 `desktop/main.cjs`、生产dist、真实本地后台。窗口保持打开，PID **11532**，终端会话 **66549**，标题“短视频工作台｜隔离验收 · 阶段1–5”。沿用profile `a70c744f-d096-43bc-98dc-1ba93c26ba96`，没有重建已删除样例。

刷新前后9份任务主记录、素材库JSON及设置散列完全一致；用户主动删除的两条阶段5样例仍不存在。见 [数据保留](evidence/ui-stage5-mask-open/manual-preservation.json)、[窗口状态](evidence/ui-stage5-mask-open/visible-desktop.json)。仅对本任务拥有的窗口读取GetMenu与WM_GETICON：原生菜单为空，实际小/大窗口图标分别为16/32像素太阳图；未激活、切换或点击用户窗口。见 [原生窗口核验](evidence/ui-stage5-mask-open/native-window-shell.json)。

## 简短自检

- [x] 窗口控制保留，应用菜单移除，太阳图标生效。
- [x] 底部无新增死白，Toast不占位。
- [x] 同排卡片/分栏保持等高对齐。
- [x] 表单保持单列键值布局和控件右缘对齐。
- [x] 清除旧“全宽横带”错误说明，未增加冗余提示。
- [x] 首页与素材库列表组件保持统一。
