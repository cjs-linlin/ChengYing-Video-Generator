# 阶段7独立审查

日期：2026-12-03。审查角色：独立代码与打包审查，未参与产品实现，未控制用户桌面或浏览器，未修改产品、测试或真实数据。

最新有效入口：`C:/Users/陈俊森/AppData/Local/Temp/short-video-stage7-1580887d/启动验收.cmd`。下文的工作区首版、v2路径均保留作过程证据，已不作为当前人工验收入口。本轮主控发生一次无独立profile的误启动及正式素材库变更，详见“误启动与恢复只读复核”，不能将整个阶段表述为零真实数据触碰。

## 基线与范围

- 基线：`main` / `60ac3fca61ec5df89283e6db93d5e28111727b5a`；接续分支：`feat/ui-stage7-delivery`。范围依据 `ui-stage7-delivery.md`，仅本阶段待验收桌面包、配置隔离和交付核验。
- 实际读取工作区及项目 `AGENTS.md`、个人偏好、软件开发技能及独立审查规则、任务说明、实际差异和相关调用方。
- 审查对象：`desktop/main.cjs`、`desktop/core/profile-root.cjs`、中文 PowerShell 打包入口、`scripts/build-acceptance.cjs`、两个 notice 收集脚本、冻结后台与包目录。其他角色负责完整测试和运行报告。
- 用户本轮授权不包含阶段7提交/合并、push、正式包覆盖或新增产品端；本审查不执行这些操作。

## 初审结果与复审状态

| 问题 | 影响与优先级 | 实际证据 | 复审条件 | 当前状态 |
| --- | --- | --- | --- | --- |
| 独立配置未覆盖封面预览临时文件 | P1，违反所有验收数据与缓存独立的合同 | 初审 `desktop/main.cjs:405` 使用 `os.tmpdir()`；`configureProfile` 仅重定向 Electron 的 `temp`，不改变 Node 的环境来源 | 使用 `app.getPath('temp')`，并确认最终包包含相同修复 | 已修复，最终包逐字节复核通过 |
| 冻结依赖 notice 清单遗漏实际模块 | P1，交付所需的对应许可不完整 | 原固定清单遗漏 `aiohappyeyeballs`；冻结 `Analysis-00.toc` 还包含全局 Python 的 `charset_normalizer`、`psutil`、`yaml`、`threadpoolctl`。numpy 已自带 dist-info 许可，不属于原遗漏项 | 按冻结实际模块补齐原始许可，复核最终 `resources/notices` 与 backend 自带许可的合并覆盖 | 已补齐，最终20项及原文哈希复核通过 |
| 成功启动 GUI 后可能立即误报失败 | P1，一键入口的成功/失败反馈不可靠 | 原生成的 PS1 在直接 `& $program` 后立即用 `$LASTEXITCODE -ne 0` 判断；独立无窗口 winexe helper 在 Windows PowerShell 5.1 中复现 `lastExitCode:null`、`wouldReportFailure:true` | 明确等待本次进程并读取其 ExitCode，保留中文路径和失败日志；复查生成入口 | 已改Process对象等待；成功0与异常7独立复验通过 |
| 首次 Electron 打包尚未成功 | 交付检查阻断，属于构建环境问题 | 首包 `desktop-build.log` 显示 winCodeSign 解压 macOS dylib 的符号链接权限失败；目录中存在 EXE 不代表构建成功 | 构建正常结束、最终清单和启动入口生成，核对已编辑 EXE 图标及包内资源 | 第二轮构建完成；最终EXE自有图标资源验证通过 |
| 首页少量任务被拉成满高大卡片 | P2，违反少数据不拉伸的界面规则 | 原 `TaskHome.vue` 用任务数生成一条显式 `1fr` 行；旧 `795b3cda.../screenshots/stage7-failure.png` 中3卡占满主区 | 行数不依赖条目数，重建并核对最终dist，查看实际几何与截图 | 已修复，v2包及3卡运行截图复核通过 |

## 初审执行记录

以下保留初审过程；最终状态以“最终包复审”和“当前结论”为准。

