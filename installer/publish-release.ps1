# Makes AND publishes a StormAmp server release in one go (2026-12-23), then checks it the way a server will.
#
#   .\publish-release.ps1 -Version 1.0.2 -Notes "What's new, for the owner's Settings"
#   .\publish-release.ps1 -Version 1.1.0 -Beta -Notes "..."      a pre-release: only servers set to Beta take it
#   .\publish-release.ps1 -Version 1.0.2 -DryRun                 only the checks before building; nothing is made
#
# Publish the phone, watch and Windows apps first (gradlew publishApk, gradlew :wear:publishWearApk,
# windows\publish.ps1): the installer carries them as they are in apk\ and pcapp\. This looks at that.
#
# What it does, in order:
#   1. checks the three published apps are there, and not older than the code they're built from (it asks if they are);
#   2. runs release.ps1: builds, tests and signs (it asks for the key's passphrase), then commits "StormAmp <version>"
#      and tags v<version> here;
#   3. waits for the post-commit sync to put that commit on the public repository (it stops if the sync was stopped);
#   4. shows what will be published and ASKS - nothing goes out until you type y (or pass -Yes);
#   5. publishes the release on Link1565v2/StormAmp-Public with the installer, the signed list and its signature, and
#      the phone, watch and Windows app files (named by their versions) for anyone downloading by hand, and FFmpeg's
#      source, which its licence says goes beside the installer it's in (ffmpeg.json);
#   6. runs check_release.py on what is now on GitHub, with the whole installer downloaded and checked
#      (SHA-256), and says whether a server on the version before would take it.
# The signing key never leaves this PC. A release that fails the last check isn't removed: it tells you, and the
# fix is yours to choose (gh release delete, or edit and re-run installer\check_release.py --tag v<version>).
param([Parameter(Mandatory)][string]$Version, [string]$Notes = "", [switch]$Beta, [switch]$SkipTests,
      [switch]$DryRun, [switch]$Yes)
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$root = Split-Path $here
$repo = "Link1565v2/StormAmp-Public"
if ($Version -notmatch '^\d+(\.\d+){1,3}$') { throw "A version is numbers and dots, like 1.0.2" }
$cur = (Get-Content (Join-Path $root "VERSION") -Raw).Trim()
if ([version]$Version -le [version]$cur) { throw "$Version isn't newer than $cur" }
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw "The GitHub command line (gh) isn't installed" }
gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE) { throw "gh isn't signed in" }

# --- 1. the apps the installer will carry
$apps = @(
    @{ name = "Android app"; json = "apk\StormAmp.json";        file = "apk\StormAmp.apk";        code = @("android/app", "android/build.gradle.kts") },
    @{ name = "Watch app";   json = "apk\StormAmpWatch.json";   file = "apk\StormAmpWatch.apk";   code = @("android/wear") },
    @{ name = "Windows app"; json = "pcapp\StormAmpPlayer.json"; file = "pcapp\StormAmpSetup.exe"; code = @("windows/StormAmpPlayer") })
$old = @()
foreach ($a in $apps) {
    foreach ($f in @($a.json, $a.file)) {
        if (-not (Test-Path (Join-Path $root $f))) { throw "$($a.name): $f isn't there. Publish the app first." }
    }
    $built = (Get-Item (Join-Path $root $a.file)).LastWriteTimeUtc
    $changed = (git -C $root log -1 --format=%ct -- @($a.code)).Trim()
    if ($changed -and [DateTimeOffset]::FromUnixTimeSeconds([long]$changed).UtcDateTime -gt $built) {
        $old += "$($a.name): built $($built.ToLocalTime().ToString('d MMM HH:mm')), its code changed since"
    }
}
if ($old) {
    Write-Host "These apps look older than their code:"
    $old | ForEach-Object { Write-Host "  $_" }
    if (-not $Yes -and -not $DryRun) {
        if ((Read-Host "Release with them as they are? (y/N)") -notmatch '^[yY]') { throw "Stopped: publish the apps first." }
    }
}
$andro = Get-Content (Join-Path $root "apk\StormAmp.json") -Raw | ConvertFrom-Json
$watch = Get-Content (Join-Path $root "apk\StormAmpWatch.json") -Raw | ConvertFrom-Json
$win = Get-Content (Join-Path $root "pcapp\StormAmpPlayer.json") -Raw | ConvertFrom-Json
$extras = @(
    @{ from = "apk\StormAmp.apk";        as = "StormAmp-Android-$($andro.versionName).apk" },
    @{ from = "apk\StormAmpWatch.apk";   as = "StormAmp-Watch-$($watch.versionName).apk" },
    @{ from = "pcapp\StormAmpSetup.exe"; as = "StormAmp-Windows-App-Setup-$($win.version).exe" })
