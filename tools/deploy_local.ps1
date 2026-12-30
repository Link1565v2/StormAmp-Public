# Puts the committed server files straight onto this PC's installed StormAmp Server (2026-11-18,
# the owner's ask: the server it runs should be today's work, without building an installer each
# time). A post-commit hook runs it, so every commit in this checkout is live at once.
#
#   .\deploy_local.ps1              deploy, and restart the server if any .py changed
#   .\deploy_local.ps1 -NoRestart   deploy only (a .py change then waits for the next restart)
#   .\deploy_local.ps1 -DryRun      say what would be copied, change nothing
#   .\deploy_local.ps1 -To "D:\..." somewhere other than C:\StormAmp Server
#   .\deploy_local.ps1 -Repair     put back what the LAST deploy left, and nothing newer (the timed task's:
#                                  tools\deploy_task.ps1). It never moves the server on to a later commit, so
#                                  a commit held back with STORMAMP_NO_DEPLOY=1 stays held back.
#
# If an update or roll back is being carried out it touches nothing, and leaves a copy of itself waiting (no
# window) that deploys when the update is done; -NoWait just says so and stops. (-AfterUpdate is that copy.)
#
# It copies exactly what the installer ships (installer\build.ps1's file list, from git archive, so
# the committed bytes go over - never a half-saved working copy), and only the files that differ.
# It never touches python\, ffmpeg\, StormAmp.exe, the data folder or private\.
#
# It also puts the apps the server hands out there (apk\, pcapp\: 2026-11-20), as they are in this checkout
# now - they're what the builds publish, not in git. So after gradlew publishApk / publishWearApk or
# windows\publish.ps1, running this (or the next commit) makes the new app live: no installer. That is for
# this PC, the developer's; everyone else's server gets its apps in the installer, the proper way.
#
# What it CAN'T update, because those aren't the server's own files: the tray app (StormAmp.exe) and
# the bundled Python and FFmpeg. When a commit touches one of those it says a full build and install is due:
#     installer\build.ps1   then   installer\dist\StormAmpServerSetup.exe
param([string]$To = "", [int]$Port = 8765, [switch]$NoRestart, [switch]$DryRun, [switch]$Repair,
      [switch]$AfterUpdate, [switch]$NoWait, [int]$WaitMinutes = 30)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot
