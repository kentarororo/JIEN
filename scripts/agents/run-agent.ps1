# One scheduled run of Codex or Grok on Ken's PC. Registered by install.ps1.
#   run-agent.ps1 -Mode codex-build | grok-test | grok-persona
# Windows PowerShell 5.1 compatible.

param(
  [Parameter(Mandatory = $true)][ValidateSet('codex-build', 'grok-test', 'grok-persona')][string]$Mode,
  [string]$Root = (Join-Path $env:USERPROFILE 'jien-agents')
)

# Continue, not Stop: in Windows PowerShell 5.1, git and node writing to stderr would
# otherwise abort the run.
$ErrorActionPreference = 'Continue'
# git show output is UTF-8; PowerShell 5.1 would otherwise garble it.
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$agent = $Mode.Split('-')[0]
$work = Join-Path $Root $Mode
$logs = Join-Path $Root 'logs'
$lock = Join-Path $Root "$Mode.lock"
$stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
$runLog = Join-Path $logs "$stamp-$Mode.log"
New-Item -ItemType Directory -Force -Path $logs | Out-Null

function Log($text) { Add-Content -Path $runLog -Value ("{0}  {1}" -f (Get-Date -Format 'HH:mm:ss'), $text) }

# One run per mode at a time. A lock older than 3 hours is from a crashed run.
if (Test-Path $lock) {
  if (((Get-Date) - (Get-Item $lock).LastWriteTime).TotalHours -lt 3) { exit 0 }
}
Set-Content -Path $lock -Value $PID

try {
  Push-Location $work
  # Run the helper scripts from a copy the agent's sandbox can't edit.
  $base = Join-Path $Root 'base'
  $bin = Join-Path $Root 'bin'
  New-Item -ItemType Directory -Force -Path $bin | Out-Null
  git fetch --quiet origin 2>&1 | Out-Null
  foreach ($h in @('pace.mjs', 'exchange.mjs')) {
    $src = (& git show "origin/main:scripts/agents/$h" 2>$null) -join "`n"
    if ($src) { [IO.File]::WriteAllText((Join-Path $bin $h), $src, (New-Object Text.UTF8Encoding $false)) }
  }
  $paceScript = Join-Path $bin 'pace.mjs'
  $exchange = Join-Path $bin 'exchange.mjs'

  # Pacing: skip this run if the agent is ahead of its weekly pace.
  $pace = & node $paceScript check $agent 2>&1
  Log ($pace | Out-String).Trim()
  if ($LASTEXITCODE -eq 10) { return }
  if ($LASTEXITCODE -ne 0) { Log 'pacing check failed; running anyway' }

  # Fresh checkout of main. Agents push their work before a run ends.
  git fetch --quiet origin 2>&1 | Out-Null
  git checkout --quiet --detach origin/main 2>&1 | Out-Null
  git reset --quiet --hard origin/main 2>&1 | Out-Null
  git clean -fdq 2>&1 | Out-Null
  # Keep the runner itself up to date for the next run.
  Copy-Item -Force (Join-Path $work 'scripts\agents\run-agent.ps1') (Join-Path $Root 'run-agent.ps1') -ErrorAction SilentlyContinue

  $instruction = "Read docs/agents/runs/$Mode.md and follow it exactly. AGENTS.md is the rulebook."
  if ($agent -eq 'codex') {
    $argList = @('exec', '--sandbox', 'workspace-write', '-c', 'sandbox_workspace_write.network_access=true', '-c', 'approval_policy=never', "`"$instruction`"")
    $limitMinutes = 80
  } else {
    $argList = @('--no-auto-update', '--always-approve', '--output-format', 'plain', '--cwd', "`"$work`"", '-p', "`"$instruction`"")
    $limitMinutes = 100
  }

  # npm installs CLIs on Windows as .cmd/.ps1 shims, which Start-Process can't launch
  # directly ("not a valid Win32 application"). Prefer a real .exe; otherwise run the
  # .cmd shim through cmd.exe.
  $found = @(Get-Command $agent -All -ErrorAction SilentlyContinue | Where-Object { $_.Source })
  $exe = ($found | Where-Object { $_.Source -match '\.exe$' } | Select-Object -First 1).Source
  $shim = ($found | Where-Object { $_.Source -match '\.cmd$' } | Select-Object -First 1).Source
  if (-not $shim) {
    $ps1 = ($found | Where-Object { $_.Source -match '\.ps1$' } | Select-Object -First 1).Source
    if ($ps1 -and (Test-Path ($ps1 -replace '\.ps1$', '.cmd'))) { $shim = $ps1 -replace '\.ps1$', '.cmd' }
  }
  if ($exe) {
    $file = $exe; $launchArgs = $argList
  } elseif ($shim) {
    $file = Join-Path $env:SystemRoot 'System32\cmd.exe'
    $launchArgs = '/d /s /c "' + ('"' + $shim + '" ' + ($argList -join ' ')) + '"'
  } else {
    throw "Can't find $agent. Run the setup again."
  }

  # Codex's sandbox has no GitHub sign-in, by design. It gets a written brief, and
  # exchange.mjs publishes what it leaves in .agent/outbox after the run.
  if ($agent -eq 'codex') { Log ((& node $exchange brief $work $base 2>&1 | Out-String).Trim()) }

  $out = "$runLog.out"
  $err = "$runLog.err"
  Log "starting $agent ($Mode) via $file, time limit $limitMinutes min"
  $started = Get-Date
  $proc = Start-Process -FilePath $file -ArgumentList $launchArgs -WorkingDirectory $work -NoNewWindow -PassThru `
    -RedirectStandardOutput $out -RedirectStandardError $err
  $null = $proc.Handle  # PowerShell 5.1 loses the exit code without this
  if (-not $proc.WaitForExit($limitMinutes * 60 * 1000)) {
    Log 'time limit reached; stopping the run'
    & taskkill /T /F /PID $proc.Id 2>&1 | Out-Null
  }

  if ($agent -eq 'codex') { Log ((& node $exchange publish $work $base 2>&1 | Out-String).Trim()) }

  # Only a failed run whose closing lines name a limit counts as one: the run prompts
  # and rulebook mention "usage limit" themselves.
  $minutes = ((Get-Date) - $started).TotalMinutes
  $failed = $proc.HasExited -and $proc.ExitCode -ne 0
  $tail = ''
  foreach ($f in @($out, $err)) {
    if (Test-Path $f) { $t = "$(Get-Content $f -Raw)"; $tail += $t.Substring([Math]::Max(0, $t.Length - 1500)) }
  }
  $result = 'ok'
  if ($failed) {
    if ($tail -match '(?i)not signed in|not logged in') { $result = 'skip'; Log "$agent is not signed in on this PC. Run: $agent login" }
    elseif ($tail -match '(?i)usage limit|rate limit|insufficient credits') { $result = 'limit' }
    elseif ($minutes -lt 3) { $result = 'skip' }
    else { $result = 'fail' }
  }
  Log ('finished in {0:N0} min: {1}' -f $minutes, $result)
  $rec = & node $paceScript record $agent $result --where pc 2>&1
  Log ($rec | Out-String).Trim()
} catch {
  Log "error: $($_.Exception.Message)"
  & node $paceScript record $agent skip --where pc 2>&1 | Out-Null
} finally {
  Pop-Location -ErrorAction SilentlyContinue
  Remove-Item -Force $lock -ErrorAction SilentlyContinue
  # Keep two weeks of logs.
  Get-ChildItem $logs -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-14) } | Remove-Item -Force -ErrorAction SilentlyContinue
}
