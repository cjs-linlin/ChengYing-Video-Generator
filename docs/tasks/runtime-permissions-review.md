# 本机运行时权限修复增量独立审查

- 日期：2026-12-01；任务类型：L2 Bug 修复；审查者：`/root/runtime_permissions_review`，未参与业务实现。
- 分支：`feat/stage1-render-core`；HEAD：`bb9967cb2e916f5eaf68af635ca2de591cdbfb8f`。审查对象为该分支的当前未提交工作树，HEAD 本身不包含本次修复。
- 输入：项目与工作空间规则、`runtime-permissions-brief.md`、`stage1-review.md`，以及软件开发技能的代码审查规则。
- 范围：`desktop/core/runtime-locator.cjs` 的 Electron/Python 本地覆盖、`desktop/start.cjs`、`package.json` 的 start 命令、`tests/runtime-runner.test.cjs` 的新增配置用例。阶段 1 其他业务成果沿用已有独立审查，不在此重审。
- 结论：**本次代码增量独立审查通过，没有发现需修复的确证缺陷。** 该结论不等同于原故障任务、文档目录真实媒体输出或 GUI 验收通过；文档目录的隔离实媒验证由主控另行记录。

## 运行时配置审查

- Python 定位顺序为显式 options、`STUDIO_PYTHON_PATH`、本地配置、原 `.venv/Scripts/python.exe`；依赖目录采用同样的显式覆盖顺序，校验为存在的绝对目录后前置到 `PYTHONPATH`，并保留原 `PYTHONPATH`。未改动冻结后台的资源定位与 action 前缀。
- Electron 同样通过定位器处理本地路径，原 `ELECTRON_OVERRIDE_DIST_PATH` 也保留支持；绝对路径与文件存在性校验在启动前执行。当前本机配置使用缓存目录下标准名称 `electron.exe`，与已安装 Electron 模块的 `path.txt` 一致。
- 当前本地配置指向现有用户 Python312、原 venv 的 `Lib/site-packages`、应用私有缓存中的 Electron/FFmpeg/ffprobe。`git check-ignore src/app/runtime.local.json` 确认配置被忽略。没有将本机路径写入被审查的业务文件。
- 本次代码没有 ACL/完整性标签修改、管理员业务启动、下载或依赖安装逻辑。运行时路径配置只选择已有文件；实际文件来源和完整性级别的取证以主控故障记录为准。

## 桌面启动链路审查

- `npm start` 改为 Node 入口，入口将定位器返回的 Electron 目录赋给 `ELECTRON_OVERRIDE_DIST_PATH`，再调用原 `electron/cli.js`；没有新增另一套进程、退出或信号管理实现。
- 实读本机 `node_modules/electron/cli.js` 与 `index.js`：原 CLI 从覆盖目录解析 Electron，透传 `process.argv.slice(2)`，继续负责退出码及终止信号处理。
- 独立无 GUI 探针拦截 `child_process.spawn` 后执行真实 `desktop/start.cjs`，断言其选中的路径等于当前本地配置的缓存 Electron 41.10.7 路径；`.`、普通参数及中文空格参数原样透传，`stdio` 仍为 `inherit`，`ELECTRON_RUN_AS_NODE` 已清除。探针没有实际启动 Electron，因此不作为窗口启动成功证据。

## 独立执行的检查

在工程目录 `src/app/` 执行：

| 检查 | 实际结果 |
| --- | --- |
| `node --test --test-name-pattern '工具和开发\|PATH/本地\|语音/字体\|本地配置' tests/runtime-runner.test.cjs` | 4/4 通过，涵盖本地 Python/Electron 与依赖目录覆盖、非法覆盖、原工具定位及冻结后台契约。 |
| 上述拦截 spawn 的 Node 启动探针 | 通过；无 GUI、无网络、无业务后台启动。 |
| `node --test tests/runtime-runner.test.cjs` | 10/10 通过，耗时约 16.6 秒；含 UTF-8、启动错误、非零退出、启动前/运行中取消、超时、父进程提前退出、taskkill 失败回退。受控执行权限用于临时目录中的有限子进程与自有 Job 清理，没有管理员业务启动。 |
| `git diff --check` | 通过；Git 仅提示既有文件后续可能作 CRLF 转换。未跟踪新增文件另经实际 Node 执行解析。 |
| `git check-ignore src/app/runtime.local.json` | 命中忽略规则。 |

新配置用例主要验证路径选择和环境传递，不证明真实 Python 依赖导入、运行完整性级别或 Documents 写入。完整 runner 回归使用隔离临时文件，也不能替代原故障目录边界验证。

## 版本锚点

实际检查时的 SHA-256：

| 文件（相对 `src/app/`） | SHA-256 |
| --- | --- |
| `desktop/core/runtime-locator.cjs` | `22F5414DDA50322930494D2AC0359E7B887ED2FB9CEEC91917D73CA951E3479B` |
| `desktop/start.cjs` | `786720DDE14992721FB730FAC40AD0F6BB18133A57247EFF12EAB7E93E16464B` |
| `package.json` | `BBDE48D60F2C479153F6D1A01FCA2E457D6AB53699FAA7D09E7A4F038E078366` |
| `tests/runtime-runner.test.cjs` | `F190C09E7FA9A76AA74242460B0ECB6ED0FF8CD97148AD690223852BDFDE19FD` |

`backend-runner.cjs`（`46AB10539D077FA1BD2CB55E69D284E291AE32FB51A44570589D84B831EC1451`）及 `run-owned-backend.ps1`（`AEF965C4EB98539168D1AE5115F3F70329A853484EF799D657FF93675490DAAD`）与阶段 1 已通过的独立审查版本相同。

## 未验证范围与复审边界

- 本审查者没有执行 Documents 隔离实媒、真实 Edge 联网配音、GUI 控制、原失败任务重跑、真实素材变更或打包安装验收；主控的实际执行结果须单独记录，不能归入本审查者重跑证据。
- 当前本机成功不能推广为其他电脑或其他安全策略下的目录写入保证；本次修复也没有改变目录自身的安全策略。
- 后续若修改上述业务文件的运行时选择、环境构造或 CLI 委托契约，应复审受影响增量。仅补充故障验证证据不要求重新审查未变的代码。
- 本审查者仅新增本报告，未改动业务源码、既有测试、共享技能、真实素材或用户任务。
