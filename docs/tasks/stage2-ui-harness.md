# 阶段 2：隔离 Electron UI 驱动

日期：2026-12-01。角色：开发流程中的测试基础设施作者，不替代阶段 2/3 的独立测试。

## 入口与范围

新增文件：

- `src/app/tests/helpers/electron-ui-harness.cjs`：Node 父驱动与真实 Electron 子进程 bootstrap。
- `src/app/tests/fixtures/voice_backend.py`：只返回固定中文音色并复制本地合成音频的 CLI。
- `src/app/tests/ui-smoke.cjs`：显式运行的基线 smoke；名称不匹配 `*.test.cjs`，不加入默认 `node --test`。

没有修改生产 main/preload/Vue/CSS、现有测试、package.json 或依赖，没有重建 dist。运行测试时加载磁盘上已有的真实 `dist/index.html`、生产 preload、main 的 IPC、素材库与任务服务。测试运行前由主控负责构建目标版本，避免并发构建。

运行目录 `src/app`，命令：

```powershell
node --check tests/helpers/electron-ui-harness.cjs
node --check tests/ui-smoke.cjs
node tests/ui-smoke.cjs
```

受当前工作区 Low 标签影响，实际 smoke 通过 `exec_command` 的 `require_escalated` 使用已有 `runtime.local.json` 中的正常私有 Electron/FFmpeg/Python；没有以管理员运行产品、修改标签或使用 `--no-sandbox`。

## 隔离契约

- 由 Node `spawn` 创建自己的 Electron 进程，`windowsHide:true`。不附着到已有应用，不使用 CUA、桌面鼠标键盘或用户浏览器。
- 在 require 生产 main 前，将 `appData/documents/temp/userData/sessionData/crashDumps/logs` 与环境 `TEMP/TMP/TMPDIR` 定向到 `tests/.cache/stage2/ui/<uuid>`。main 再设置 `appData/short-video-desktop` 时仍留在隔离根中。
- 包装的 BrowserWindow 强制 `show:false, skipTaskbar:true`，屏蔽 show/focus；`webContents.setAudioMuted(true)`。DOM 中的媒体加载、播放仍可检测，系统不会输出测试声音。生产 `sandbox:true/contextIsolation:true/nodeIntegration:false` 保持原值。
- 本测试实例所有文件选择走受控队列；队列为空即取消，不显示系统对话框。只能选择/导出到隔离根。shell 记录调用并返回受控结果，不打开文件夹或外部链接。
- main 的 runtime factory 保持真实运行时定位；voice 替换为离线 fixture，media 复用已有 `offline_backend.py`。Python 设置 `PYTHONDONTWRITEBYTECODE=1`。平台封面/字体后端仍使用真实本地程序。
- 真实应用启动时读取旧项目歌曲目录的请求返回空 fixture 列表，避免读取该用户目录；内置素材仍走真实生产逻辑并写入隔离库。
- Chromium 远程 HTTP/HTTPS/WS/WSS 请求被拒绝并记入 audit；权限请求被拒绝，不展示权限 UI。
- Node 主进程的文件修改 API 带路径守卫，拒绝隔离根外写入并记录 `outsideWrites`；还验证最近已存在祖先的真实路径，避免符号链接越界。`assertIsolation` 核对应用目录、写入、窗口隐藏和静音。

这里的写入记录覆盖 Node 主进程与受控 voice fixture；Chromium 原生缓存依靠其显式重定向目录，真实 Python 媒体/封面后端依靠生产传入的隔离任务和临时目录，不宣称完成了操作系统全盘 I/O 审计。

## 驱动 API

```javascript
const { startElectronUiHarness } = require('./tests/helpers/electron-ui-harness.cjs');
const ui = await startElectronUiHarness({ width: 1300, height: 900 });
try {
  await ui.waitFor(() => document.querySelector('.app'));
  await ui.clickByText('素材库', { selector: 'aside button' });
  await ui.click('.library-tabs button', 1);
  await ui.setInput('.editor-fields input', '隔离配置');
  const result = await ui.evaluate(() => window.studio.libraryList());
  await ui.screenshot('library.png');
  await ui.assertIsolation();
} finally {
  const exit = await ui.close();
}
```

