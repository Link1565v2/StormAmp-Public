<#
.SYNOPSIS
  Builds and signs the StormAmp Samsung TV app for both TVs, and can install it.

.DESCRIPTION
  Makes two signed builds of this folder's launcher with the Samsung signing profile:
    build\q60b\StormAmp.wgt    for the Tizen 6.5 TV (the square icon.png)
    build\ru7100\StormAmp.wgt  for the Tizen 5.0 TV (icon-ru7100.png as its icon.png)
  Samsung's packager asks for the certificate passwords each time (type them; they
  aren't shown, and nothing saves them). Answer N if it offers to save one.

  The profile's passwords are blanked in a temporary copy, and Tizen's
  default.profiles.path setting is pointed at it while signing, then put back as it
  was, even if the script stops or fails.

  With -Install it then installs each build on its TV (the TV must be on, and its
  Developer Mode host IP must be this PC).

  Your own values can go in sign-tv.json next to this script (git leaves it out):
    { "tizenStudio": "C:\\tizen-studio", "profile": "MyProfile",
      "q60b": "192.168.1.40", "ru7100": "192.168.1.41" }
  A parameter given on the command line wins over the file.

.EXAMPLE
  .\sign-tv.ps1
.EXAMPLE
  .\sign-tv.ps1 -Install
.EXAMPLE
  .\sign-tv.ps1 -Only q60b -Install -Q60BAddress 192.168.1.40
#>
param(
    [ValidateSet('both', 'q60b', 'ru7100')]
    [string]$Only = 'both',
    [switch]$Install,
    [string]$Q60BAddress,
    [string]$RU7100Address,
    [string]$SigningProfile,
    [string]$TizenStudio
)

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot

$local = @{}
$localFile = Join-Path $here 'sign-tv.json'
if (Test-Path $localFile) {
    (Get-Content -Raw $localFile | ConvertFrom-Json).PSObject.Properties | ForEach-Object { $local[$_.Name] = $_.Value }
}
function Pick($given, $key, $fallback) {
    if ($given) { return $given }
    if ($local[$key]) { return [string]$local[$key] }
    return $fallback
}
$TizenStudio = Pick $TizenStudio 'tizenStudio' $(if ($env:TIZEN_STUDIO) { $env:TIZEN_STUDIO } else { 'C:\tizen-studio' })
$SigningProfile = Pick $SigningProfile 'profile' ''
$Q60BAddress = Pick $Q60BAddress 'q60b' ''
$RU7100Address = Pick $RU7100Address 'ru7100' ''
if (-not $SigningProfile) { throw "Which signing profile? Give -SigningProfile, or ""profile"" in $localFile." }
$tizen = Join-Path $TizenStudio 'tools\ide\bin\tizen.bat'
$sdb = Join-Path $TizenStudio 'tools\sdb.exe'
foreach ($tool in $tizen, $sdb) {
    if (-not (Test-Path $tool)) { throw "Not found: $tool (is Tizen Studio in $TizenStudio? Set -TizenStudio or TIZEN_STUDIO.)" }
}

# The launcher's own files (icon.png is chosen per TV below).
$appFiles = 'config.xml', 'index.html', 'launcher.js', 'setup.js', 'launcher.css',
            'logo.png', 'logo-ink.png', 'logo-accent.png'
$builds = @(@(
    @{ Name = 'q60b';   Label = 'the Q60B (Tizen 6.5)';   Icon = 'icon.png';        Address = $Q60BAddress },
    @{ Name = 'ru7100'; Label = 'the RU7100 (Tizen 5.0)'; Icon = 'icon-ru7100.png'; Address = $RU7100Address }
) | Where-Object { $Only -eq 'both' -or $_.Name -eq $Only })

