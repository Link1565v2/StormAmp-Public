# Builds the StormAmp server's Windows installer (2026-11-13): installer\dist\StormAmpServerSetup.exe.
#
# Everything the server needs is inside it, so the PC it's installed on needs nothing else:
#   python\   Python 3.13 (Windows embeddable package, from python.org) with the packages in ..\requirements.txt
#   ffmpeg\   FFmpeg and ffprobe (Gyan's "essentials" build, GPL: its LICENSE comes with it, and SOURCE.txt says where its
#             source is; the version, and its source's address, are in ffmpeg.json)
#   the server's own files as committed in git (not your data, notes or keys), StormAmp.exe (the tray app),
#   and the apps it hands out (..\apk, ..\pcapp) as they're published now.
#
# Downloads are kept in installer\cache and each is checked against the SHA-256 its publisher lists (python.org's
# release page, the FFmpeg GitHub release, PyPI); a file that doesn't match is refused and deleted.
#
#   .\build.ps1                 build it
#   .\build.ps1 -SkipTests      without running the tests with the bundled Python first
#   .\build.ps1 -Define K=V     passed to Inno Setup (/DK=V)
#   .\build.ps1 -TestTray       a test build: its tray app and installer have names of their own (mutex, start-with-
#                               Windows value, registry, app id, "StormAmp Server (test)" in the Start menu and in
#                               Apps & Features, dist\StormAmpServerSetup-test.exe), so it never meets, takes over
#                               or looks like the real StormAmp on this PC
#   .\build.ps1 -Version 1.0.1  (tests) this version instead of the VERSION file's
param([switch]$SkipTests, [string[]]$Define = @(), [switch]$TestTray, [string]$Version = "")
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$root = Split-Path $here
$cache = Join-Path $here "cache"
$stage = Join-Path $here "stage"

$PythonVersion = "3.13.17"
$PythonZip = "python-$PythonVersion-embed-amd64.zip"
$PythonUrl = "https://www.python.org/ftp/python/$PythonVersion/$PythonZip"
$PythonSha = "9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38"    # (python.org's release page)
$Ffmpeg = Get-Content (Join-Path $here "ffmpeg.json") -Raw | ConvertFrom-Json    # (its SHA-256: the GitHub release's digest)

function Get-Checked([string]$url, [string]$name, [string]$sha) {
    $f = Join-Path $cache $name
    if (-not (Test-Path $f)) {
        Write-Host "Downloading $name"
        $tmp = "$f.part"
        Invoke-WebRequest $url -OutFile $tmp -UseBasicParsing
        Move-Item $tmp $f -Force
    }
    $got = (Get-FileHash $f -Algorithm SHA256).Hash.ToLower()
    if ($got -ne $sha) { Remove-Item $f; throw "$name isn't the file its publisher lists (SHA-256 $got, not $sha): deleted" }
    return $f
}

New-Item -ItemType Directory -Force $cache | Out-Null
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
New-Item -ItemType Directory $stage | Out-Null
$version = if ($Version) { $Version } else { (Get-Content (Join-Path $root "VERSION") -Raw).Trim() }
if ($TestTray) { $Define += @('TrayMutex=Local\StormAmpTestTray', 'RunValue=StormAmpTest', 'AppGuid=5C0F7D2E-9B41-4E3A-A8D6-0F2B7C91E453',
                               'AppTitle=StormAmp Server (test)', 'OutputName=StormAmpServerSetup-test', 'ServiceName=StormAmpTest') }