- 独立执行 `node --test tests/profile-root.test.cjs`，普通无参启动不改路径、显式独立目录的13个目的地、重复/相对/磁盘根/链接目录拒绝共 **3/3 通过**。首次受沙箱 junction 权限影响的一项失败，按原测试在授权提升环境重跑通过；未改变程序绕过沙箱。
- PowerShell AST 解析中文打包入口通过；文件带 UTF-8 BOM。生成式启动脚本还需对最终文件复核，尚未执行真实启动入口。
- 独立启动行为证据：在私有 `tests/.cache/stage7-review-3251c5fd-b105-43e4-994a-2658797c6790` 中编译**无窗口**、只休眠1.5秒并以0退出的 GUI-subsystem C# helper；原样 PS1 调用模型在系统 Windows PowerShell `5.1.26100.9818` 输出 `{"milliseconds":749,"lastExitCode":null,"wouldReportFailure":true}`，证实不能按当前方式读取退出码。未启动产品或操作任何窗口。对应规则见 [PowerShell 官方进程说明](https://devblogs.microsoft.com/powershell/managing-processes-in-powershell/) 和 [Engine WG 的确认](https://github.com/PowerShell/PowerShell/issues/26455)。
- 从生产 `desktop/main.cjs` 与 `preload.cjs` 递归解析本地依赖：34个 CJS 文件可解析，仅依赖 Electron 与 Node 内置模块，无需随包保留前端 node_modules。开发专用 `desktop/start.cjs` 的 electron CLI 不属于生产入口依赖。
- `configureProfile` 在创建素材库、归档设置和服务实例前执行；无参数返回空值并保留原 `appData/short-video-desktop` 行为。隐藏模式必须同时给出绝对独立根，窗口隐藏、跳过任务栏并静音；普通窗口选项不受其影响。
- 独立根拒绝目录链中的 junction/符号链接/普通文件；设置 `appData`、`userData`、`sessionData`、临时目录、用户文件夹、日志、崩溃目录。默认归档从重定向后的 documents 派生，设置与素材库从重定向后的 userData 派生。
- 输出根必须全新且父路径不可含链接，旧输出目录存在时直接拒绝。构建使用 runtime locator、本地 Electron；新配置已设置 `npmRebuild:false`，构建工具缓存和冻结后台临时目录放在隔离输出中。没有删除旧包逻辑。
- 菜单源码仍同时执行 `Menu.setApplicationMenu(null)`、`win.removeMenu()` 与 `setMenuBarVisibility(false)`；窗口图标路径为自有 `.ico`，打包启用 EXE 图标编辑。运行菜单与最终 EXE 图标尚待包证据。
- 字体 manifest 包含5种字体、源版本、SHA-256、OFL 与版权文件；内置音乐包含原始3首说明及6首 V2 CC0 声明。最终包资源的逐字节核对尚待完成。
- 独立对照本机 runtime 的 FFmpeg / ffprobe 与本轮官方归档解压文件 SHA-256：分别为 `3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec`、`f0d36ecbbdd3bcfac3efa078c96c7271c2e68b3810595552ac3b7f17e9a65c52`，均完全一致。对应 LICENSE 为原始 GPLv3；实际 `-version` 日志为 Gyan 9.0.2 essentials，包含 `--enable-gpl --enable-version3`。来源文件和最终副本待核对。

## 首版包复审

复审目录：`D:/AI-Workspace/Temp/短视频验收-20261203-b1e0375f`。本节仅读取最终文件，不启动产品，不向该包写入配置或数据。

- 生产 `desktop` 与 `dist` 共69个文件与当前工作树逐字节一致；打包 `package.json` 保留 name/main/version/dependencies，正常去除开发脚本与 devDependencies。包内没有 `runtime.local.json`、secrets、`.venv`、测试文件或 node_modules。
- 最终 main SHA-256：`7912715ee5bcd293e9181875c407bc665481e4b5e15f2a4790df83eee51702a5`；profile-root SHA-256：`c3eb099a3481b7dc07342fa3e2935d6a4a778dd573cd9e1ea21f4cc2b2033ec5`。封面预览隔离修复已包含在此版本。
- 纯文件解析最终 EXE 的 PE 资源：只有1组 `RT_GROUP_ICON`、7张图像，每张图像内容都与自有 `video-studio.ico` 对应图像逐字节相同；EXE SHA-256：`ad525c32eac2c13e3ba994c564b023633f92f21b0de7e09489f037d3d1440976`。此检查直接证明 EXE 图标已编辑，无需由窗口截图猜测。
- 包内5款字体的字体/OFL/版权文件及6首V2音乐均匹配各自 manifest 哈希；旧3首音乐及来源说明也随69文件一致性检查核对。
- 最终 FFmpeg/ffprobe 与 build-manifest 哈希一致，LICENSE 哈希为 `8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903`，与官方归档原文一致；`SOURCE.txt`、`BUILD.txt`、`UPSTREAM-README.txt` 均存在。Electron 与 Chromium 原始许可保留。
- 冻结模块清单的全部实际 site-packages 根名已复扫；最终 Python notice 覆盖20项 distribution、42个原始 notice 文件，逐一与工具目录、项目依赖目录或实际 Python 来源的 dist-info 原文哈希核对一致，Python runtime 原始 LICENSE 也一致。
- 前端 notice 保留44个包的名称/版本/许可声明及43个原始 notice 文件，均与本地相同版本原文一致；`lodash-unified` 原始 npm 包自身只有 MIT 元数据声明，没有独立 LICENSE，本包如实保留声明，未伪造文本。这里仅核对交付证据，不作第三方许可法律保证。
- 修复后生成启动脚本使用 `ProcessStartInfo`、`WaitForExit()` 和本次对象的 `ExitCode`。独立 helper 回归使用中文、空格及 `&` 路径，成功0等待3317ms、参数完整且不生成错误日志；退出7正确写入“退出码：7”。最终 PS1 与本次已测脚本哈希完全相同，且有 UTF-8 BOM；CMD 使用65001代码页。
- 第二轮 builder 日志确认跳过依赖 rebuild、使用本地 Electron、保留 EXE 图标编辑；最终手测包只包含运行 package、启动入口、说明与相对路径 manifest，没有把构建工具和缓存带入交付目录。