| API | 行为 |
| --- | --- |
| `startElectronUiHarness({width,height,startupMs,root})` | 默认新 UUID 隔离根；可传入既有 `tests/.cache/stage2/ui` 子目录验证重开持久化，复用本地 fixture。启动不构建生产代码。width/height 为窗口外尺寸，最小尺寸沿用生产约束。 |
| `root / fixtures / pid` | 隔离根、`source/music/voice` 合成媒体绝对路径、本驱动创建的 Electron PID。 |
| `evaluate(fn,...args)` / `evaluate(expression)` | 仅在该测试窗口 webContents 执行；函数经序列化，不能引用 Node 闭包。可调用真实 `window.studio` IPC、查询 DOM、测量边界与滚动尺寸。 |
| `waitFor(predicate,{timeoutMs,intervalMs,message})` | 轮询真实 DOM/异步状态，成功返回真值，超时抛错；默认 10 秒。 |
| `click(selector,index)` | 在匹配的可见节点中点击，不调用桌面输入 API；禁用控件报错。 |
| `clickByText(text,{selector,exact,index})` | 默认查找 button/role=button，匹配标准化文本，默认完全匹配。通过 selector 限定分区，避免同名按钮歧义。 |
| `setInput(selector,value,index)` | 调用原生 input/textarea/select value setter，并派发 input/change 事件，触发真实 Vue 绑定。 |
| `queueOpenDialog(...paths)` / `queueSaveDialog(path)` | 下一次真实选择 IPC 使用这些隔离文件/目录；默认空队列取消。需导入字体时先将允许的测试字体复制到 root 内。 |
| `screenshot('name.png',rect?)` | 等字体和两帧布局完成，capturePage 写入 root/screenshots，返回 file/bytes/width/height。名称仅 ASCII 字母、数字、下划线、连字符；尺寸是像素，可能受系统 DPR 影响。 |
| `resize(width,height)` | 设置测试窗口内容尺寸，可用于窄屏布局检查；窗口保持隐藏。 |
| `audit()` / `assertIsolation()` | 目录、窗口可见性/静音/renderer PID、受控写入、对话框、shell、后端调用与页面错误记录；后者校验关键隔离条件。 |
| `logs()` / `close()` / `exitResult` | 有限量 stdout/stderr；请求正常 app.quit 并等待本进程退出，超时只处置本驱动拥有的 PID；返回退出码，是否强制终止可用于断言。 |

所有临时数据位于已被现有 `.gitignore` 忽略的 `.cache/` 中。此驱动保留证据，默认不删除；不得对未验证的计算路径执行递归清理。

## 实际基线结果

首次实测 `node tests/ui-smoke.cjs` 退出码 0。Electron PID 1136、renderer PID 9124 已通过 `Get-Process -Id 1136,9124 -ErrorAction SilentlyContinue` 核查均退出，正常关闭，未强制结束。

证据根：`src/app/tests/.cache/stage2/ui/0bf5a05d-55d0-4a60-bd06-5480c46d2b79/`。

- `smoke-report.json`：完整断言、应用路径、写入、后端与进程报告。
- `screenshots/baseline-create.png`：1929×1296、1,174,228 bytes；已用 `view_image` 实际查看，创建页文字、素材区、配置卡、预览区及底部参数对齐可见，没有空白渲染。
- `screenshots/baseline-library.png`：1929×1296、1,277,149 bytes。
- 空白隔离任务列表、真实 preload IPC、固定中文音色列表均通过。
- 创建页 → 素材库 → 字幕/音乐/封面/图片/配音五类真实 DOM 切换通过。
- 新建配音、输入配置名称、点击试听，真实 audio `readyState>=2`、duration>0、paused=false；窗口 audioMuted=true。
- 单个真实隐藏窗口；应用路径全在隔离根，Node 写入越界 0，外部网络请求 0，页面错误 0，未显示对话框，未调用 shell。

最终复测同命令退出码 0：证据根 `src/app/tests/.cache/stage2/ui/46423cd8-32cb-428e-90e5-9ed7f23b1ef7/`，Electron PID 30404、renderer PID 33716 均正常退出并经进程查询确认。更早网络拦截、权限拒绝以及水平溢出断言通过：CSS viewport 1286×864、DPR 1.5，document scrollWidth/clientWidth 均为 1286。创建页最终截图 1,174,012 bytes；素材库截图 1,277,149 bytes，均为 1929×1296。最终素材库截图也通过 `view_image` 实看，分区、四张内置卡和操作按钮对齐可见。

阶段 2 模板场景、阶段 3 连接配置场景、完整视频合成、模板重开持久化、导入导出和窄屏布局尚未由本基线验证，交给相应主控与独立测试角色继续补齐。
