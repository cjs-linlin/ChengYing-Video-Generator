param(
    [Parameter(Mandatory=$true)][string]$BuildToolsPath,
    [Parameter(Mandatory=$true)][string]$FFmpegLicensePath,
    [string]$OutputRoot,
    [switch]$Preflight
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$buildArgs = @('scripts/build-acceptance.cjs', '--tools', $BuildToolsPath, '--ffmpeg-license', $FFmpegLicensePath)
if ($OutputRoot) { $buildArgs += @('--output-root', $OutputRoot) }
if ($Preflight) { $buildArgs += '--preflight' }
& node.exe @buildArgs
if ($LASTEXITCODE -ne 0) { throw '隔离打包失败，请查看终端提示和输出目录日志。' }