# StormAmp Server Setup for Linux, as linux-installer/packaging/make-packages.sh last built it: Setup's own version, not
# get.sh's, which is put on to it (and its TAG on to this release) only once they're published. (get.sh names the
# release it downloads from, so it keeps working whether or not a newer release has them.)
$lin = [regex]::Match((Get-Content (Join-Path $root "linux-installer\stormamp_setup\__init__.py") -Raw), '(?m)^VERSION = "(\S+)"').Groups[1].Value
# The Linux app (linux/StormAmpPlayer), as linux/publish.py last put it in linuxapp\: each package it has, if any.
$lj = Join-Path $root "linuxapp\StormAmpPlayer-linux.json"
if (Test-Path $lj) {
    $lv = (Get-Content $lj -Raw | ConvertFrom-Json).version
    foreach ($f in Get-ChildItem (Join-Path $root "linuxapp") -File | Where-Object { $_.Name -match '^StormAmpPlayer-(x64|arm64)\.(AppImage|deb|pkg\.tar\.xz)$' }) {
        $extras += @{ from = "linuxapp\$($f.Name)"; as = $f.Name -replace '^StormAmpPlayer-', "StormAmp-Linux-App-$lv-" }
    }
} else { Write-Host "Leaving out the Linux app: nothing in linuxapp\ (linux\publish.py)" }
foreach ($n in @("stormamp-server-setup_${lin}_all.deb", "stormamp-server-setup-$lin-1-any.pkg.tar.zst")) {
    if (Test-Path (Join-Path $root "linux-installer\dist\$n")) { $extras += @{ from = "linux-installer\dist\$n"; as = $n } }
    else { Write-Host "Leaving out $n`: it isn't in linux-installer\dist" }
}
if ($DryRun) {
    Write-Host "Dry run: StormAmp $cur -> $Version$(if ($Beta) { ' (beta)' }) would publish on $repo, with:"
    $extras | ForEach-Object { Write-Host "  $($_.as)" }
    Write-Host "Nothing was built, committed, tagged or published."
    return
}

# --- 2. build, sign, commit, tag (release.ps1)
$ra = @{ Version = $Version; Notes = $Notes }
if ($Beta) { $ra.Beta = $true }
if ($SkipTests) { $ra.SkipTests = $true }
& (Join-Path $here "release.ps1") @ra
if (-not $?) { throw "release.ps1 failed: nothing was published" }
$out = Join-Path $here "dist\release-$Version"
$ffsrc = (Get-Content (Join-Path $here "ffmpeg.json") -Raw | ConvertFrom-Json).source
foreach ($n in @("StormAmpServerSetup-$Version.exe", "stormamp-release.json", "stormamp-release.json.sig", "notes.md", $ffsrc)) {
    if (-not (Test-Path (Join-Path $out $n))) { throw "release.ps1 didn't leave $n in $out" }
}

# --- 3. the public repository has to have this commit before a release can be made from it
$main = (git -C $root rev-parse main).Trim()
$synced = Join-Path $root ".git\stormamp-public-synced"
$stopped = Join-Path $root ".git\stormamp-sync-STOPPED"
Write-Host "Waiting for the commit to reach $repo (up to 10 minutes)..."
$until = (Get-Date).AddMinutes(10)
while ($true) {
    if ((Test-Path $synced) -and ((Get-Content $synced -Raw).Trim() -eq $main)) { break }
    if (Test-Path $stopped) { throw "The public sync was stopped (see $stopped and .git\stormamp-sync.log). The release is built, committed and tagged here but NOT published." }
    if ((Get-Date) -gt $until) { throw "The public sync didn't finish in 10 minutes (.git\stormamp-sync.log). Built and tagged here, NOT published; run this again's last steps by hand, or wait and use the gh command release.ps1 printed." }
    Start-Sleep -Seconds 5
}
$pub = gh api "repos/$repo/commits/main" --jq ".commit.message" 2>&1
if ($LASTEXITCODE) { throw "Couldn't read $repo : $pub" }

# --- 4. say what will go out, and ask
$files = @((Join-Path $out "StormAmpServerSetup-$Version.exe"), (Join-Path $out "stormamp-release.json"), (Join-Path $out "stormamp-release.json.sig"), (Join-Path $out $ffsrc))
$tmp = Join-Path $out "apps"
New-Item -ItemType Directory -Force $tmp | Out-Null
foreach ($e in $extras) { $d = Join-Path $tmp $e.as; Copy-Item (Join-Path $root $e.from) $d -Force; $files += $d }
Write-Host ""
Write-Host "Ready to publish v$Version$(if ($Beta) { ' (pre-release)' }) on $repo from its main branch:"
$files | ForEach-Object { Write-Host ("  {0}  ({1:N1} MB)" -f (Split-Path $_ -Leaf), ((Get-Item $_).Length / 1MB)) }
Write-Host "Notes: $Notes"
if (-not $Yes) {
    if ((Read-Host "Publish it now? (y/N)") -notmatch '^[yY]') { Write-Host "Not published. Files are in $out"; return }
}

# --- 5. publish
$ga = @("release", "create", "v$Version", "--repo", $repo, "--target", "main", "--title", "StormAmp $Version", "--notes-file", (Join-Path $out "notes.md"))
if ($Beta) { $ga += "--prerelease" }
& gh @ga @files
if ($LASTEXITCODE) { throw "gh release create failed. If it half-made a release, look at: gh release list --repo $repo" }
Write-Host "Published v$Version."

# --- 6. look at it the way a server will, once GitHub's public list has it (1.0.3's took some minutes to: its cache)
$until = (Get-Date).AddMinutes(10)
while ((Get-Date) -lt $until) {
    try { if (@(Invoke-RestMethod "https://api.github.com/repos/$repo/releases" -Headers @{ Accept = "application/json" }).tag_name -contains "v$Version") { break } } catch { }
    Write-Host "Waiting for GitHub's list to show v$Version..."
    Start-Sleep -Seconds 30
}
python -I (Join-Path $here "check_release.py") --repo $repo --tag "v$Version" --from $cur --full
if ($LASTEXITCODE) {
    Write-Host ""
    Write-Host "!! v$Version is PUBLISHED but a server would NOT take it (above). It isn't removed."
    Write-Host "   To take it down:  gh release delete v$Version --repo $repo --cleanup-tag"
    exit 1
}
Write-Host "Done: servers on $cur will be offered $Version within 6 hours (or at Check Now)."