## 首页少量卡片修复及v2包复审

本次修复后的工作区v2目录为 `D:/AI-Workspace/Temp/短视频验收-20261203-v2-26f54b1c`，当时取代首版 `b1e0375f`。后续运行位置问题使最终入口再次迁至系统用户Temp，见下一节；这两个工作区目录均保留作过程证据。

- 重新实际读取个人偏好后审查 `src/app/src/home/TaskHome.vue` 全部差异：仅移除按数量计算的 `rows` 和内联样式绑定；桌面采用两条 `minmax(210px,1fr)` 显式行，≤1100px断点采用两条 `minmax(224px,1fr)` 显式行并保留 auto 行。两行结构与素材库一致；任务数据、分页、事件、禁用条件和主题均未改变。
- 独立对照旧失败截图与新截图。新证据为 `src/app/tests/.cache/stage7/e689c172-e0eb-4b87-94c4-e42f3ce03f4a/ui-stage7-layout-report.json`，`passed:true`、退出0。有效视口1522×864，3卡高度全部332px，网格高680px、卡片顶部均为104px；分页底部840px，距视口底部24px。截图 `screenshots/stage7-three-task-home.png` 可见首行对齐、下方正常留空，无原先的满高大柱形态。绝对330px不属于需求合同，本次采用半网格几何判断。
- 该独立测试还实际检查840×650和150%缩放时编辑参数的局部滚动可达性；它们不等于“窄屏首页卡片”已实测。8卡同视口比较及窄屏首页几何当时尚未单独输出，不据此虚报；从源码可确认≤8项不会再改变两条显式行，窄屏保持自身网格 `overflow:auto`。
- v2的生产 `desktop`、`dist` 共69文件与当前工作树逐字节相同；包内 CSS 含新两行规则且已无 `--home-grid-rows`。最新入口资产为 `index-Ch7TCqXS.js`、`index-TQXyoZTg.css`。
- 对首版与v2逐字节核对，除dist外451个运行文件全部不变，两份启动脚本也完全相同，首版完成的菜单源码/自有图标/FFmpeg/许可/启动回归结论适用于v2。EXE仍为 `ad525c32eac2c13e3ba994c564b023633f92f21b0de7e09489f037d3d1440976`；冻结后台SHA-256为 `825e1d61da45e8fd593b2a4ae5b53271e641a59a3ac40d8b00d78ea049cf3638`。

本次UI复审六项日志：①窗口按钮/菜单/图标未改，二进制同版已核；②3任务常规卡高和分页位置有实际证据，窄屏首页未单独实测；③焦点/浮层样式未改；④列表结构与业务事件未改；⑤文案和主按钮未改；⑥新dist与独立包一致，实际隐藏窗口截图及几何证据已核，未操作用户桌面。

## 系统临时目录入口与运行证据复核

