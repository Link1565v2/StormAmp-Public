# The development pathway as a real release (2026-11-18): builds a signed release into a folder on this PC and
# points a server here at it, so a build made here is offered in Settings > Server Updates and installs exactly
# as a published one would - without publishing it to GitHub and fetching it back.
#
#   .\dev-release.ps1                          build the next dev version and offer it to this PC's server
#   .\dev-release.ps1 -Version 1.0.0.7         that version instead of the next one
#   .\dev-release.ps1 -SkipTests               without running the tests with the bundled Python first
#   .\dev-release.ps1 -Point:$false            build it, but don't point the server at the folder
#   .\dev-release.ps1 -Server "D:\StormAmp Server"   an installed server somewhere other than C:\StormAmp Server
#   .\dev-release.ps1 -Notes "What changed"    notes, shown in Settings as a release's are
#
# It does NOT commit or tag: that's a real release's doing (release.ps1). A dev version is the VERSION file's
# with a fourth number on it (1.0.0 -> 1.0.0.1, then .2...), so it's newer than the release it was built from
# and older than the next real one.
#
# Nothing here is loosened: stormamp-release.json is signed with the project's own key
# (private\release-signing\stormamp-release-key.pem), and the server checks that signature and the installer's
# size and SHA-256 before it will install - the same checks a GitHub release goes through.
param([string]$Version = "", [string]$Notes = "A development build.", [switch]$SkipTests, [bool]$Point = $true,
      [string]$Server = "C:\StormAmp Server")
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$root = Split-Path $here
$feedDir = Join-Path $here "dist\local-feed"
$key = Join-Path $root "private\release-signing\stormamp-release-key.pem"
if (-not (Test-Path $key)) { throw "No signing key at ${key}: a release has to be signed, dev or not" }

# --- the next dev version: the VERSION file's with a fourth number, after any already in the folder
$base = (Get-Content (Join-Path $root "VERSION") -Raw).Trim()
if ($Version) {
    if ($Version -notmatch '^\d+(\.\d+){1,3}$') { throw "A version is numbers and dots, like 1.0.0.7" }
} else {
    $used = @(if (Test-Path $feedDir) {
        Get-ChildItem $feedDir -Filter "StormAmpServerSetup-*.exe" | ForEach-Object {
            if ($_.BaseName -match '^StormAmpServerSetup-(\d+(?:\.\d+){1,3})$' -and $Matches[1].StartsWith("$base.")) {
                [int]($Matches[1].Substring($base.Length + 1))
            }
        }
    })
    $next = 1; if ($used) { $next = ([int]($used | Measure-Object -Maximum).Maximum) + 1 }
    $Version = "$base.$next"
}
Write-Host "Building StormAmp $Version (a development build of $base)"

# (DevKeep: its installer leaves the server's own files alone - they are the deploy's on this PC - and only
# fills in missing ones; see [Files] in server.iss. So it cannot take newer work back, however long it waits.)
& (Join-Path $here "build.ps1") -Version $Version -SkipTests:$SkipTests -Define "DevKeep=1", "OutputName=StormAmpServerSetup-dev"
if (-not $?) { throw "The build failed: no release was made" }

# --- the release's files, signed as a real one is
New-Item -ItemType Directory -Force $feedDir | Out-Null
$exe = Join-Path $feedDir "StormAmpServerSetup-$Version.exe"
Copy-Item (Join-Path $here "dist\StormAmpServerSetup-dev.exe") $exe -Force
# (built and commit are signed with the rest: a server won't install a build older than files put straight
# onto it since, which would take them back - updates.py why_stale)
# (the commit these files ARE: the one build.ps1 archived when it started and stamped into the stage, not HEAD
# now - another session may have committed while it was building)
$builtFrom = (Get-Content (Join-Path $here "stage\installed-from.txt") -Raw).Trim()
$man = [ordered]@{ version = $Version; installer = "StormAmpServerSetup-$Version.exe"; size = (Get-Item $exe).Length
                   sha256 = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower(); notes = $Notes
                   built = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); commit = $builtFrom
                   commitAt = [int](git -C $root show -s --format=%ct $builtFrom).Trim(); keepsServerFiles = $true }
$manPath = Join-Path $feedDir "stormamp-release-$Version.json"
[IO.File]::WriteAllText($manPath, ($man | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
python -I (Join-Path $here "sign_release.py") $manPath $key
if ($LASTEXITCODE) { throw "Signing failed: no release was made" }

# --- the feed itself, in the shape GitHub serves (updates.py reads either without knowing the difference).
# (the manifest and signature are named as a release names them, whatever the file on disk is called, because
# that's what updates.py looks for; the installer keeps its own name, which the signed list gives)
function New-FeedAsset([string]$path, [string]$name) {
    @{ name = $name; size = (Get-Item $path).Length
       browser_download_url = ([Uri](Resolve-Path $path).Path).AbsoluteUri }
}
$rel = [ordered]@{
    tag_name = "v$Version"; draft = $false; prerelease = $false
    published_at = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"); body = $Notes
    assets = @((New-FeedAsset $exe (Split-Path $exe -Leaf)),
               (New-FeedAsset $manPath "stormamp-release.json"),
               (New-FeedAsset "$manPath.sig" "stormamp-release.json.sig"))
}
$feedPath = Join-Path $feedDir "releases.json"
$was = @(if (Test-Path $feedPath) { Get-Content $feedPath -Raw | ConvertFrom-Json })
$keep = @($was | Where-Object { $_.tag_name -ne "v$Version" })
$all = @(@($rel) + $keep | Select-Object -First 20)       # (the newest first, the last twenty kept)
# (a list even with one in it: ConvertTo-Json would make a lone one an object, and a feed is a list)
$json = "[" + (($all | ForEach-Object { $_ | ConvertTo-Json -Depth 6 }) -join ",") + "]"
[IO.File]::WriteAllText($feedPath, $json, (New-Object Text.UTF8Encoding $false))
$feedUrl = ([Uri](Resolve-Path $feedPath).Path).AbsoluteUri
Write-Host "Release files in $feedDir"

# --- point this PC's server at the folder (updates\feed.txt in its data folder)
if (-not $Point) { "To offer it to a server here, put this one line in its data folder as updates\feed.txt:"; "  $feedUrl"; return }
$dataFile = Join-Path $Server "data-folder.txt"
if (-not (Test-Path $dataFile)) { "No installed server found at $Server (-Server says where). Put this in its data folder as updates\feed.txt:"; "  $feedUrl"; return }
$data = (Get-Content $dataFile -First 1).Trim().Trim('"')
$data = [Environment]::ExpandEnvironmentVariables($data)
$updDir = Join-Path $data "updates"
New-Item -ItemType Directory -Force $updDir | Out-Null
[IO.File]::WriteAllText((Join-Path $updDir "feed.txt"), "$feedUrl`r`n", (New-Object Text.UTF8Encoding $false))
Write-Host "That server now looks here for new versions ($data\updates\feed.txt)."
Write-Host "Open Settings > Server Updates, or the tray's Check for Updates, and StormAmp $Version is there to install."
Write-Host "It can wait as long as it likes: its installer leaves the server's own files alone (they're the deploy's),"
Write-Host "so work committed after this build stays exactly as it is when this is installed."
