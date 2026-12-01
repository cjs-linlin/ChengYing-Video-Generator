$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (!(Test-Path -LiteralPath $python)) { throw '缺少项目 Python 环境，请先按照 README 配置。' }
& $python -m PyInstaller --version | Out-Null
if ($LASTEXITCODE -ne 0) { throw '缺少 PyInstaller，请安装项目打包依赖。' }
$ffmpeg = (Get-Command ffmpeg.exe -ErrorAction Stop).Source
$ffprobe = (Get-Command ffprobe.exe -ErrorAction Stop).Source
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw '前端构建失败。' }
& $python -m PyInstaller --noconfirm --onedir --name studio-backend --distpath output\packaging\backend --workpath output\packaging\pyinstaller-work --specpath output\packaging --collect-all edge_tts backend_entry.py
if ($LASTEXITCODE -ne 0) { throw '后台打包失败。' }
$bin = Join-Path $PSScriptRoot 'output\packaging\ffmpeg'
New-Item -ItemType Directory -Force -Path $bin | Out-Null
Copy-Item -LiteralPath $ffmpeg -Destination (Join-Path $bin 'ffmpeg.exe') -Force
Copy-Item -LiteralPath $ffprobe -Destination (Join-Path $bin 'ffprobe.exe') -Force
$license = Join-Path (Split-Path (Split-Path $ffmpeg)) 'LICENSE'
if (!(Test-Path -LiteralPath $license)) { throw '未找到 FFmpeg 许可证文件，请先确认 FFmpeg 安装来源。' }
Copy-Item -LiteralPath $license -Destination (Join-Path $bin 'LICENSE') -Force
& .\node_modules\.bin\electron-builder.cmd --win --dir --config electron-builder.yml
if ($LASTEXITCODE -ne 0) { throw '桌面应用打包失败。' }
Write-Host '打包完成：output\packaged-app-utf8-ratio\win-unpacked'
