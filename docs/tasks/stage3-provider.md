# 阶段 3 Python Provider 实现交接

2026-12-01。作者自检记录；不替代主控安排的独立审查和独立操作测试。分支 `feat/template-bundles`，未提交、未联网调用真实 Edge，未安装依赖。

## 修改范围

- `src/app/tts_provider.py`：公共基类、能力声明、注册工厂、脱敏错误、共享试听文本；Edge 保持原合成、语速转换、中文音色列表和 100ns 时间事件。
- `src/app/voice_service.py`：可选 `--provider`，省略仍为 Edge；试听复用公共 `preview()`。
- `src/app/media_prototype.py`：可选 `--provider`，在输入文件解析、媒体探测和输出目录创建前精确选中 Provider；字幕仍由媒体层 `build_cues/to_srt` 生成。
- `src/app/tests/test_tts_provider.py`：旧行为回归与取消传播；新增 `test_provider_contract.py` 验证真实注册工厂、本地 PCM 音频及 FFmpeg MP4/SRT 输出。

没有修改 Node/Vue、连接密钥存储、其他测试、运行时配置、依赖、打包清单或阶段 2 baseline。

## 公共契约

```python
get_provider(name='edge', config=None, credentials=None) -> TtsProvider
register_provider(name, factory)  # factory(*, config, credentials) -> TtsProvider

ProviderCapabilities(
    synthesis=True, preview=True, voice_list=False, timings=False
)

class TtsProvider:
    id: str
    capabilities: ProviderCapabilities
    async def synthesize(self, text, voice, rate, output_path, need_timings=True): ...
    async def preview(self, voice, rate, output_path): ...
    async def list_voices(self): ...
    def require_capability(self, name): ...
```

`TtsProvider` 为抽象基类，合成方法必须实现。`preview()` 默认复用 `PREVIEW_TEXT`，经同一合成入口传入 `need_timings=False`。`list_voices()` 默认明确报不支持；支持音色列表的 Provider 返回原桌面形状 `[{id, gender, locale}]`。`ProviderCapabilities` 为不可变 dataclass，Edge 四项均支持。

`SynthesisResult(audio_path: Path, events: list[dict])` 保持原形状。时间事件使用 `WordBoundary/SentenceBoundary`、`text`、`offset`、`duration`，单位统一为 100ns。Provider 只返回音频与事件，不创建 SRT。媒体层请求字幕但缺少时间事件时，继续通过现有 `build_cues()` 明确失败；关闭字幕时允许空事件，且不会调用字幕构建。现有 duck-type 测试替身仍能经媒体入口工作。

注册 ID 限小写 ASCII `[a-z][a-z0-9_-]{0,63}`，不得覆盖既有注册。`edge` 为固定内置；`reserved` 和 `connection` 保留且禁止注册。注册只发生于进程内启动逻辑，无动态模块加载或新增 CLI 注册能力。工厂产物必须为匹配 ID、有效能力声明且支持合成的 `TtsProvider`，否则拒绝。

配置与凭据参数仅接受 `Mapping` 或 `None`，并按原对象以内存参数注入工厂；本期没有把密钥交给 Python 的调用路径。未增加 argv/env 密钥参数，不读写 `secrets.json`。Edge 不使用这些注入参数。

## 错误与兼容

- 未知、无效、预留 ID，以及无效参数或工厂失败：`ProviderUnavailable(ValueError)`，稳定 `code='PROVIDER_UNAVAILABLE'`，安全固定文案，不回显原始 ID、配置、凭据或工厂异常。`raise ... from None` 隐藏可能含凭据的工厂异常链。
- 可选能力不足：`ProviderCapabilityUnavailable(ValueError)`，稳定 `code='PROVIDER_CAPABILITY_UNAVAILABLE'`；不存在空列表/试听成功等假成功返回。
- 工厂只捕获普通 `Exception`；异步合成/试听未新增异常吞并或进程封装。取消仍向上传播并关闭音频文件。
- `get_provider()`、旧 `voice_service.py list/preview`、旧媒体命令不需改参数。显式 `--provider edge` 等价于旧默认行为；CLI 不接受配置、URL 或密钥。
- 试听 CLI 保留 Edge 音色格式校验与 0.75–1.5 倍语速；其他已注册 Provider 的音色 ID 允许非 Edge 格式。当前产品入口仍只允许 Edge 实际执行。

## 作者实测

使用 `runtime.local.json` 指定的正常权限 Python 和原 venv 模块路径；媒体测试同样使用其中 FFmpeg/FFprobe。受限沙箱中首次 Node 启动测试未返回输出，已停止该进程；改用正常权限 Python 后完成下列测试，未改权限和运行时配置。

1. 原 `test_tts_provider.py` 5 项在新接口和入口接好后通过。
2. 新 `test_provider_contract.py` 10 项通过，包含实际本地 WAV/MP4/SRT、注册工厂、公共试听、关闭字幕/缺时间信息、未知与预留拒绝、错误脱敏及可选能力拒绝。没有替换生产 `get_provider()` 来证明插拔。
3. `python -m unittest discover -s tests -p 'test_*.py' -v` 全部 37 项通过（24.991 秒），涵盖封面字体/透明度、运行时定位、字幕蒙版、五类既有字幕与配音行为。
4. 补充取消传播测试后定向重跑 `test_tts_provider.py`：6 项通过。仅增加测试与契约注释，无生产行为修改；当前总测试数量为 38。
5. 对本次文件执行 `git diff --check` 无空白错误；Git 提示沿用仓库现有 LF/CRLF 转换策略。

运行环境重现：在 `src/app` 用 PowerShell 读取 `runtime.local.json`，将 `pythonModulePath` 赋给 `PYTHONPATH`、`PYTHONUTF8=1`，将媒体工具路径赋给 `STUDIO_FFMPEG_PATH/STUDIO_FFPROBE_PATH`，再调用配置的 `pythonPath -m unittest ...`。临时媒体位于 `tests/.cache/stage3/provider` 下独立随机目录，测试结束自动清理。

## 待整合与边界

主控继续整合 Node 的 `--provider edge`、未接入前置拒绝、连接存储/IPC 与界面；作者文件交接后冻结，后续修复按主控分派。真实 Edge 网络、声音听感、真实第三方 HTTP/SDK、带凭据跨进程执行、完整冻结包不在本轮作者测试结论内。供应商方法的后续实际接入仍需实现音频/事件规范化并在适配器边界脱敏服务异常。
