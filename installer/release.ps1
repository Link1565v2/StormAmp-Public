# Makes a StormAmp server release (2026-11-13): the files a GitHub release needs for servers to update themselves
# (updates.py). Publish the phone, watch and Windows apps first (gradlew publishApk, gradlew :wear:publishWearApk,
# windows\publish.ps1): the installer carries them as they are in apk\ and pcapp\.
#
#   .\release.ps1 -Version 1.0.1 -Notes "What's new, for the owner's Settings"
#   .\release.ps1 -Version 1.1.0 -Beta -Notes "..."     a pre-release: only servers set to Beta take it
#
# It needs a clean git tree. It builds the installer from what's committed, as <version> (build.ps1, with its
# tests), signs it, and only once all that has worked writes VERSION, commits "StormAmp <version>" and tags
# v<version>; a build that fails leaves git as it was, so it can just be run again. It puts in
# installer\dist\release-<version>:
#   StormAmpServerSetup-<version>.exe, stormamp-release.json (version, installer, size, SHA-256, notes) and
#   stormamp-release.json.sig, signed with private\release-signing\stormamp-release-key.pem, and
#   ffmpeg-<version>-source.zip: the source of the FFmpeg in the installer, which its licence (the GPL) says goes beside it
#   (ffmpeg.json: downloaded once, about 335 MB, into installer\cache, and checked).
# Then it prints the `gh release create` that publishes them (run it yourself, once the repository is on GitHub and
# FEED in updates.py points at it).
param([Parameter(Mandatory)][string]$Version, [string]$Notes = "", [switch]$Beta, [switch]$SkipTests)
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$root = Split-Path $here
if ($Version -notmatch '^\d+(\.\d+){1,3}$') { throw "A version is numbers and dots, like 1.0.1" }
$cur = (Get-Content (Join-Path $root "VERSION") -Raw).Trim()
if ([version]$Version -le [version]$cur) { throw "$Version isn't newer than $cur" }
if (git -C $root status --porcelain) { throw "Commit or put away the changes in $root first: a release is what's committed" }
if (git -C $root tag -l "v$Version") { throw "There's a v$Version tag already" }
$key = Join-Path $root "private\release-signing\stormamp-release-key.pem"
if (-not (Test-Path $key)) { throw "No signing key at $key" }

# FFmpeg's source, before the long part: no release goes out without it
$ff = Get-Content (Join-Path $here "ffmpeg.json") -Raw | ConvertFrom-Json
$ffsrc = Join-Path $here "cache\$($ff.source)"
if (-not (Test-Path $ffsrc)) {
    Write-Host "Downloading $($ff.source)"
    New-Item -ItemType Directory -Force (Split-Path $ffsrc) | Out-Null
    $was = $ProgressPreference; $ProgressPreference = "SilentlyContinue"      # (its progress bar makes it many times slower)
    Invoke-WebRequest $ff.sourceUrl -OutFile "$ffsrc.part" -UseBasicParsing
    $ProgressPreference = $was
    Move-Item "$ffsrc.part" $ffsrc -Force
}
if ((Get-FileHash $ffsrc -Algorithm SHA256).Hash -ne $ff.sourceSha256) { throw "$ffsrc isn't the file ffmpeg.json lists (delete it to download it again)" }

# (built and signed first, committed and tagged after: a failed build used to leave the tag behind, audit 2026-11-17)
& (Join-Path $here "build.ps1") -Version $Version -SkipTests:$SkipTests
if (-not $?) { throw "The build failed: nothing was committed or tagged" }
$out = Join-Path $here "dist\release-$Version"
New-Item -ItemType Directory -Force $out | Out-Null
$exe = Join-Path $out "StormAmpServerSetup-$Version.exe"
Copy-Item (Join-Path $here "dist\StormAmpServerSetup.exe") $exe -Force
# (the commit build.ps1 archived and stamped into the stage: HEAD may have moved while it built)
$builtFrom = (Get-Content (Join-Path $here "stage\installed-from.txt") -Raw).Trim()
$man = [ordered]@{ version = $Version; installer = "StormAmpServerSetup-$Version.exe"; size = (Get-Item $exe).Length
                   sha256 = (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower(); notes = $Notes; beta = [bool]$Beta
                   built = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds(); commit = $builtFrom
                   commitAt = [int](git -C $root show -s --format=%ct $builtFrom).Trim() }
$manPath = Join-Path $out "stormamp-release.json"
[IO.File]::WriteAllText($manPath, ($man | ConvertTo-Json), (New-Object Text.UTF8Encoding $false))
python -I (Join-Path $here "sign_release.py") $manPath $key
if ($LASTEXITCODE) { throw "Signing failed: nothing was committed or tagged" }
Copy-Item $ffsrc (Join-Path $out $ff.source) -Force
Set-Content (Join-Path $out "notes.md") -Encoding utf8 @"
$Notes

**FFmpeg's source**

The server installer has FFmpeg $($ff.version) in it (``ffmpeg.exe`` and ``ffprobe.exe``): programs of their own, under the [GNU GPL, version 3](https://www.gnu.org/licenses/gpl-3.0.html). Their source, with that of the libraries in them, is **$($ff.source)** below. You don't need it to use StormAmp.
"@

# what was built is HEAD with VERSION set (build.ps1 -Version): that is what's committed and tagged now
if (git -C $root status --porcelain) { throw "$root changed while it was building: nothing was committed or tagged" }
Set-Content (Join-Path $root "VERSION") $Version -NoNewline -Encoding ascii
git -C $root add VERSION
if ($LASTEXITCODE) { git -C $root checkout -- VERSION; throw "git add failed: nothing was committed or tagged" }
git -C $root commit -q -m "StormAmp $Version"
if ($LASTEXITCODE) { git -C $root reset -q -- VERSION; git -C $root checkout -- VERSION; throw "git commit failed: nothing was committed or tagged" }
git -C $root tag -a "v$Version" -m "StormAmp $Version"
if ($LASTEXITCODE) { throw "Committed StormAmp $Version, but tagging it failed: run  git -C `"$root`" tag -a v$Version -m `"StormAmp $Version`"" }
Write-Host "Committed and tagged v$Version"
"Release files in $out"
""
"To publish it (after git push --follow-tags):"
"  gh release create v$Version `"$exe`" `"$manPath`" `"$manPath.sig`" `"$(Join-Path $out $ff.source)`" --title `"StormAmp $Version`" --notes-file `"$(Join-Path $out 'notes.md')`"$(if ($Beta) { ' --prerelease' })"
