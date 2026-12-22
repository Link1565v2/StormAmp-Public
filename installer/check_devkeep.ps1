# Proves, with real installers, that a development build can't take a server's own files back (2026-11-18).
#
#   .\check_devkeep.ps1                 both halves (two builds, a few minutes)
#   .\check_devkeep.ps1 -SkipControl    only the development build's half
#
# It builds TEST installers (build.ps1 -TestTray: "StormAmp Server (test)", its own app id, mutex and tray names,
# so it never closes, replaces or looks like the real StormAmp on this PC) and installs them, silently, into a
# folder of its own under %TEMP%, with a data folder of its own. Nothing of the real server is touched; it checks
# the real one is still answering before and after, where there is one. It uninstalls and clears up at the end.
#
# What it shows:
#   1. A development build (/DDevKeep=1), installed over a folder whose server files are "newer work" - changed
#      files, and one the build never had - leaves every one of them exactly as it found them, while the parts that
#      are the installer's own (Python, the tray app, VERSION) are put right again whatever was done to them.
#   2. The control: a published-style build (no DevKeep) over the same folder DOES replace them. So the test can
#      tell the difference, and a published installer still replaces everything, as it must.
param([switch]$SkipControl, [int]$RealPort = 8765)
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$fails = 0
function Check([string]$name, [bool]$ok, [string]$extra = "") {
    if (-not $ok) { $script:fails++ }
    Write-Host ("{0}  {1} {2}" -f $(if ($ok) { "PASS" } else { "FAIL" }), $name, $(if ($ok) { "" } else { $extra }))
}
function Hash([string]$p) { (Get-FileHash $p -Algorithm SHA256).Hash }
function RealUp { try { Invoke-WebRequest -Uri "http://127.0.0.1:$RealPort/" -TimeoutSec 3 -UseBasicParsing | Out-Null; $true } catch { $false } }
function RealTrays { @(Get-Process StormAmp -ErrorAction SilentlyContinue).Count }

$realBefore = RealUp; $traysBefore = RealTrays
$root = Join-Path ([IO.Path]::GetTempPath()) ("stormamp-devkeep-" + [Guid]::NewGuid().ToString("N").Substring(0, 8))
$app = Join-Path $root "app"; $data = Join-Path $root "data"
New-Item -ItemType Directory -Force $app, $data | Out-Null
$exe = Join-Path $here "dist\StormAmpServerSetup-test.exe"

function Install([string]$what) {
    $log = Join-Path $root "install-$what.log"
    $p = Start-Process $exe -Wait -PassThru -ArgumentList "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART",
        "/DIR=`"$app`"", "/DATA=`"$data`"", "/MERGETASKS=`"!startup,!startmenu,!desktopicon`"", "/LOG=`"$log`""
    if ($p.ExitCode) { throw "The $what install stopped with $($p.ExitCode): $log" }
}

try {
    # ---------- 1. a development build
    Write-Host "Building a development test installer…"
    & (Join-Path $here "build.ps1") -TestTray -SkipTests -Define "DevKeep=1" | Out-Null
    if (-not $?) { throw "The development test build failed" }
    Install "first"
    Check "a first install into an empty folder gets the server's own files too" ((Test-Path "$app\app.py") -and (Test-Path "$app\static\app.js") -and (Test-Path "$app\updates.py"))
    $builtVersion = (Get-Content "$app\VERSION" -Raw).Trim()
    $trayHash = Hash "$app\StormAmp.exe"

    # "newer work", as the deploy leaves it: two changed files, and one the build never had
    Add-Content "$app\browse.py" "`n# newer work the installer must not undo"
    Add-Content "$app\static\app.js" "`n// newer work the installer must not undo"
    Set-Content "$app\static\added-since.js" "// a file from a commit after the build"
    Set-Content "$app\added_since.py" "# a module from a commit after the build"
    $keep = @{}; foreach ($f in "browse.py", "static\app.js", "static\added-since.js", "added_since.py") { $keep[$f] = Hash "$app\$f" }
    # ...and damage to the installer's own parts, which it must put right
    $py = Get-ChildItem "$app\python" -Recurse -File -Filter *.py | Select-Object -First 1
    $pyWas = Hash $py.FullName
    Add-Content $py.FullName "`n# damage"
    $gone = Get-ChildItem "$app\python" -Recurse -File -Filter *.py | Select-Object -Skip 1 -First 1
    Remove-Item $gone.FullName
    Set-Content "$app\VERSION" "0.0.1" -NoNewline
    Set-Content "$app\StormAmp.exe" "not the tray app"

    Install "over-newer-work"
    foreach ($f in $keep.Keys) {
        Check "development build: $f is exactly as it was left" ((Test-Path "$app\$f") -and (Hash "$app\$f") -eq $keep[$f])
    }
    Check "...while its own Python file is put right" ((Hash $py.FullName) -eq $pyWas)
    Check "...a deleted Python file is back" (Test-Path $gone.FullName)
    Check "...VERSION is the build's again" ((Get-Content "$app\VERSION" -Raw).Trim() -eq $builtVersion) (Get-Content "$app\VERSION" -Raw)
    Check "...and the tray app is the build's again" ((Hash "$app\StormAmp.exe") -eq $trayHash)
    Check "...and it says what commit it was built from" ((Test-Path "$app\installed-from.txt") -and (Get-Content "$app\installed-from.txt" -Raw).Trim().Length -eq 40)

    # ---------- 2. the control: a published-style build replaces everything
    if (-not $SkipControl) {
        Write-Host "Building a published-style test installer (the control)…"
        & (Join-Path $here "build.ps1") -TestTray -SkipTests | Out-Null
        if (-not $?) { throw "The control test build failed" }
        Install "control"
        Check "control (published-style build): a changed file IS replaced" ((Hash "$app\browse.py") -ne $keep["browse.py"])
        Check "control: ...and so is the other" ((Hash "$app\static\app.js") -ne $keep["static\app.js"])
        Check "control: a file it never had is cleared away" (-not (Test-Path "$app\static\added-since.js") -and -not (Test-Path "$app\added_since.py"))
    }
} finally {
    $un = Join-Path $app "unins000.exe"
    if (Test-Path $un) { Start-Process $un -Wait -ArgumentList "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART" }
    Start-Sleep -Seconds 2
    Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue
}
Check "the real StormAmp on this PC was left alone" ((RealUp) -eq $realBefore -and (RealTrays) -eq $traysBefore) "up before: $realBefore, now: $(RealUp); trays before: $traysBefore, now: $(RealTrays)"
Write-Host $(if ($fails) { "$fails FAILED" } else { "All passed" })
exit $(if ($fails) { 1 } else { 0 })
