# Checks tools\deploy_local.ps1 against a throwaway folder under %TEMP% (2026-11-18): never the real server.
#
#   .\check_deploy.ps1
#
# That it puts the committed files there, does nothing when there's nothing to do, puts back a file something
# else replaced AND says so (the alarm: that was quiet, once), clears away files git no longer has from the places
# a published installer wipes, and leaves everything else alone.
# Then -Repair (what the timed task runs: tools\deploy_task.ps1): that it goes to the last deploy's commit and
# never on to HEAD, puts a replaced file back and says so, holds off while an update is being carried out, and
# that the task's own pass logs only when it had to act.
# And that a deploy which meets an update being carried out touches nothing, then runs by itself afterwards, once.
$ErrorActionPreference = "Stop"
$d = Join-Path $PSScriptRoot "deploy_local.ps1"
$ref = Join-Path (Split-Path $PSScriptRoot) "app.py"
$T = Join-Path ([IO.Path]::GetTempPath()) ("stormamp-deploytest-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory $T | Out-Null
$dat0 = "$T-data"; New-Item -ItemType Directory "$dat0\updates" -Force | Out-Null
Set-Content "$T\app.py" "# stub"; Set-Content "$T\data-folder.txt" $dat0
$fails = 0
function Check($n, $ok, $x = "") { if (-not $ok) { $script:fails++ }; Write-Host ("{0}  {1} {2}" -f $(if ($ok) { "PASS" } else { "FAIL" }), $n, $(if ($ok) { "" } else { $x })) }
try {
    # --- only a server in Developer Mode (Settings > Server Updates): off unless its owner turned it on
    $o0 = & $d -To $T -NoRestart *>&1 | Out-String
    Check "a server that isn't in Developer Mode is left alone, and it says how to turn it on" ($o0 -match "isn't in Developer Mode" -and $o0 -match "Settings > Server Updates" -and -not (Test-Path "$T\static") -and (Get-Content "$T\app.py" -Raw).Trim() -eq "# stub") $o0
    Set-Content "$dat0\updates\prefs.json" '{"mode": "ask", "developer": false}'
    Set-Content "$T\deployed-from.txt" "0000" -NoNewline
    $o0 = & $d -To $T -NoRestart *>&1 | Out-String
    Check "...nor one whose owner turned it off, whatever was put on it before" ($o0 -match "isn't in Developer Mode" -and -not (Test-Path "$T\static")) $o0
    Remove-Item "$dat0\updates\prefs.json"
    $o0 = & $d -To $T -NoRestart -DryRun *>&1 | Out-String
    Check "one deployed to before the switch existed, with nothing chosen yet, still is a developer's" ($o0 -notmatch "isn't in Developer Mode" -and $o0 -match "Would copy") $o0
    Remove-Item "$T\deployed-from.txt"
    Set-Content "$dat0\updates\prefs.json" '{"mode": "ask", "developer": true}'      # (turned on in Settings: from here on)
    $o1 = & $d -To $T -NoRestart *>&1 | Out-String
    $committed = (git -C (Split-Path $PSScriptRoot) rev-parse "HEAD:app.py").Trim()
    $there = (git -C (Split-Path $PSScriptRoot) hash-object "$T\app.py").Trim()
    Check "first deploy fills the folder with the committed files" ((Test-Path "$T\static\app.js") -and $there -eq $committed) "$there / $committed"
    Check "...with every README the guide page shows, the Libation helper's and the transcriber's too" ((Test-Path "$T\libation-helper\README.md") -and (Test-Path "$T\transcriber\README.md") -and (Test-Path "$T\android\wear\README.md")) $o1
    Check "...with no alarm (nothing was there before)" ($o1 -notmatch "Something other than this deploy")
    $o2 = & $d -To $T -NoRestart *>&1 | Out-String
    Check "again straight away: nothing to do" ($o2 -match "already up to date") $o2
    # --- the apps the server hands out (apk\, pcapp\: not in git, as the builds published them here)
    $repoApps = Split-Path $PSScriptRoot
    $appFiles = @("apk", "pcapp" | ForEach-Object { $n = $_; if (Test-Path "$repoApps\$n") { Get-ChildItem "$repoApps\$n" -File | Where-Object { $_.Name -notmatch '\.tmp$' } | ForEach-Object { "$n\$($_.Name)" } } })
    if ($appFiles) {
        $same = -not @($appFiles | Where-Object { -not (Test-Path "$T\$_") -or (Get-FileHash "$T\$_").Hash -ne (Get-FileHash "$repoApps\$_").Hash })
        Check "the apps the server hands out went over too, as published here" ($same -and $o1 -match "apps the server hands out") $o1
        Check "...and not again when they're the same" ($o2 -notmatch "apps the server hands out") $o2
        $one = $appFiles | Where-Object { $_ -match '\.json$' } | Select-Object -First 1
        Set-Content "$T\$one" "{}"                                           # (as an older install left it)
        $oa = & $d -To $T -NoRestart -DryRun *>&1 | Out-String
        Check "a dry run says which app file would go, and changes nothing" ($oa -match "Would copy 1 file\(s\) of the apps" -and (Get-Content "$T\$one" -Raw).Trim() -eq "{}") $oa
        $ob = & $d -To $T -NoRestart -Repair *>&1 | Out-String
        Check "-Repair leaves the apps alone (it only puts back)" ((Get-Content "$T\$one" -Raw).Trim() -eq "{}") $ob
        $oc = & $d -To $T -NoRestart *>&1 | Out-String
        Check "an app file that differs is replaced, with nothing left half done" ((Get-FileHash "$T\$one").Hash -eq (Get-FileHash "$repoApps\$one").Hash -and -not (Test-Path "$T\$one.tmp") -and $oc -match "already up to date") $oc
    } else { Write-Host "SKIP  no apk\ or pcapp\ in this checkout: the apps' copy wasn't checked" }

    $was = (Get-FileHash "$T\browse.py").Hash
    Add-Content "$T\browse.py" "`n# replaced by something else"          # (what an install did, once)
    Set-Content "$T\static\gone.js" "old"; Set-Content "$T\old_module.py" "old"
    New-Item -ItemType Directory "$T\static\__pycache__" | Out-Null; Set-Content "$T\static\__pycache__\x.pyc" "cache"
    $o3 = & $d -To $T -NoRestart *>&1 | Out-String
    Check "a file something else replaced is put back as committed" ((Get-FileHash "$T\browse.py").Hash -eq $was)
    Check "...and it's said loudly, naming it" ($o3 -match "Something other than this deploy" -and $o3 -match "browse\.py") $o3
    Check "files git no longer has are cleared away" (-not (Test-Path "$T\static\gone.js") -and -not (Test-Path "$T\old_module.py")) $o3
    Check "...but Python's own cache is left" (Test-Path "$T\static\__pycache__\x.pyc")
    Check "...and so is everything outside those places" ((Get-Content "$T\data-folder.txt") -eq $dat0)
    Check "a removed .py counts as needing a restart" ($o3 -match "restart is due for:.*old_module\.py") $o3
    $o4 = & $d -To $T -NoRestart *>&1 | Out-String
    Check "and afterwards it's clean again" ($o4 -match "already up to date" -and $o4 -notmatch "Something other") $o4
    # --- -Repair, the timed task's pass (tools\deploy_task.ps1): what the LAST deploy left, never anything newer
    $repo = Split-Path $PSScriptRoot
    $head = (git -C $repo rev-parse HEAD).Trim(); $parent = (git -C $repo rev-parse "HEAD~1").Trim()
    Set-Content "$T\deployed-from.txt" $parent -NoNewline -Encoding ascii        # (as if the last deploy was a commit ago)
    $o5 = & $d -To $T -NoRestart -Repair *>&1 | Out-String
    $chg = @(git -C $repo diff --name-only $parent $head -- README.md CHANGELOG.md static "*.py" | Where-Object { $_ -notmatch '^(tests|tools|installer)/' -and $(git -C $repo cat-file -e "${parent}:$_" 2>$null; $LASTEXITCODE -eq 0) }) | Select-Object -First 1
    $back = if ($chg) { (git -C $repo hash-object "$T\$chg").Trim() -eq (git -C $repo rev-parse "${parent}:$chg").Trim() } else { $true }
    Check "-Repair goes to the commit the last deploy put there, not on to HEAD" ($back -and (Get-Content "$T\deployed-from.txt" -Raw).Trim() -eq $parent) "$chg $o5"
    $o6 = & $d -To $T -NoRestart *>&1 | Out-String
    Check "...and the commit's own deploy then moves it on, with no alarm" ((Get-Content "$T\deployed-from.txt" -Raw).Trim() -eq $head -and $o6 -notmatch "Something other") $o6
    $o7 = & $d -To $T -NoRestart -Repair *>&1 | Out-String
    Check "-Repair with nothing wrong does nothing" ($o7 -match "already up to date") $o7
    $js = (Get-FileHash "$T\static\app.js").Hash
    Add-Content "$T\static\app.js" "`n// replaced by something else"
    $o8 = & $d -To $T -NoRestart -Repair *>&1 | Out-String
    Check "-Repair puts a replaced file back and says so" ((Get-FileHash "$T\static\app.js").Hash -eq $js -and $o8 -match "Something other than this deploy" -and $o8 -match "static/app\.js") $o8

    # --- not while an update or roll back is being carried out (the updater mirrors the folder, then checks it answers)
    $dat = "$T-data"; New-Item -ItemType Directory "$dat\updates" -Force | Out-Null
    Set-Content "$T\data-folder.txt" $dat
    Set-Content "$dat\updates\apply.json" "{}"
    Add-Content "$T\static\app.js" "`n// replaced mid-update"
    $o9 = & $d -To $T -NoRestart -NoWait *>&1 | Out-String
    Check "while an update waits to be carried out, nothing is touched" ($o9 -match "left alone this time" -and (Get-FileHash "$T\static\app.js").Hash -ne $js) $o9
    $task = Join-Path $PSScriptRoot "deploy_task.ps1"
    & $task -Run -Server $T -LogDir "$dat\logs" -NoNotify
    Check "...and the task's pass says so quietly (no log, one line)" (-not (Test-Path "$dat\logs\deploy-task.log") -and (Get-Content "$dat\logs\deploy-task-last.txt" -Raw) -match "left alone") (Get-Content "$dat\logs\deploy-task-last.txt" -Raw)
    Remove-Item "$dat\updates\apply.json"
    & $task -Run -Server $T -LogDir "$dat\logs" -NoNotify
    $lg = if (Test-Path "$dat\logs\deploy-task.log") { Get-Content "$dat\logs\deploy-task.log" -Raw } else { "" }
    Check "the task's pass afterwards puts it back, and logs what and why" ((Get-FileHash "$T\static\app.js").Hash -eq $js -and $lg -match "Something other than this deploy" -and $lg -match "static/app\.js") $lg
    Check "...and its one-line record says it acted" ((Get-Content "$dat\logs\deploy-task-last.txt" -Raw) -match "put back")
    $size = (Get-Item "$dat\logs\deploy-task.log").Length
    & $task -Run -Server $T -LogDir "$dat\logs" -NoNotify
    Check "a pass with nothing wrong adds nothing to the log" ((Get-Item "$dat\logs\deploy-task.log").Length -eq $size -and (Get-Content "$dat\logs\deploy-task-last.txt" -Raw) -match "already up to date")
    # --- a commit's deploy that meets an update: touches nothing, and runs by itself once the update is done
    Set-Content "$dat\updates\apply.json" "{}"
    Add-Content "$T\static\app.js" "`n// replaced mid-update, again"
    $o10 = & $d -To $T -NoRestart *>&1 | Out-String
    Check "a deploy that meets an update touches nothing and says it will run afterwards" ($o10 -match "runs by\s+itself" -and (Get-FileHash "$T\static\app.js").Hash -ne $js) $o10
    $o11 = & $d -To $T -NoRestart *>&1 | Out-String              # (a second commit meanwhile: no second waiter needed)
    Start-Sleep -Seconds 5
    Check "...and still hasn't while the update goes on" ((Get-FileHash "$T\static\app.js").Hash -ne $js)
    Remove-Item "$dat\updates\apply.json"
    $al = "$dat\logs\deploy-after-update.log"
    for ($i = 0; $i -lt 60 -and -not (Test-Path $al); $i++) { Start-Sleep -Milliseconds 500 }
    $alog = if (Test-Path $al) { Get-Content $al -Raw } else { "" }
    Check "...then does, once it's done, and writes down how it went" ((Get-FileHash "$T\static\app.js").Hash -eq $js -and $alog -match "static/app\.js") $alog
    Start-Sleep -Seconds 5
    Check "...once only, however many deploys met the update" (([regex]::Matches((Get-Content $al -Raw), "a deploy that waited")).Count -eq 1)

    # --- another session's staged change (several share this checkout): the files come from the commit archived,
    # never from git's staging area (audit 2026-12-11). In a scratch clone under %TEMP%, so nothing is ever staged
    # in this checkout: --shared reads this repo's objects and writes only its own; the index is filled from HEAD
    # with no working files, and this deploy_local.ps1 (as it is now) is put in the clone's tools\.
    $C = "$T-clone"
    git clone -q --shared --no-checkout $repo $C 2>&1 | Out-Null
    git -C $C read-tree HEAD
    New-Item -ItemType Directory "$C\tools" -Force | Out-Null
    Copy-Item $d "$C\tools\deploy_local.ps1"
    $cd = "$C\tools\deploy_local.ps1"
    $o12 = & $cd -To $T -NoRestart *>&1 | Out-String
    Check "(the scratch clone deploys HEAD as this checkout does: nothing to do)" ($o12 -match "already up to date") $o12
    git -C $C rm -q --cached browse.py                                      # (a staged deletion of a .py)
    $o13 = try { & $cd -To $T -NoRestart *>&1 | Out-String } catch { "THREW: $_" }
    Check "a .py another session has staged for deletion isn't pruned from the server, nor a restart asked for" ((Test-Path "$T\browse.py") -and $o13 -notmatch "browse\.py" -and $o13 -match "already up to date") $o13
    $blob = ("# staged, not committed`n" | git -C $C hash-object -w --stdin).Trim()
    git -C $C update-index --add --cacheinfo "100644,$blob,brand_new_module.py"   # (a staged new file)
    $o14 = try { & $cd -To $T -NoRestart *>&1 | Out-String } catch { "THREW: $_" }
    Check "a new file another session has staged doesn't fail the deploy, and isn't put on the server" ($o14 -notmatch "THREW|archive failed" -and -not (Test-Path "$T\brand_new_module.py") -and (Test-Path "$T\browse.py") -and $o14 -match "already up to date") $o14
} finally { Remove-Item $T, "$T-data", "$T-clone" -Recurse -Force -ErrorAction SilentlyContinue }
Write-Host $(if ($fails) { "$fails FAILED" } else { "All passed" })
exit $(if ($fails) { 1 } else { 0 })
