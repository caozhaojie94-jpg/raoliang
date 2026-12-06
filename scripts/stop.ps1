# Stop the local TTS server started by the launcher (only touches our own process).
$listeners = Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue
if (-not $listeners) {
  Write-Host "没有在 8787 端口找到正在运行的绕梁。"
  exit 0
}

$stopped = 0
foreach ($listener in $listeners) {
  $procId = $listener.OwningProcess
  $info = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
  $cmdline = if ($info) { $info.CommandLine } else { "" }
  if ($cmdline -like "*server*index.mjs*") {
    Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
    $stopped++
    Write-Host "已停止绕梁（PID $procId）。"
  } else {
    Write-Host "8787 端口被其他程序占用（PID $procId），没有动它。"
  }
}

if ($stopped -eq 0) {
  Write-Host "没有需要停止的绕梁进程。"
}