# (where Setup says StormAmp is installed: it may have been moved to another folder, 2026-12-30)
if (-not $To) {
    $To = "$((Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\{B7D04A6E-3C21-4F8B-9E5A-2D61C8F0A947}_is1' -ErrorAction SilentlyContinue).InstallLocation)".Trim().TrimEnd('\')
    if (-not $To -or -not (Test-Path (Join-Path $To "app.py"))) { $To = "C:\StormAmp Server" }
}
if (-not (Test-Path (Join-Path $To "app.py"))) { throw "$To doesn't look like an installed StormAmp Server (no app.py)" }

# --- an update or a roll back being carried out. The updater (a copy of StormAmp.exe in %TEMP%,
# tools\tray\StormAmp.cs) mirrors the whole program folder and then checks the server answers: copying into
# that, or restarting the server under it, could fail the update. So a deploy that meets one touches nothing
# and leaves a copy of itself waiting (-AfterUpdate, no window), which deploys once the update is done -
# whatever HEAD is by then, so one waiter covers every commit made meanwhile.
$dataFile = Join-Path $To "data-folder.txt"
$data = if (Test-Path $dataFile) { [Environment]::ExpandEnvironmentVariables("$(Get-Content $dataFile -First 1)".Trim().Trim('"')) } else { "" }
function Test-UpdateBusy {
    if (@(Get-Process -Name "StormAmpUpdater-*", "StormAmpServerSetup*" -ErrorAction SilentlyContinue)) { return $true }
    [bool]($data -and [IO.File]::Exists([IO.Path]::Combine($data, "updates", "apply.json")))
}
# --- only a server in Developer Mode (2026-11-20; Settings > Server Updates > Developer Mode, updates.py
# DEV_MODE). It's off unless its owner turned it on, and with it off the server is kept by releases: files put
# straight onto it would be replaced by the next update, and a release's by these. The server keeps the choice
# in updates\prefs.json in its data folder. Not chosen either way yet (a server from before the switch): one
# that has been deployed to already is a developer's, as the server itself takes it.
function Test-Developer {
    $dev = $null
    if ($data) {
        $prefs = [IO.Path]::Combine($data, "updates", "prefs.json")
        if ([IO.File]::Exists($prefs)) { try { $dev = (Get-Content $prefs -Raw | ConvertFrom-Json).developer } catch { } }
    }
    if ($dev -is [bool]) { return $dev }
    (Test-Path (Join-Path $To "deployed-from.txt")) -or (Test-Path (Join-Path $To "deployed-at.txt"))
}
if (-not (Test-Developer)) {
    Write-Host ("This StormAmp Server isn't in Developer Mode, so nothing was put on it. To put your own work straight " +
                "onto it, turn it on in StormAmp: Settings > Server Updates > Developer Mode.")
    return
}
$waitLock = Join-Path ([IO.Path]::GetTempPath()) ("stormamp-deploy-wait-" + ($To -replace '[^A-Za-z0-9]', '_') + ".lock")
if ($AfterUpdate) {
    # (one waiter per server: a second finds this held and goes away)
    try { $w = [IO.File]::Open($waitLock, 'OpenOrCreate', 'ReadWrite', 'None') } catch { return }
    try {
        $until = (Get-Date).AddMinutes($WaitMinutes)
        while ((Test-UpdateBusy) -and (Get-Date) -lt $until) { Start-Sleep -Seconds 3 }
        $still = Test-UpdateBusy
    } finally { $w.Close() }
    if ($still) { $out = "The update was still going after $WaitMinutes minutes, so this deploy gave up. Run tools\deploy_local.ps1 when it's done." }
    else {
        $a = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $PSCommandPath, "-To", $To, "-Port", $Port)
        if ($NoRestart) { $a += "-NoRestart" }
        $env:NO_COLOR = "1"                             # (plain text in the log, not colour codes)
        $out = (& pwsh @a *>&1 | Out-String).Trim()
    }
    $logDir = if ($data -and (Test-Path $data)) { Join-Path $data "logs" } else { [IO.Path]::GetTempPath() }
    New-Item -ItemType Directory -Force $logDir | Out-Null
    Add-Content (Join-Path $logDir "deploy-after-update.log") "--- $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') (a deploy that waited for an update)`n$out`n" -Encoding utf8
    return
}

# one at a time: several Claude sessions commit in this checkout, so two deploys can start together
$lock = Join-Path ([IO.Path]::GetTempPath()) "stormamp-deploy.lock"
$fs = $null
for ($i = 0; $i -lt 60 -and -not $fs; $i++) {
    try { $fs = [IO.File]::Open($lock, 'OpenOrCreate', 'ReadWrite', 'None') } catch { Start-Sleep -Milliseconds 500 }
}
if (-not $fs) { throw "Another deploy has been running for 30 s; this one stopped" }

