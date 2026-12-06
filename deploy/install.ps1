# 绕梁 · 无管理员安装脚本（NSIS 不可用时的替代方案）
$ErrorActionPreference = 'Stop'

$source = Split-Path -Parent $MyInvocation.MyCommand.Path
$appSource = Join-Path $source 'app'
if (-not (Test-Path (Join-Path $appSource '绕梁.exe'))) { $appSource = $source }

$target = Join-Path $env:LOCALAPPDATA 'Programs\RaoLiang'
$exe = Join-Path $target '绕梁.exe'

Write-Host '正在安装绕梁到：' $target

if (Get-Process -Name '绕梁' -ErrorAction SilentlyContinue) {
  Write-Host '检测到绕梁正在运行，请先退出（托盘右键 → 退出）'
  Read-Host '按回车继续，或 Ctrl+C 取消'
}

if (Test-Path $target) { Remove-Item $target -Recurse -Force -ErrorAction SilentlyContinue }
New-Item -ItemType Directory -Force -Path $target | Out-Null

$skip = @('安装.cmd', 'install.ps1', '卸载.ps1')
Get-ChildItem -LiteralPath $appSource -Force |
  Where-Object { $skip -notcontains $_.Name } |
  Copy-Item -Destination $target -Recurse -Force

# 快捷方式
$shell = New-Object -ComObject WScript.Shell
$shortcutPaths = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) '绕梁.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Programs')) '绕梁.lnk')
)
foreach ($path in $shortcutPaths) {
  $shortcut = $shell.CreateShortcut($path)
  $shortcut.TargetPath = $exe
  $shortcut.WorkingDirectory = $target
  $shortcut.IconLocation = $exe
  $shortcut.Description = '绕梁 · 文本转语音循环播放器'
  $shortcut.Save()
}

# 卸载脚本
$uninstallScript = @'
Remove-Item (Join-Path $env:LOCALAPPDATA 'Programs\RaoLiang') -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\绕梁' -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path ([Environment]::GetFolderPath('Desktop')) '绕梁.lnk') -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path ([Environment]::GetFolderPath('Programs')) '绕梁.lnk') -Force -ErrorAction SilentlyContinue
Write-Host '绕梁已卸载（历史音频仍保留在 %APPDATA%\绕梁）'
Start-Sleep -Seconds 1
'@
Set-Content -Path (Join-Path $target '卸载.ps1') -Value $uninstallScript -Encoding UTF8

# 控制面板里的卸载入口
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\绕梁'
New-Item -Path $key -Force | Out-Null
Set-ItemProperty $key DisplayName '绕梁'
Set-ItemProperty $key DisplayVersion '1.0.0'
Set-ItemProperty $key Publisher 'local'
Set-ItemProperty $key InstallLocation $target
Set-ItemProperty $key DisplayIcon $exe
Set-ItemProperty $key NoModify 1 -Type DWord
Set-ItemProperty $key NoRepair 1 -Type DWord
Set-ItemProperty $key UninstallString ('powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $target '卸载.ps1') + '"')

Write-Host ''
Write-Host '安装完成，正在启动绕梁…'
Start-Process -FilePath $exe -WorkingDirectory $target
