param([string]$FFmpegLicensePath)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$resolvedTools = & node.exe -e "const r = require('./desktop/core/runtime-locator.cjs').createRuntimeLocator({appRoot:process.cwd()}); process.stdout.write(JSON.stringify({ffmpeg:r.tool('ffmpeg'),ffprobe:r.tool('ffprobe')}));"
if ($LASTEXITCODE -ne 0) { throw '无法定位 FFmpeg/ffprobe，请检查 runtime.local.json 或 STUDIO_FFMPEG_PATH/STUDIO_FFPROBE_PATH。' }
$tools = $resolvedTools | ConvertFrom-Json
$ffmpeg = $tools.ffmpeg
$ffprobe = $tools.ffprobe
if ($FFmpegLicensePath) {
    $license = (Resolve-Path -LiteralPath $FFmpegLicensePath -ErrorAction Stop).Path
} else {
    $license = Join-Path (Split-Path (Split-Path $ffmpeg)) 'LICENSE'
}
if (!(Test-Path -LiteralPath $license -PathType Leaf)) { throw '未找到 FFmpeg 许可证文件，请用 -FFmpegLicensePath 指定该本地构建对应的许可证文件。' }
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (!(Test-Path -LiteralPath $python)) { throw '缺少项目 Python 环境，请先按照 README 配置。' }
& $python -m PyInstaller --version | Out-Null
if ($LASTEXITCODE -ne 0) { throw '缺少 PyInstaller，请安装项目打包依赖。' }
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw '前端构建失败。' }
& $python -m PyInstaller --noconfirm --onedir --name studio-backend --distpath output\packaging\backend --workpath output\packaging\pyinstaller-work --specpath output\packaging --collect-all edge_tts backend_entry.py
if ($LASTEXITCODE -ne 0) { throw '后台打包失败。' }
$bin = Join-Path $PSScriptRoot 'output\packaging\ffmpeg'
New-Item -ItemType Directory -Force -Path $bin | Out-Null
Copy-Item -LiteralPath $ffmpeg -Destination (Join-Path $bin 'ffmpeg.exe') -Force
Copy-Item -LiteralPath $ffprobe -Destination (Join-Path $bin 'ffprobe.exe') -Force
Copy-Item -LiteralPath $license -Destination (Join-Path $bin 'LICENSE') -Force
& .\node_modules\.bin\electron-builder.cmd --win --dir --config electron-builder.yml
if ($LASTEXITCODE -ne 0) { throw '桌面应用打包失败。' }
Write-Host '打包完成：output\packaged-app-utf8-ratio\win-unpacked'
