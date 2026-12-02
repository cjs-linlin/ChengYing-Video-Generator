param([Parameter(Mandatory=$true)][int]$OwnedPid, [Parameter(Mandatory=$true)][string]$ProfileId, [Parameter(Mandatory=$true)][string]$EvidenceDirectory)
$ErrorActionPreference='Stop'
$processInfo=Get-CimInstance Win32_Process -Filter "ProcessId=$OwnedPid"
if(!$processInfo -or $processInfo.Name -ne 'electron.exe' -or $processInfo.CommandLine -notlike '*manual-stage1-4-entry.cjs*' -or $processInfo.CommandLine -notlike "*$ProfileId*"){throw 'Not this task owned isolation Electron; no window accessed.'}
$workspace=[IO.Path]::GetFullPath('D:\AI-Workspace\Projects\短视频工具\docs\tasks\evidence\ui-stage5-mask-open')
$destination=[IO.Path]::GetFullPath($EvidenceDirectory)
if($destination -ne $workspace){throw 'Unexpected output directory'}
New-Item -ItemType Directory -Path $destination -Force | Out-Null
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OwnedWindowRead {
  [DllImport("user32.dll")] public static extern IntPtr GetMenu(IntPtr hwnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr hwnd,uint msg,IntPtr w,IntPtr l,uint flags,uint timeout,out IntPtr result);
}
'@
$window=Get-Process -Id $OwnedPid
$hwnd=$window.MainWindowHandle
if($hwnd -eq [IntPtr]::Zero){throw 'Owned window has no native handle'}
$icons=@()
foreach($kind in @(0,1)){
 $handle=[IntPtr]::Zero
 $ok=[OwnedWindowRead]::SendMessageTimeout($hwnd,0x7f,[IntPtr]$kind,[IntPtr]::Zero,2,2000,[ref]$handle)
 if($ok -eq [IntPtr]::Zero -or $handle -eq [IntPtr]::Zero){throw "Owned icon $kind not returned"}
 $icon=[Drawing.Icon]::FromHandle($handle);$bitmap=$icon.ToBitmap()
 try {$file=Join-Path $destination "native-icon-$kind.png";$bitmap.Save($file,[Drawing.Imaging.ImageFormat]::Png);$icons+=@{kind=$kind;width=$bitmap.Width;height=$bitmap.Height;file=[IO.Path]::GetFileName($file)}} finally {$bitmap.Dispose();$icon.Dispose()}
}
$menu=[OwnedWindowRead]::GetMenu($hwnd)
if($menu -ne [IntPtr]::Zero){throw 'Native application menu still present'}
$result=@{pid=$OwnedPid;title=$window.MainWindowTitle;hwnd=$hwnd.ToInt64();nativeMenuAbsent=$true;icons=$icons;readOnlyMessages=@('WM_GETICON small','WM_GETICON big','GetMenu');windowActivated=$false}
$result | ConvertTo-Json -Depth 4 | Set-Content (Join-Path $destination 'native-window-shell.json') -Encoding utf8
$result | ConvertTo-Json -Depth 4
