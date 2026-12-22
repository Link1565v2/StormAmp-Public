# OPTIONAL, and not set up on this PC: the owner tried it on 2026-11-18 and took it off the same day (a pass every
# few minutes was a lot of reading and writing for a rare case). Kept for whoever wants it.
#
# A safety net under the deploy (2026-11-18, the owner's ask after an install took newer work back: "must be
# bullet proof reliable"). A scheduled task on this PC that, every few minutes, puts the installed server's own
# files back to what the last deploy left there - so if anything else ever writes them (Roll Back mirrors the
# whole kept folder back; a hand edit; a tool nobody has thought of yet), it is undone and said within minutes,
# not at the next commit.
#
#   .\deploy_task.ps1               add the task (or replace it), every 5 minutes
#   .\deploy_task.ps1 -Every 2      every 2 minutes instead
#   .\deploy_task.ps1 -Status       is it there, when did it last run, what did it last say
#   .\deploy_task.ps1 -Remove       take the task away
#   .\deploy_task.ps1 -Run          what the task itself runs: one pass, now
#
# Each pass is  deploy_local.ps1 -Repair : the commit the last deploy put there, never a later one, so it can't
# make anything live that a commit's own deploy didn't. A pass that finds nothing to do takes a second or two and
# writes one line (deploy-task-last.txt in the server's logs folder). A pass that had to put something back
# writes what and why to deploy-task.log beside it and shows a Windows notification; if a .py was among them it
# restarts the server, as any deploy does. While an update or roll back is being carried out it does nothing.
#
# It runs as you, only while you're signed in, with no window (conhost --headless), and needs no administrator.
param([switch]$Remove, [switch]$Status, [switch]$Run, [int]$Every = 5, [string]$Server = "C:\StormAmp Server",
      [string]$Name = "StormAmp Deploy Repair", [string]$LogDir = "", [switch]$NoNotify)
$ErrorActionPreference = "Stop"
$deploy = Join-Path $PSScriptRoot "deploy_local.ps1"

function Get-LogDir {
    if ($LogDir) { New-Item -ItemType Directory -Force $LogDir | Out-Null; return $LogDir }
    $f = Join-Path $Server "data-folder.txt"
    $d = if (Test-Path $f) { [Environment]::ExpandEnvironmentVariables((Get-Content $f -First 1).Trim().Trim('"')) } else { "" }
    $dir = if ($d -and (Test-Path $d)) { Join-Path $d "logs" } else { Join-Path ([IO.Path]::GetTempPath()) "stormamp-deploy-task" }
    New-Item -ItemType Directory -Force $dir | Out-Null
    $dir
}

if ($Run) {
    $dir = Get-LogDir
    $stamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    try {
        # (its own process: every stream comes back as text, and a throw in there is an exit code here)
        $env:NO_COLOR = "1"                       # (plain text in the log, not colour codes)
        $out = (& pwsh -NoProfile -ExecutionPolicy Bypass -File $deploy -Repair -To $Server *>&1 | Out-String).Trim()
        $code = $LASTEXITCODE
    } catch { $out = "$_"; $code = 1 }
    $quiet = $code -eq 0 -and $out -notmatch "WARNING" -and
             $out -match "already up to date|left alone this time|nothing to put back"
    $line = if ($quiet) { ($out -split "`n")[0].Trim() }
            elseif ($code) { "The repair pass FAILED: see deploy-task.log" }
            else { "Server files had been changed by something else and were put back: see deploy-task.log" }
    Set-Content (Join-Path $dir "deploy-task-last.txt") "$stamp  $line" -Encoding utf8
    if ($quiet) { return }
    Add-Content (Join-Path $dir "deploy-task.log") "--- $stamp`n$out`n" -Encoding utf8
    if (-not $NoNotify) {
        # (best effort: the log is the record)
        try {
            Add-Type -AssemblyName System.Windows.Forms, System.Drawing
            $n = New-Object Windows.Forms.NotifyIcon
            $n.Icon = [Drawing.SystemIcons]::Warning
            $n.Text = "StormAmp deploy"
            $n.Visible = $true
            $n.ShowBalloonTip(20000, "StormAmp", "$line`n$dir", [Windows.Forms.ToolTipIcon]::Warning)
            Start-Sleep -Seconds 12
            $n.Dispose()
        } catch { }
    }
    if ($code) { exit 1 }
    return
}

if ($Remove) {
    if (Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $Name -Confirm:$false
        Write-Host "The task '$Name' is gone. Nothing puts the server's files back between commits now."
    } else { Write-Host "There is no task '$Name'." }
    return
}

if ($Status) {
    $t = Get-ScheduledTask -TaskName $Name -ErrorAction SilentlyContinue
    if (-not $t) { Write-Host "There is no task '$Name'. Add it with: tools\deploy_task.ps1"; return }
    $i = $t | Get-ScheduledTaskInfo
    Write-Host ("Task '{0}': {1}. Last ran {2} (result {3}), next {4}." -f $Name, $t.State, $i.LastRunTime, $i.LastTaskResult, $i.NextRunTime)
    $dir = Get-LogDir
    $last = Join-Path $dir "deploy-task-last.txt"; $log = Join-Path $dir "deploy-task.log"
    if (Test-Path $last) { Write-Host ("Last pass: " + (Get-Content $last -Raw).Trim()) } else { Write-Host "No pass has run yet." }
    if (Test-Path $log) { Write-Host "It has had to act before - the end of ${log}:"; Get-Content $log -Tail 15 | ForEach-Object { Write-Host "  $_" } }
    else { Write-Host "It has never had to put anything back (no deploy-task.log)." }
    return
}

if ($Every -lt 1) { throw "-Every is minutes, 1 or more" }
if (-not (Test-Path (Join-Path $Server "app.py"))) { throw "$Server doesn't look like an installed StormAmp Server (no app.py)" }
$pw = (Get-Command pwsh).Source
$arg = "--headless `"$pw`" -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Run -Server `"$Server`""
$action = New-ScheduledTaskAction -Execute "conhost.exe" -Argument $arg
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $Every)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
            -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName $Name -Action $action -Trigger $trigger -Settings $settings -Force `
    -Description "Puts StormAmp Server's own files back to what the last deploy left, every $Every minutes (C:\StormAmp tools\deploy_task.ps1)." | Out-Null
Write-Host "The task '$Name' is set: every $Every minutes, starting in one. See how it's going with: tools\deploy_task.ps1 -Status"