# --- the server's own files: exactly what's committed (git), less what only building and testing need
$dirty = git -C $root status --porcelain
if ($dirty) { Write-Warning "Uncommitted changes in $root are not in the installer (it takes what's committed):`n$($dirty -join "`n")" }
$skip = '^(android|windows|tizen|tests|tools|transcriber|libation-helper|branding|installer|linux-installer|ytmclient|tvsign|homeassistant/tests)/|^homeassistant/pytest\.ini$|^\.git|^run\.bat$|^CLAUDE\.md$'
$guideDocs = '^(android|android/wear|windows|linux|tizen|ytmclient|libation-helper|transcriber|linux-installer)/README\.md$'      # (kept: the guide page shows them, app.py GUIDE_DOCS)
# (the Samsung TV app's own files: the server signs and installs them, Settings › Devices › Samsung TV App, samsungtv.py)
$tvApp = '^tizen/(config\.xml|index\.html|launcher\.(js|css)|setup\.js|logo(-ink|-accent)?\.png|icon(-ru7100)?\.png)$'
$files = @(git -C $root ls-tree -r --name-only HEAD | Where-Object { $_ -notmatch $skip -or $_ -match $guideDocs -or $_ -match $tvApp })
$arch = Join-Path $cache "server-files.zip"
git -C $root archive --format=zip -o $arch HEAD -- @files     # (the committed bytes, not the working copies; listed from HEAD too, so a
                                                               # staged file of another session can't fail the build, 2026-12-11)
if ($LASTEXITCODE) { throw "git archive failed" }
Expand-Archive $arch $stage
Remove-Item $arch
if ($Version) { Set-Content (Join-Path $stage "VERSION") $Version -NoNewline -Encoding ascii }
# the commit these files are: installing puts them on a server, so whatever was copied onto that server since
# (tools\deploy_local.ps1) is overwritten, and this says from where. The deploy script measures its "an install
# is due" warning from it, and can tell when an install has taken a server back.
Set-Content (Join-Path $stage "installed-from.txt") (git -C $root rev-parse HEAD).Trim() -NoNewline -Encoding ascii
Write-Host "Server files: $($files.Count)"

# --- the tray app, built from the committed source
# (as tools\build_tray.bat, but into the stage: never over the StormAmp.exe that may be running in $root)
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$tray = Join-Path $cache "tray"
if (Test-Path $tray) { Remove-Item $tray -Recurse -Force }
git -C $root archive --format=zip -o "$tray.zip" HEAD -- tools/tray
if ($LASTEXITCODE) { throw "git archive (tools/tray) failed" }
Expand-Archive "$tray.zip" $tray; Remove-Item "$tray.zip"
$tray = Join-Path $tray "tools\tray"
$cdefs = @(if ($TestTray) { "/define:TESTTRAY" })
& $csc /nologo /target:winexe /optimize+ @cdefs "/out:$(Join-Path $stage 'StormAmp.exe')" "/win32icon:$tray\server.ico" "/resource:$tray\server.ico,tray.ico" `
    /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Core.dll /reference:System.Web.Extensions.dll /reference:System.ServiceProcess.dll /reference:System.Numerics.dll `
    (Join-Path $tray "StormAmp.cs") (Join-Path $tray "ServiceInfo.cs") (Join-Path $tray "Release.cs")
if ($LASTEXITCODE) { throw "The tray app didn't build" }
# (the Windows service, a choice: StormAmpService.exe --setup)
& $csc /nologo /target:exe /optimize+ @cdefs "/out:$(Join-Path $stage 'StormAmpService.exe')" "/win32icon:$tray\server.ico" `
    /reference:System.Core.dll /reference:System.ServiceProcess.dll (Join-Path $tray "StormAmpService.cs") (Join-Path $tray "ServiceInfo.cs")
if ($LASTEXITCODE) { throw "The service didn't build" }
# (Pay Back on Tidal's helper, tidal\StormAmpTidal.exe: windows\TidalMirror, from the committed source. It needs the .NET 8
# Desktop Runtime and WebView2 on the PC it runs on, as the Windows app does; the tray app starts it)
$tm = Join-Path $cache "tidalmirror"
if (Test-Path $tm) { Remove-Item $tm -Recurse -Force }
git -C $root archive --format=zip -o "$tm.zip" HEAD -- windows/TidalMirror windows/StormAmpPlayer/app.ico
if ($LASTEXITCODE) { throw "git archive (windows/TidalMirror) failed" }
Expand-Archive "$tm.zip" $tm; Remove-Item "$tm.zip"
dotnet publish (Join-Path $tm "windows\TidalMirror") -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true `
    -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=none -o (Join-Path $stage "tidal") --nologo -v q
if ($LASTEXITCODE) { throw "The Tidal helper (windows\TidalMirror) didn't build" }

# --- the apps it hands out, as published now
foreach ($d in "apk", "pcapp") {
    if (Test-Path (Join-Path $root $d)) { Copy-Item (Join-Path $root $d) (Join-Path $stage $d) -Recurse }
    else { Write-Warning "No $d\ yet: this installer's server won't offer that app until one is published" }
}

# --- Python, and the packages
$py = Join-Path $stage "python"
Expand-Archive (Get-Checked $PythonUrl $PythonZip $PythonSha) $py
$pth = Get-ChildItem $py -Filter "python*._pth" | Select-Object -First 1
# (sys.path: Python's own, its site-packages, and the folder above: the server's files)
Set-Content $pth.FullName "$($pth.BaseName).zip`r`n.`r`nLib\site-packages`r`n..`r`nimport site" -NoNewline -Encoding ascii
$wheels = Join-Path $cache "wheels"
New-Item -ItemType Directory -Force $wheels | Out-Null
$req = Join-Path $root "requirements.txt"
$pip = @("--disable-pip-version-check", "--no-input")
$plat = @("--only-binary=:all:", "--platform", "win_amd64", "--python-version", "3.13", "--implementation", "cp", "--require-hashes")
python -I -m pip download @pip @plat -r $req -d $wheels
if ($LASTEXITCODE) { throw "Couldn't get the packages in requirements.txt" }
python -I -m pip install @pip @plat --no-index --find-links $wheels -r $req --target (Join-Path $py "Lib\site-packages") --no-compile
if ($LASTEXITCODE) { throw "Couldn't put the packages in the bundled Python" }
& (Join-Path $py "python.exe") -c "import numpy, cryptography.hazmat.primitives.asymmetric.padding, ytmusicapi, sqlite3, ctypes, ssl; print('Bundled Python', __import__('sys').version.split()[0], 'has numpy', numpy.__version__)"
if ($LASTEXITCODE) { throw "The bundled Python can't load what the server needs" }

# --- FFmpeg
$ffz = Get-Checked $Ffmpeg.url $Ffmpeg.zip $Ffmpeg.sha256
$fft = Join-Path $cache "ffmpeg-unpacked"
if (Test-Path $fft) { Remove-Item $fft -Recurse -Force }
Expand-Archive $ffz $fft
$ffd = Join-Path $stage "ffmpeg"
New-Item -ItemType Directory $ffd | Out-Null
$top = Get-ChildItem $fft -Directory | Select-Object -First 1
Copy-Item (Join-Path $top.FullName "bin\ffmpeg.exe"), (Join-Path $top.FullName "bin\ffprobe.exe") $ffd
Copy-Item (Join-Path $top.FullName "LICENSE") (Join-Path $ffd "LICENSE.txt")
Copy-Item (Join-Path $top.FullName "README.txt") (Join-Path $ffd "README.txt") -ErrorAction SilentlyContinue
Remove-Item $fft -Recurse -Force
# (the GPL, version 3, section 6: whoever gives the programs out says where their source is, and keeps it there)
Set-Content (Join-Path $ffd "SOURCE.txt") -Encoding ascii @"
FFmpeg $($Ffmpeg.version) (ffmpeg.exe and ffprobe.exe), from https://ffmpeg.org, as built by Gyan Doshi (https://www.gyan.dev/ffmpeg/builds).
They are programs of their own, not part of StormAmp, and under the GNU General Public License, version 3: see LICENSE.txt.
FFmpeg is a trademark of Fabrice Bellard.

Their source code, with that of the libraries in them, is $($Ffmpeg.source), free, beside the installer of the StormAmp version
they came with: https://github.com/Link1565v2/StormAmp-Public/releases
"@
$ffsays = & (Join-Path $ffd "ffmpeg.exe") -hide_banner -version | Select-Object -First 1
if ($ffsays -notlike "ffmpeg version $($Ffmpeg.version)-*") { throw "The bundled FFmpeg doesn't run, or isn't $($Ffmpeg.version): $ffsays" }
$ffsays

# --- the tests, with the bundled Python
if (-not $SkipTests) {
    & (Join-Path $py "python.exe") (Join-Path $root "tests\run_all.py")
    if ($LASTEXITCODE) { throw "The tests didn't pass with the bundled Python" }
}

# --- nothing of the PC it was built on (2026-12-23): Python's caches, made by the checks above (each names this stage's
# folder), and pip's launchers in site-packages\bin (each names this PC's own Python, so they'd work nowhere else; unused)
Get-ChildItem $stage -Recurse -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force
$pipBin = Join-Path $py "Lib\site-packages\bin"
if (Test-Path $pipBin) { Remove-Item $pipBin -Recurse -Force }

# --- the installer
$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup 6 isn't installed (winget install JRSoftware.InnoSetup)" }
$defs = @("/DAppVersion=$version", "/DStage=$stage") + ($Define | ForEach-Object { "/D$_" })
& $iscc /Q @defs (Join-Path $here "server.iss")
if ($LASTEXITCODE) { throw "Inno Setup failed" }
# (server.iss names the file after OutputName, so a test build never overwrites the real installer)
$outName = @($Define | Where-Object { $_ -like 'OutputName=*' })[-1] -replace '^OutputName=', ''
if (-not $outName) { $outName = "StormAmpServerSetup" }
$out = Join-Path $here "dist\$outName.exe"
"Built StormAmp server $version installer: $out ({0:N1} MB)" -f ((Get-Item $out).Length / 1MB)
