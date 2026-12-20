# Build the single-file launcher exe (C# WinForms + embedded payload.zip).
#
#   .\scripts\build-launcher.ps1 -Version 1.4.0 -ZipPath release\RaoLiang-1.4.0-x64.zip -OutExe release\绕梁-1.4.0-单文件版.exe
#
# The exe embeds the zip as a resource; on first run it expands to
# %LOCALAPPDATA%\RaoLiang\app and starts 绕梁.exe. Later runs start directly.
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [Parameter(Mandatory = $true)][string]$ZipPath,
  [Parameter(Mandatory = $true)][string]$OutExe
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) { throw "找不到 csc.exe: $csc" }

$src = [IO.File]::ReadAllText((Join-Path $root 'launcher\Program.cs'), [Text.Encoding]::UTF8)
$src = $src.Replace('__VERSION__', $Version)

$tempDir = Join-Path ([IO.Path]::GetTempPath()) ("raoliang-launcher-" + $Version)
New-Item -ItemType Directory -Force -Path $tempDir | Out-Null
$sourceFile = Join-Path $tempDir 'Program.cs'
[IO.File]::WriteAllText($sourceFile, $src, (New-Object System.Text.UTF8Encoding($true)))

$zipPath = (Resolve-Path $ZipPath).Path
$outPath = [IO.Path]::GetFullPath((Join-Path $root $OutExe))
$iconPath = Join-Path $root 'build\app.ico'

if (Test-Path $outPath) { Remove-Item $outPath -Force }

& $csc /nologo /target:winexe /optimize+ "/win32icon:$iconPath" "/resource:$zipPath,payload.zip" "/out:$outPath" `
  /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
  $sourceFile
if ($LASTEXITCODE -ne 0) { throw "csc 失败，退出码 $LASTEXITCODE" }
if (-not (Test-Path $outPath)) { throw "没有生成 $outPath" }

"built: $outPath ({0:N1} MB)" -f ((Get-Item $outPath).Length / 1MB)