try {
    # --- not while an update or a roll back is being carried out (see Test-UpdateBusy, above)
    if (Test-UpdateBusy) {
        if ($Repair -or $DryRun -or $NoWait) {
            Write-Host "An update is being carried out on this server, so its files were left alone this time. Run this again when it's done."
            return
        }
        $free = $false
        try { $probe = [IO.File]::Open($waitLock, 'OpenOrCreate', 'ReadWrite', 'None'); $probe.Close(); $free = $true } catch { }
        if ($free) {
            $arg = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -AfterUpdate -To `"$To`" -Port $Port -WaitMinutes $WaitMinutes"
            if ($NoRestart) { $arg += " -NoRestart" }
            Start-Process pwsh -WindowStyle Hidden -ArgumentList $arg
        }
        Write-Host ("An update is being carried out on this server, so its files were left alone for now. This deploy runs by " +
                    "itself when the update is done; deploy-after-update.log in the server's logs folder says how it went.")
        return
    }

    # --- which commit: HEAD, or for -Repair the one the last deploy put there (deployed-from.txt)
    $marker = Join-Path $To "deployed-from.txt"
    $at = "HEAD"
    if ($Repair) {
        if (-not (Test-Path $marker)) { Write-Host "No deploy has been made to $To yet, so there's nothing to put back."; return }
        $at = (Get-Content $marker -Raw).Trim()
        git -C $root cat-file -e "$at^{commit}" 2>$null
        if ($LASTEXITCODE) { throw "The commit the last deploy put there ($at) isn't in this checkout" }
    }
    # (one commit for the whole run: another session committing meanwhile can't make the list, the archive and
    # deployed-from.txt three different ones, review 2026-12-11)
    $sha = git -C $root rev-parse "$at^{commit}"
    if ($LASTEXITCODE -or -not $sha) { throw "git couldn't say which commit to deploy" }
    $at = "$sha".Trim()

    # --- the server's own files: exactly build.ps1's list
    $skip = '^(android|windows|tizen|tests|tools|transcriber|libation-helper|branding|installer|linux-installer|ytmclient|tvsign|homeassistant/tests)/|^homeassistant/pytest\.ini$|^\.git|^run\.bat$|^CLAUDE\.md$'
    # (the READMEs the guide page shows, app.py GUIDE_DOCS: as installer\build.ps1 keeps them. libation-helper and
    # transcriber were missing here, so an edit of either never reached this server: audit 2026-12-11)
    $guideDocs = '^(android|android/wear|windows|tizen|ytmclient|libation-helper|transcriber|linux-installer)/README\.md$'
    # (the Samsung TV app's own files: the server signs and installs them, Settings › Devices › Samsung TV App, samsungtv.py)
    $tvApp = '^tizen/(config\.xml|index\.html|launcher\.(js|css)|setup\.js|logo(-ink|-accent)?\.png|icon(-ru7100)?\.png)$'
    # (listed from the very commit that is archived, never git's staging area: several sessions share this checkout,
    # and another's staged new file failed "git archive", while its staged deletion of a .py pruned it from the
    # live folder and restarted the server without it: audit 2026-12-11)
    $listed = git -C $root ls-tree -r --name-only $at
    if ($LASTEXITCODE) { throw "git couldn't list the files of $at" }
    $files = @($listed | Where-Object { $_ -notmatch $skip -or $_ -match $guideDocs -or $_ -match $tvApp })
    if (-not $files) { throw "git gave no files: is $root a checkout?" }

    # the committed bytes, unpacked to a staging folder (git archive, as build.ps1 does: PowerShell
    # redirection would mangle CRLF and anything binary)
    $stage = Join-Path ([IO.Path]::GetTempPath()) ("stormamp-deploy-" + [Guid]::NewGuid().ToString("N"))
    $arch = "$stage.zip"
    git -C $root archive --format=zip -o $arch $at -- @files
    if ($LASTEXITCODE) { throw "git archive failed" }
    Expand-Archive $arch $stage
    Remove-Item $arch

    # --- copy the ones that differ
    $copied = @()
    foreach ($f in $files) {
        $src = Join-Path $stage $f
        if (-not (Test-Path $src)) { continue }
        $dst = Join-Path $To $f
        # (VERSION is left alone: the installer writes it without a trailing newline, and the
        # updater reads it - a newline's difference isn't worth touching it for)
        if ($f -eq "VERSION") { continue }
        $same = (Test-Path $dst) -and (Get-FileHash $src).Hash -eq (Get-FileHash $dst).Hash
        if ($same) { continue }
        $copied += $f
        if (-not $DryRun) {
            New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
            # (copied beside it, then moved over it in one step: a page asked for mid-copy gets the old file
            # or the new one, never half of one, audit 2026-11-20)
            try {
                Copy-Item $src "$dst.deploying" -Force
                # (the server reading that very file this instant holds it for a moment: tried again, not given up on)
                for ($try = 1; ; $try++) {
                    try { Move-Item "$dst.deploying" $dst -Force; break }
                    catch { if ($try -ge 10) { throw }; Start-Sleep -Milliseconds 200 }
                }
            } catch {
                Remove-Item "$dst.deploying" -Force -ErrorAction SilentlyContinue
                throw "$f didn't copy to ${To}: $($_.Exception.Message). The server may have a mix of files. Run this again."
            }
            # (read back: a copy that didn't take - a file held open, a full disk - is said now, not found later)
            if ((Get-FileHash $src).Hash -ne (Get-FileHash $dst).Hash) { throw "$f didn't copy to $To as committed: the server may have a mix of files. Run this again." }
        }
    }
    Remove-Item $stage -Recurse -Force

    # --- and clear away what git no longer has. A published installer wipes static\, homeassistant\ and the
    # .py files before it installs, so nothing a version dropped is left behind; a development build doesn't
    # touch them (they are this script's on this PC: server.iss [Files]), so that falls to this. Only those
    # places, only files, and never anything Python made for itself (__pycache__).
    $have = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    $files | ForEach-Object { [void]$have.Add($_) }
    $there = @(Get-ChildItem $To -File -Filter *.py | ForEach-Object { $_.Name })
    foreach ($d in "static", "homeassistant") {
        $dir = Join-Path $To $d
        if (Test-Path $dir) {
            $there += @(Get-ChildItem $dir -Recurse -File | Where-Object { $_.FullName -notmatch '\\__pycache__\\' } |
                        ForEach-Object { $_.FullName.Substring($To.TrimEnd('\').Length + 1).Replace('\', '/') })
        }
    }
    $pruned = @($there | Where-Object { -not $have.Contains($_) })
    foreach ($f in $pruned) { if (-not $DryRun) { Remove-Item (Join-Path $To $f) -Force } }

    if ($copied) {
        Write-Host ("{0} {1} file(s) to {2}:" -f $(if ($DryRun) { "Would copy" } else { "Copied" }), $copied.Count, $To)
        $copied | ForEach-Object { Write-Host "  $_" }
    }
    if ($pruned) {
        Write-Host ("{0} {1} file(s) git no longer has:" -f $(if ($DryRun) { "Would remove" } else { "Removed" }), $pruned.Count)
        $pruned | ForEach-Object { Write-Host "  $_" }
    }
    if (-not $copied -and -not $pruned) { Write-Host "StormAmp Server's own files are already up to date." }

    # --- the apps the server hands out (2026-11-20, the owner's ask: a new phone, watch or Windows build live on
    # this PC without building an 89 MB installer and stopping the server for it). They aren't in git: apk\ and
    # pcapp\ are what the builds publish, so they go over as they are in this checkout now. An app's
    # description (.json) goes last: the server only offers a version once that and the file agree, and it reads
    # them afresh each time it's asked, so nothing needs restarting. Not for -Repair, which only puts back.
    # One that can't be replaced just now (a phone fetching it) is said, and goes next time.
    if (-not $Repair) {
        $apps = @()
        foreach ($appDir in "apk", "pcapp", "linuxapp") {   # (linuxapp: linux/publish.py, 27 Dec)
            $from = Join-Path $root $appDir
            if (-not (Test-Path $from)) { continue }
            $these = @(Get-ChildItem $from -File | Where-Object { $_.Name -notmatch '\.tmp$' } |
                       Sort-Object @{ Expression = { $_.Extension -eq ".json" } }, Name)
            foreach ($a in $these) {
                $dst = Join-Path (Join-Path $To $appDir) $a.Name
                if ((Test-Path $dst) -and (Get-FileHash $a.FullName).Hash -eq (Get-FileHash $dst).Hash) { continue }
                if ($DryRun) { $apps += "$appDir/$($a.Name)"; continue }
                try {
                    New-Item -ItemType Directory -Force (Split-Path $dst) | Out-Null
                    Copy-Item $a.FullName "$dst.tmp" -Force
                    Move-Item "$dst.tmp" $dst -Force
                    if ((Get-FileHash $a.FullName).Hash -ne (Get-FileHash $dst).Hash) { throw "it isn't the same there" }
                    $apps += "$appDir/$($a.Name)"
                } catch {
                    Remove-Item "$dst.tmp" -Force -ErrorAction SilentlyContinue
                    Write-Warning "Couldn't put $appDir\$($a.Name) on the server ($($_.Exception.Message)). Run tools\deploy_local.ps1 again."
                }
            }
        }
        if ($apps) {
            Write-Host ("{0} {1} file(s) of the apps the server hands out:" -f $(if ($DryRun) { "Would copy" } else { "Copied" }), $apps.Count)
            $apps | ForEach-Object { Write-Host "  $_" }
        }
    }

    # --- what this can't reach: a full build and install is due for those. (Worked out before the "nothing to
    # copy" way out below: a commit that changes only the tray app copies nothing, and is exactly when to say so.)
    # It's measured from the last INSTALL (installed-from.txt, which the installer carries), not from the last
    # deploy, so it keeps saying so on every commit until an install actually happens, rather than once.
    $since = Join-Path $To "installed-from.txt"
    $head = (git -C $root rev-parse $at).Trim()
    $installed = if (Test-Path $since) { (Get-Content $since -Raw).Trim() } else { "" }
    $deployedWas = if (Test-Path $marker) { (Get-Content $marker -Raw).Trim() } else { "" }
    $last = if ($installed) { $installed } else { $deployedWas }
    # The alarm. Every file that needed copying should be one that changed in git since the last deploy. One
    # that didn't change, yet wasn't what that deploy left, means something else wrote to the server's own
    # files in between - an installer replacing them (which a development build no longer does), or a hand.
    # It's put back by the copy above either way; this makes sure it's never quiet again.
    if ($deployedWas -and $copied) {
        $expected = @(git -C $root diff --name-only $deployedWas $head)
        $unexpected = @($copied | Where-Object { $expected -notcontains $_ })
        if ($unexpected) {
            Write-Warning ("Something other than this deploy had replaced these on the server since the last one " +
                           "(an install?). They're back as committed now:`n  " + ($unexpected -join "`n  "))
        }
    }
    # (not for -Repair: it runs every few minutes, and this is the commit's deploy's to say)
    if ($last -and $last -ne $head -and -not $Repair) {
        # (what the installer carries but a file copy can't put there: the tray app, the bundled packages, and
        # the installer's own definition. Not every file in installer\ - the dev scripts beside it change
        # nothing on a server. Not the apps handed out: those go over above)
        $watch = @("tools/tray", "windows/TidalMirror", "requirements.txt", "installer/server.iss", "installer/build.ps1")
        $outside = @(git -C $root diff --name-only $last $head -- @watch)
        if ($outside) {
            Write-Warning ("These changed and a file copy can't apply them - an install is due " +
                           "(installer\dev-install.ps1, or installer\dev-release.ps1):`n  " + ($outside -join "`n  "))
        }
    }
    # (the server's own files are HEAD's now, whether anything needed copying or not, so each run says what
    # changed since the last one and nothing is warned about twice)
    if (-not $DryRun) { Set-Content $marker $head -NoNewline -Encoding ascii }
    # when files were last put straight onto this server: updates.py won't install a build made before this,
    # since that build's files are older than these and installing would take them back (why_stale)
    if ($copied -and -not $DryRun) {
        $epoch = [int](git -C $root show -s --format=%ct $at).Trim()
        Set-Content (Join-Path $To "deployed-at.txt") $epoch -NoNewline -Encoding ascii
    }
    if (-not $copied -and -not $pruned) { return }

    # --- a .py change only takes effect when the server starts again
    $py = @(@($copied) + @($pruned) | Where-Object { $_ -match '\.py$' })
    if (-not $py) { Write-Host "No .py changed: it's live now (reload the page for the front end)."; return }
    if ($NoRestart -or $DryRun) { Write-Host "A restart is due for: $($py -join ', ')"; return }

    # (the read-along queue mid-job: a restart would lose it, so this waits for the next one. The server's other
    # long jobs - a library read, a service sync, a backup, an upload, a video move, an Atmos conversion: app.py
    # busy_now - are known only in its memory and asked for with the owner's sign-in, which this doesn't have; they
    # are cut short by the restart and run again (moves and conversions write .part files and rename). Audit
    # 2026-12-11 L22: holding the restart for those needs the server to say so where this can read it.)
    # (the server's own data folder, found as the server finds it - app.py _data_dir: data-folder.txt; with none,
    # the server's own folder if its settings.json is there, else %LOCALAPPDATA%\StormAmp. It was "StormAmp Data"
    # beside the server's folder, where a server without data-folder.txt never looks: review 2026-11-27)
    $dataDir = if ($data) { $data }
               elseif (Test-Path (Join-Path $To "settings.json")) { $To }
               elseif ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA "StormAmp" }
               else { "" }
    $queue = if ($dataDir) { Join-Path $dataDir "readalong\queue.json" } else { "" }
    if ($queue -and (Test-Path $queue) -and (Get-Content $queue -Raw).Trim() -ne "[]") {
        Write-Warning "Read-along has something queued, so the server was left running. Restart it when that's done: $($py -join ', ')"
        return
    }

    # Run by the Windows service (StormAmpService.exe --setup): a stop and start through Windows, which saves its
    # state first. Its process can't be ended from here anyway when the account is an administrator's.
    $svcName = "StormAmp"
    $svcKey = "HKLM:\SYSTEM\CurrentControlSet\Services\$svcName"
    $svcPath = if (Test-Path $svcKey) { (Get-ItemProperty $svcKey).ImagePath } else { "" }
    if ($svcPath -and $svcPath.Trim('"') -ieq (Join-Path $To "StormAmpService.exe")) {
        $svc = Get-Service $svcName
        if ($svc.Status -ne "Running") { Write-Host "The StormAmp service isn't running, so there's nothing to restart."; return }
        Write-Host "Restarting the service for: $($py -join ', ')"
        try {
            $svc.Stop(); $svc.WaitForStatus("Stopped", [TimeSpan]::FromSeconds(45))
            $svc.Start(); $svc.WaitForStatus("Running", [TimeSpan]::FromSeconds(30))
        } catch { Write-Warning "Couldn't restart the service ($($_.Exception.Message)). Restart StormAmp Server in Windows' Services window."; return }
        for ($i = 0; $i -lt 60; $i++) {
            Start-Sleep -Milliseconds 750
            try { Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -TimeoutSec 2 -UseBasicParsing | Out-Null; Write-Host "The server is back."; return } catch { }
        }
        Write-Warning "The service is running but the server hasn't answered in 45 s. See service.log and server.log in the data folder's logs."
        return
    }

    # Under the tray, the app's own Settings > Restart is os._exit(0) and the tray starts it again
    # (tools\tray\StormAmp.cs OnExited), so stopping it here is that same restart.
    $srv = Get-CimInstance Win32_Process -Filter "Name = 'pythonw.exe'" |
           Where-Object { $_.CommandLine -like "*$To\app.py*" }
    if (-not $srv) { Write-Host "The server isn't running, so there's nothing to restart."; return }
    Write-Host "Restarting the server for: $($py -join ', ')"
    $srv | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 750
        try {
            Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -TimeoutSec 2 -UseBasicParsing | Out-Null
            Write-Host "The server is back."
            return
        } catch { }
    }
    Write-Warning "The server hasn't answered in 30 s. Check the tray icon (right-click > Restart server) and $dataDir\logs\server.log"
} finally {
    $fs.Close()
}
