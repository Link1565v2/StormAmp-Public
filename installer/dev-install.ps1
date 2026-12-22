# The short development pathway (2026-11-18): build the installer from what's committed and install it on this
# PC, there and then. No release, no GitHub, nothing to publish and fetch back.
#
#   .\dev-install.ps1               build and install
#   .\dev-install.ps1 -SkipTests    without running the tests with the bundled Python first
#   .\dev-install.ps1 -WhatIfOnly   build only, and say what would be installed
#   .\dev-install.ps1 -Server "D:\StormAmp Server"   an installed server somewhere other than C:\StormAmp Server
#
# Use it when a change can't reach the server by a file copy (tools\deploy_local.ps1 says when): the tray app,
# or the bundled Python or FFmpeg. For the server's own .py and static files, and (2026-11-20) the phone and PC
# apps the server hands out, that copy is quicker and needs no install at all.
#
# For the whole update experience instead - the new version offered in Settings > Server Updates, fetched,
# checked and installed the way everyone else's server gets it - use .\dev-release.ps1.
param([switch]$SkipTests, [switch]$WhatIfOnly, [string]$Server = "C:\StormAmp Server", [int]$Port = 8765)
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$root = Split-Path $here

# (DevKeep: the installer leaves the server's own files alone - on this PC they are the deploy's - and only
# fills in missing ones; see [Files] in server.iss)
& (Join-Path $here "build.ps1") -SkipTests:$SkipTests -Define "DevKeep=1", "OutputName=StormAmpServerSetup-dev"
if (-not $?) { throw "The build failed: nothing was installed" }
$exe = Join-Path $here "dist\StormAmpServerSetup-dev.exe"
if (-not (Test-Path $exe)) { throw "No installer at $exe" }
$version = (Get-Content (Join-Path $root "VERSION") -Raw).Trim()

if ($WhatIfOnly) { "Built StormAmp ${version}: $exe (not installed)"; return }

# (the installer works out the data folder and the install folder from the StormAmp already here, and leaves
# the data folder alone; it stops the running server and starts the new one itself)
Write-Host "Installing StormAmp $version…"
$log = Join-Path ([IO.Path]::GetTempPath()) "stormamp-dev-install.log"
$p = Start-Process $exe -ArgumentList "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/LOG=`"$log`"" -Wait -PassThru
if ($p.ExitCode) { throw "The installer stopped with $($p.ExitCode). Its log: $log" }
Write-Host "Installed StormAmp $version. Installer log: $log"
# (the installer carries installed-from.txt, the commit it was built from, so the server says so itself)

# The installer closes the StormAmp that was running, and its [Run] entry is skipifsilent - so a silent
# install leaves it closed, with no tray icon and no server. (An update doesn't: the tray's own updater
# starts the new version itself.) So this starts it, as the Start menu entry does.
$app = Join-Path $Server "StormAmp.exe"
if (Get-Process StormAmp -ErrorAction SilentlyContinue) { Write-Host "StormAmp is already running."; return }
if (-not (Test-Path $app)) { Write-Warning "No $app to start: start StormAmp from the Start menu."; return }
Write-Host "Starting StormAmp…"
Start-Process $app
for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 750
    try {
        Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -TimeoutSec 2 -UseBasicParsing | Out-Null
        Write-Host "The server is up on port $Port, running StormAmp $version."
        # An install puts the built files on the server, so anything copied there since the build - a commit
        # made while it was building - is overwritten. Putting those back is exactly what the deploy does.
        & (Join-Path $root "tools\deploy_local.ps1") -To $Server -Port $Port
        return
    } catch { }
}
Write-Warning "StormAmp was started but the server hasn't answered in 30 s. Check the tray icon, and $log"
