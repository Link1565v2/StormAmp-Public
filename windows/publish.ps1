# Publishes StormAmp Player (2026-11-13): one StormAmpPlayer.exe, put in dist\StormAmp Player and in ..\pcapp with
# StormAmpPlayer.json (version, size, SHA-256), from where the server offers it to the apps already installed
# (app.py /api/app/windows: their updater, Updater.cs); and the installer, dist\StormAmpSetup.exe (setup.iss), in
# ..\pcapp too, for people who haven't the app yet (app.py /api/app/windows-setup.exe).
#   powershell -NoProfile -ExecutionPolicy Bypass -File windows\publish.ps1 [-Bump]
# -Bump: the version's last number up one first (StormAmpPlayer.csproj <Version>): an update only goes to the
# installed apps when its version is newer than theirs.
# Each version is signed (sign_player.py, with private\release-signing\windows-app-key.pem): the installed apps
# only take an update whose description is signed with that key (Updater.cs, audit 2026-11-17).
param([switch]$Bump)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$signKey = Join-Path (Split-Path -Parent $here) "private\release-signing\windows-app-key.pem"
if (-not (Test-Path $signKey)) { throw "No signing key at $signKey (installed apps take only signed updates)" }
$proj = Join-Path $here "StormAmpPlayer\StormAmpPlayer.csproj"
$xml = Get-Content $proj -Raw
if ($xml -notmatch "<Version>(\d+)\.(\d+)\.(\d+)</Version>") { throw "No <Version>x.y.z</Version> in $proj" }
$ver = "$($Matches[1]).$($Matches[2]).$($Matches[3])"
if ($Bump) {
  $new = "$($Matches[1]).$($Matches[2]).$([int]$Matches[3] + 1)"
  $xml = $xml -replace "<Version>$([regex]::Escape($ver))</Version>", "<Version>$new</Version>"
  [IO.File]::WriteAllText($proj, $xml)
  $ver = $new
}
$out = Join-Path $here "dist\StormAmp Player"
# (a running copy there: its file can be renamed out of the way, not written over)
$exe = Join-Path $out "StormAmpPlayer.exe"
if (Test-Path $exe) { try { [IO.File]::OpenWrite($exe).Close() } catch { Move-Item $exe "$exe.old-$(Get-Date -Format yyyyMMddHHmmss)" } }
dotnet publish (Join-Path $here "StormAmpPlayer") -c Release -r win-x64 --self-contained false `
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=none -o $out
if ($LASTEXITCODE) { throw "dotnet publish failed" }
Get-ChildItem $out -Filter *.xml | Remove-Item
$rel = Join-Path (Split-Path -Parent $here) "pcapp"
New-Item -ItemType Directory -Force $rel | Out-Null
# (the exe first, then its description: the server only offers it once both agree on the size)
Copy-Item $exe (Join-Path $rel "StormAmpPlayer.exe.tmp") -Force
Move-Item (Join-Path $rel "StormAmpPlayer.exe.tmp") (Join-Path $rel "StormAmpPlayer.exe") -Force
$f = Get-Item (Join-Path $rel "StormAmpPlayer.exe")
$sha = (Get-FileHash $f.FullName -Algorithm SHA256).Hash.ToLower()
$sig = (python -I (Join-Path $here "sign_player.py") $ver $f.Length $sha $signKey)
if ($LASTEXITCODE -or -not $sig) { throw "Signing StormAmp Player $ver failed" }
# the installer (setup.iss, Inno Setup 6): dist\StormAmpSetup.exe, for people who haven't the app yet
$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup 6 isn't installed (winget install JRSoftware.InnoSetup)" }
& $iscc /Q "/DAppVersion=$ver" (Join-Path $here "setup.iss")
if ($LASTEXITCODE) { throw "Inno Setup failed" }
$setup = Join-Path $here "dist\StormAmpSetup.exe"
Copy-Item $setup (Join-Path $rel "StormAmpSetup.exe.tmp") -Force
Move-Item (Join-Path $rel "StormAmpSetup.exe.tmp") (Join-Path $rel "StormAmpSetup.exe") -Force
$sf = Get-Item (Join-Path $rel "StormAmpSetup.exe")
@{ version = $ver; size = $f.Length; sha256 = $sha; setupSize = $sf.Length; signature = "$sig".Trim() } | ConvertTo-Json |
  Set-Content (Join-Path $rel "StormAmpPlayer.json") -Encoding ascii
"Published StormAmp Player $ver ($([math]::Round($f.Length / 1MB, 1)) MB; setup $([math]::Round($sf.Length / 1MB, 1)) MB) to $out and $rel"
