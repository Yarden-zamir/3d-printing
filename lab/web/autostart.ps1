# Keeps `sync.mjs watch` running for the Windows user who is signed in.
#   pwsh lab/web/autostart.ps1            add or replace the task and start it
#   pwsh lab/web/autostart.ps1 -Restart   after a release or a change of the code
#   pwsh lab/web/autostart.ps1 -Remove
# The log is LAB_HOME/sync.log. Use the main checkout, because a worktree can disappear.
param([switch]$Restart, [switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'Print Lab sync'
function Stop-Sync {
  # Ending the task leaves node behind, so stop the process that the wrapper noted.
  Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  $file = Join-Path $labHome 'sync.pid'
  if (Test-Path $file) {
    $id = [int](Get-Content $file)
    $p = Get-Process -Id $id -ErrorAction SilentlyContinue
    if ($p -and $p.ProcessName -eq 'node' -and $p.StartTime -le (Get-Item $file).LastWriteTime.AddSeconds(5)) { Stop-Process -Id $id -Force }
    Remove-Item $file
  }
}
$labHome = if ($env:LAB_HOME) { $env:LAB_HOME } else { Join-Path $HOME '.print-lab' }
if ($Remove) { Stop-Sync; Unregister-ScheduledTask -TaskName $name -Confirm:$false; 'Removed.'; return }
if (-not $Restart) {
  if (-not (Test-Path (Join-Path $labHome 'site-login.json'))) { throw 'The sync has no login of its own yet. Run lab/web/login.mjs first.' }
  $run = Join-Path $PSScriptRoot 'autostart-run.mjs'
  # conhost --headless shows no window.
  $action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless `"$((Get-Command node).Source)`" `"$run`"" -WorkingDirectory (Resolve-Path "$PSScriptRoot/../..")
  $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0 -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $name -Action $action -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $user) -Settings $settings -Principal (New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited) -Force | Out-Null
}
Stop-Sync
Start-ScheduledTask -TaskName $name
'Started.'
