# Sets up JIEN's scheduled Codex and Grok runs on Ken's PC. Run once, in PowerShell,
# from anywhere. No admin rights needed.
#   powershell -ExecutionPolicy Bypass -File install.ps1             # install or update
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall  # remove the schedules
# Windows PowerShell 5.1 compatible.

param(
  [string]$Root = (Join-Path $env:USERPROFILE 'jien-agents'),
  [string]$RepoUrl = 'https://github.com/kentarororo/JIEN.git',
  [switch]$Uninstall
)

$ErrorActionPreference = 'Continue'
$tasks = @('JIEN Codex build', 'JIEN Grok test', 'JIEN Grok persona')

if ($Uninstall) {
  foreach ($t in $tasks) { Unregister-ScheduledTask -TaskName $t -Confirm:$false -ErrorAction SilentlyContinue }
  Write-Host "Schedules removed. Working folders are still in $Root; delete them yourself if you want."
  exit 0
}

# 1. Check the tools.
$missing = @()
foreach ($tool in @('git', 'node', 'pnpm', 'gh', 'codex', 'grok')) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { $missing += $tool }
}
if ($missing.Count) { throw "Install these first (see docs/agents/local-setup.md): $($missing -join ', ')" }
& gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Run "gh auth login" first.' }

# 2. One base clone plus a separate working folder per run type, so Codex and Grok
#    never edit the same checkout.
New-Item -ItemType Directory -Force -Path $Root | Out-Null
$base = Join-Path $Root 'base'
if (-not (Test-Path (Join-Path $base '.git'))) {
  git clone --quiet $RepoUrl $base
  if ($LASTEXITCODE -ne 0) { throw "Couldn't clone $RepoUrl" }
}
git -C $base fetch --quiet origin
foreach ($mode in @('codex-build', 'grok-test', 'grok-persona')) {
  $dir = Join-Path $Root $mode
  if (-not (Test-Path $dir)) { git -C $base worktree add --quiet --detach $dir origin/main }
}

# 3. A copy of the runner outside the working folders, refreshed on each install.
$runner = Join-Path $Root 'run-agent.ps1'
Copy-Item -Force (Join-Path $base 'scripts\agents\run-agent.ps1') $runner

# 4. The schedules. They run while Ken is signed in; the PC must be awake.
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable -WakeToRun `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive

function Repeating($at, $everyMinutes, $forHours) {
  $t = New-ScheduledTaskTrigger -Daily -At $at
  $t.Repetition = (New-ScheduledTaskTrigger -Once -At $at -RepetitionInterval (New-TimeSpan -Minutes $everyMinutes) `
    -RepetitionDuration (New-TimeSpan -Hours $forHours)).Repetition
  return $t
}
function Action($mode) {
  New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$runner`" -Mode $mode -Root `"$Root`""
}

$plan = @(
  @{ Name = 'JIEN Codex build'; Mode = 'codex-build'; Triggers = @(Repeating '08:00' 90 18) },
  @{ Name = 'JIEN Grok test'; Mode = 'grok-test'; Triggers = @(Repeating '08:45' 120 17) },
  @{ Name = 'JIEN Grok persona'; Mode = 'grok-persona'; Triggers = @(
      (New-ScheduledTaskTrigger -Daily -At '12:00'), (New-ScheduledTaskTrigger -Daily -At '17:00'), (New-ScheduledTaskTrigger -Daily -At '22:00')) }
)
foreach ($p in $plan) {
  Register-ScheduledTask -TaskName $p.Name -Trigger $p.Triggers -Action (Action $p.Mode) -Settings $settings `
    -Principal $principal -Force | Out-Null
  Write-Host "Scheduled: $($p.Name)"
}

# 5. Reminders.
if (-not $env:JIEN_QA_EMAIL) {
  Write-Host ''
  Write-Host 'Grok needs a QA account for the live app. Set it once (stays on this PC only):'
  Write-Host '  [Environment]::SetEnvironmentVariable("JIEN_QA_EMAIL", "<qa email>", "User")'
  Write-Host '  [Environment]::SetEnvironmentVariable("JIEN_QA_PASSWORD", "<qa password>", "User")'
}
Write-Host ''
Write-Host 'Keep the PC awake while plugged in:  powercfg /change standby-timeout-ac 0'
Write-Host "Logs: $Root\logs.  Try one run now:  powershell -ExecutionPolicy Bypass -File `"$runner`" -Mode codex-build"