function Get-ProfilesPath {
    $line = & $tizen cli-config -l 2>$null | Where-Object { $_ -like 'default.profiles.path=*' } | Select-Object -First 1
    if (-not $line) { throw 'Could not read default.profiles.path from tizen cli-config.' }
    return $line.Substring('default.profiles.path='.Length).Trim()
}

$version = ([xml](Get-Content -Raw (Join-Path $here 'config.xml'))).widget.version
$realProfiles = Get-ProfilesPath
if (-not (Test-Path $realProfiles)) { throw "Profile file not found: $realProfiles" }
if ($realProfiles -like '*StormAmpSign-*') {
    throw "Tizen's profile path is still on an old temporary copy ($realProfiles). Put it back with: & '$tizen' cli-config '`"default.profiles.path=<the real profiles.xml>`"'"
}

$buildRoot = Join-Path $here 'build'
$tmp = Join-Path ([IO.Path]::GetTempPath()) ("StormAmpSign-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
Write-Host "StormAmp TV app $version, profile $SigningProfile"

try {
    # A copy of the profile with every saved password blanked, so the packager asks.
    $tmpProfiles = Join-Path $tmp 'profiles.xml'
    $text = [IO.File]::ReadAllText($realProfiles)
    $text = [regex]::Replace($text, 'password="[^"]*"', 'password=""')
    [IO.File]::WriteAllText($tmpProfiles, $text)
    & $tizen cli-config "`"default.profiles.path=$tmpProfiles`"" | Out-Null

    $n = 0
    foreach ($b in $builds) {
        $n++
        Write-Host ""
        Write-Host "=== $n of $($builds.Count): $($b.Label) ===" -ForegroundColor Cyan
        $stage = Join-Path $tmp "app-$($b.Name)"
        $out = Join-Path $tmp "out-$($b.Name)"
        New-Item -ItemType Directory -Path $stage, $out | Out-Null
        foreach ($f in $appFiles) { Copy-Item (Join-Path $here $f) $stage }
        Copy-Item (Join-Path $here $b.Icon) (Join-Path $stage 'icon.png')

        & $tizen package -t wgt -s $SigningProfile -o $out -- $stage
        $wgt = Join-Path $out 'StormAmp.wgt'
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path $wgt)) { throw "Signing $($b.Label) failed." }

        $dest = Join-Path $buildRoot $b.Name
        if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
        New-Item -ItemType Directory -Path $dest | Out-Null
        Copy-Item $wgt $dest
        Write-Host "Signed: $dest\StormAmp.wgt" -ForegroundColor Green
    }
}
finally {
    & $tizen cli-config "`"default.profiles.path=$realProfiles`"" | Out-Null
    Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
    $now = Get-ProfilesPath
    if ($now -ne $realProfiles) {
        Write-Warning "Tizen's profile path is $now, not $realProfiles. Put it back with: & '$tizen' cli-config '`"default.profiles.path=$realProfiles`"'"
    }
}

Write-Host ""
Write-Host "=== Signed ===" -ForegroundColor Green
foreach ($b in $builds) { Get-Item (Join-Path $buildRoot "$($b.Name)\StormAmp.wgt") | Format-Table FullName, Length, LastWriteTime -HideTableHeaders }

if (-not $Install) {
    Write-Host "To install, with the TV on:  .\sign-tv.ps1 -Install   (or the commands in README.md)"
    return
}

foreach ($b in $builds) {
    Write-Host ""
    Write-Host "=== Installing on $($b.Label) at $($b.Address) ===" -ForegroundColor Cyan
    if (-not $b.Address) { Write-Warning "No address for $($b.Label): give -$($b.Name)Address or ""$($b.Name)"" in $localFile."; continue }
    $target = "$($b.Address):26101"
    & $sdb connect $target
    & $tizen install -n StormAmp.wgt -s $target -- (Join-Path $buildRoot $b.Name)
    if ($LASTEXITCODE -ne 0) { Write-Warning "Install on $($b.Label) failed (exit $LASTEXITCODE)." }
}