- **当前完整手测目录为 `C:/Users/陈俊森/AppData/Local/Temp/short-video-stage7-1580887d`。** 独立比较其 `package` 与工作区v2的文件名清单和全部456个文件SHA-256，全部相同；两个启动脚本也逐字节相同。EXE和冻结后台仍分别为本文记录的 `ad525c32...40976`、`825e1d61...f3638`，资源/图标/字体/许可既有结论适用。
- 主控记录工作区应用与原样Electron在进入main之前即以 `0x80000003` 退出。本审查仅读取 `icacls`：D盘v2的EXE带继承的 `Low Mandatory Level:(I)(NW)`，C盘副本无此Low标签；相同文件在C盘实际运行成功，支持运行位置环境差异。没有把二进制一致或构建完成直接当成D盘包能运行的证据，也没有修改ACL或要求关闭sandbox。
- 复查builder最新默认值：Windows采用 `path.join(os.homedir(),'AppData/Local/Temp')` 下的全新 `short-video-acceptance-<UUID>`；不从工作区或可能被重定向的TEMP变量派生。旧目录存在即拒绝和父路径链接检查仍保留。独立执行 `build({preflight:true,...})`，实际返回用户Temp下新UUID，确认目标不存在且未创建任何目录；没有启动Python、Electron或FFmpeg。
- 已实际读取独立测试的 `src/app/tests/.cache/stage7/356c2939-5b0a-4056-ad19-6f1662f4f7c1/ui-stage7-package-report.json`：`passed:true`，本次C盘EXE `app.isPackaged:true`；userData/documents/temp/sessionData/home均在显式独立profile下，菜单移除、窗口隐藏/静音，首页读取与metadata播放通过，退出0。
- C盘GUI报告明确复用 `415a4ef0-895d-4233-b76e-177a7e5f3a69` 的 `frozen-backend-only` 媒体证据。本审查独立对照两份backend-fingerprints，后台/FFmpeg/ffprobe三者全部相同；415a报告为真实冻结后台四段三转场30/60fps，156/312帧、249600个PCM样本、尾差0、中文封面和解码通过。356c没有重新生成媒体，不能写成在C盘GUI中又完成一次全链路生成。
- `ui-stage7-packaged.cjs` 的实际应用启动参数同时包含 `--studio-profile-root=...` 和 `--studio-headless`。后续应用/Electron探测必须保留这两项，不能再以无profile的 `--version` 作为无副作用探测。

## 误启动与恢复只读复核

主控在诊断时无独立profile调用C盘打包应用的 `--version`，打包应用继续正常初始化，短暂读取并写入正式profile，增加9条内置配置、两项迁移标记及6个音乐文件。主控已向用户披露，用户本轮明确批准移除本次新增项并保留音频备份；恢复由主控执行，本审查只读核对，不实施恢复或其他数据修改。缓存未回滚，不声称已恢复事故前全部磁盘状态。

恢复证据目录：`C:/Users/陈俊森/AppData/Local/Temp/short-video-stage7-1580887d/默认素材库恢复备份`，读取 `恢复清单.json`、`恢复结果.json`、`当前素材库.json`、`拟恢复素材库.json` 及当前正式 `material-library/library.json`，并独立断言：

- 操作前备份SHA-256为 `16a3fbd69faf640b29ac6a96934ee1a4170a9d43131caa21364c90325db9ad96`；当前正式文件及拟恢复文件都为 `5b3376e4a76025d0f5f6315c383984b9af5f5408ce2c000b46969874c81ab05d`，匹配恢复结果。
- 配置由25条变16条，恰好移除清单中9个ID，9条创建时间均为 `2026-12-03T06:38:10.192Z`。剩余16条配置的顺序及全部字段与操作前备份过滤后深度相等，当前没有残留这9条ID。
- 仅移除 `builtinContrastCoverV1`、`builtinMusicV2` 两项migration；保留migration内容全部相等。除configs/migrations外，所有顶层字段深度相等。这是相对本次操作前备份的恢复范围核对，不把它扩张为不存在的事故前完整快照证明。
- 清单6个WAV均在 `新增音乐保留` 中存在，各自SHA-256逐一匹配清单；原素材库music位置已移出，音频未丢弃。
- 当前正式素材库目录没有 `.library-lock` 残留。该检查没有读取或输出凭据，也没有修改正式文件。

恢复操作范围复核通过；误启动事故仍保留在最终记录中，不将其改写成“全程未触碰正式数据”。

## 当前结论

**代码、隔离逻辑、包内资源、系统Temp启动入口及授权恢复范围审查通过，无未关闭的本范围阻断项。** 初审发现均已修复并针对最终文件复查，C盘真实打包运行证据和同指纹冻结媒体证据已核对；人工桌面验收仍由用户完成。误启动及其恢复经过保留，本结论不表示整个阶段零真实数据触碰。

未执行用户桌面手动操作、真实外部 TTS/付费服务、签名或跨机器验证；这些不能写为已通过。未提交/合并阶段7、push或覆盖正式包。
