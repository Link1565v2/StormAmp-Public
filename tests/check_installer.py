"""Offline: the server's Windows installer (installer\\server.iss, installer\\build.ps1) registers the server as an
installed app the way the player's does — a Start menu entry that opens it, an Apps & Features entry with the name,
publisher, version and icon, an uninstaller that takes its Run value away, and the data folder left alone — and a
test build (-TestTray) can't be mistaken for, or take over, the real one. Read-only: it installs nothing.

The parts no script can see (the entry really appearing, the uninstall) are done by installing a test build:
    installer\\build.ps1 -TestTray  then  dist\\StormAmpServerSetup-test.exe

    python tests\\check_installer.py
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


def read(*parts):
    return open(os.path.join(ROOT, *parts), encoding="utf-8").read()


iss = read("installer", "server.iss")
build = read("installer", "build.ps1")
tray = read("tools", "tray", "StormAmp.cs")
plain = tray.replace("\\\\", "\\")        # (C# string literals: Local\StormAmpTestTray is Local\StormAmpTestTray)

# --- Apps & Features: the entry's own fields
setup = iss.split("[Setup]", 1)[1].split("\n[", 1)[0]
fields = dict(re.findall(r"^([A-Za-z]\w*)=(.*)$", setup, re.M))
check("an app id of its own, so upgrades replace the entry", "AppId" in fields and "AppGuid" in fields["AppId"])
check("the name is one define, used throughout", fields.get("AppName") == "{#AppTitle}"
      and fields.get("UninstallDisplayName") == "{#AppTitle}"
      and fields.get("AppVerName") == "{#AppTitle} {#AppVersion}")
check("StormAmp Server is the name it shows", re.search(r'#define\s+AppTitle\s+"StormAmp Server"', iss))
check("a publisher", fields.get("AppPublisher") == "StormAmp")
check("the version, in the entry and in the file", fields.get("AppVersion") == "{#AppVersion}"
      and fields.get("VersionInfoVersion") == "{#AppVersion}")
check("an icon for the entry", fields.get("UninstallDisplayIcon") == r"{app}\StormAmp.exe")
check("no admin: it installs for this Windows user", fields.get("PrivilegesRequired") == "lowest")
# Program Files (31 Dec 2026): admin asked for once, for the folder alone, never for Setup itself
adm, player = read("installer", "adminfolder.iss"), read("windows", "setup.iss")
check("both installers can make a folder that needs admin", '#include "adminfolder.iss"' in iss and '#include "..\\installer\\adminfolder.iss"' in player)
check("...through Windows' own question", '#define AdminVerb "runas"' in adm and "ShellExec('{#AdminVerb}'" in adm)
check("...Setup itself stays this user's", "PrivilegesRequired=lowest" in player)
check("...only a new or empty folder, or the program's own", "AdminHasThings(Dir) and not FileExists(AddBackslash(Dir) + Exe)" in adm
      and adm.index("Why := AdminRefused(") < adm.index("Result := MakeAsAdmin("))
check("...this user is given that folder, so updates don't ask", "/grant \"*' + Sid + ':(OI)(CI)M\"" in adm)
check("...the last thing the folder page asks", iss.index("'Move StormAmp?'") < iss.index("FolderReady(WizardDirValue, 'StormAmp.exe')"))
check("...never in a silent install", "FolderReady" not in iss.split("function SilentlyRefused", 1)[1].split("procedure InitializeWizard", 1)[0]
      and "if not WizardSilent then Result := FolderReady(" in player)
check("...and an empty one is taken away if Setup is closed", "procedure DeinitializeSetup" in adm and "RemoveDir(AdminMade)" in adm)
check("an upgrade closes the tray app first", fields.get("AppMutex") == "{#TrayMutex}" and fields.get("CloseApplications") == "yes")
check("the folder is asked for, and kept on an upgrade", fields.get("DisableDirPage") == "no" and fields.get("UsePreviousAppDir") == "yes")

icon = fields.get("SetupIconFile", "").replace("\\", os.sep)
icon = os.path.normpath(os.path.join(ROOT, "installer", icon)) if icon else ""
check("the installer's icon is a real .ico", bool(icon) and os.path.isfile(icon)
      and open(icon, "rb").read(4) == b"\x00\x00\x01\x00", icon)

# --- another folder chosen for one installed already moves it (30 Dec 2026; done for real on the StormWin test VM)
svc = read("tools", "tray", "StormAmpService.cs")
check("a move is settled before anything's installed", "OldApp := MovingFrom(WizardDirValue);" in iss and iss.index("OldApp := MovingFrom") < iss.index("'--moved-from \"' + OldApp"))
check("...says where from, for Settings > Move StormAmp to offer to remove it", "moved-from.txt'), Lines" in iss and 'MOVED = "moved-from.txt"' in read("moving.py"))
check("...the old uninstaller can't take the new install's entry away", "DeleteFile(AddBackslash(OldApp) + 'unins000.exe')" in iss)
check("...and never silently from under a service", "else if ServiceRunsFrom(MovingFrom(Dir)) then" in iss)
check("the service is only ever brought from the folder named", "if (!ServiceInfo.IsFor(from) ||" in svc and 'case "--repoint"' in svc and 'case "--moved-from"' in svc)
check("another data folder: it asks before moving", "case SuppressibleMsgBox('StormAmp''s data is in ' + OldData + ' now. Move it to '" in iss)
check("...starts on the old one, and leaves the move to the server", "then Lines[0] := OldData else" in iss and "--setup-move" in iss
      and "mover.asked(" in read("app.py"))
check("...and never moves it silently unless told to", "'{param:MOVEDATA|}') = '1'" in iss)
for f in ("moved-from.txt", "data-move-asked.json", "data-move.json", "data-move-files.json"):
    check(f"uninstalling takes {f}", f'Name: "{{app}}\\{f}"' in iss)

# --- every define has a default, and nothing uses one that isn't defined
defined = set(re.findall(r"#define\s+(\w+)", iss))
used = set(re.findall(r"\{#(\w+)\}", iss))
check("every define used has a default", used <= defined, f"not defined: {sorted(used - defined)}")

# --- the Start menu (and desktop) entries, and the tasks they hang on
icons = [ln for ln in iss.split("[Icons]", 1)[1].split("\n[", 1)[0].splitlines() if ln.startswith("Name:")]
start = [ln for ln in icons if "{userprograms}" in ln and "Service Mode" not in ln]
check("a Start menu entry for service mode, the way to turn it on and off",
      any("Service Mode" in ln and r"{app}\StormAmpService.exe" in ln and "--setup" in ln for ln in icons))
check("a Start menu entry", len(start) == 1 and r"{app}\StormAmp.exe" in start[0], str(start))
check("it's named after the app", bool(start) and "{#AppTitle}" in start[0])
check("a desktop entry too", any("{userdesktop}" in ln for ln in icons))
tasks = set(re.findall(r"^Name:\s*(\w+)", iss.split("[Tasks]", 1)[1].split("\n[", 1)[0], re.M))
check("Start menu, desktop and start-with-Windows are each a choice", tasks == {"startup", "startmenu", "desktopicon"}, str(sorted(tasks)))
check("every entry's task is one of them", {t for t in re.findall(r"Tasks:\s*(\w+)", iss)} <= tasks)

# --- start with Windows, and the uninstaller taking it away again
reg = iss.split("[Registry]", 1)[1].split("\n[", 1)[0]
run = [ln for ln in reg.splitlines() if "CurrentVersion\\Run" in ln]
check("start with Windows writes the Run value, for this user", any(
    "HKCU" in ln and 'ValueName: "{#RunValue}"' in ln and r"{app}\StormAmp.exe" in ln and "Tasks: startup" in ln for ln in run))
check("uninstalling takes the Run value away", any("uninsdeletevalue" in ln and "dontcreatekey" in ln for ln in run))
check("the installer offers to start it at the end", re.search(r"\[Run\]\s*\nFilename:\s*\"\{app\}\\StormAmp\.exe\"", iss))

# --- the data folder: asked for, written down, never inside the program folder, never removed
check("the data folder is written to data-folder.txt", "data-folder.txt" in iss and "SaveStringsToUTF8File" in iss)
check("a silent install must say where the data goes", "{param:DATA|}" in iss and "WizardSilent" in iss)
check("the data folder can't be in the program folder (or hold it)", iss.count("Within(") >= 3)
undel = iss.split("[UninstallDelete]", 1)[1].split("\n[", 1)[0]
check("uninstalling leaves the data where it is", "data-folder.txt" in undel and "DataPage" not in undel and "{app}\\cache" not in undel)
insdel = iss.split("[InstallDelete]", 1)[1].split("\n[", 1)[0]
check("an upgrade replaces the program's files", r"{app}\python" in insdel and r"{app}\*.py" in insdel)
check("nothing in the program folder is a data path", "logs" not in insdel and "settings.json" not in insdel)

# --- Setup closes a running StormAmp itself, rather than only asking the person to
check("Setup sees StormAmp running", "CheckForMutexes('{#TrayMutex}')" in iss and "function InitializeSetup" in iss)
check("it offers to close it and carry on", "StormAmp Server is still open." in iss and "Close StormAmp Server and carry on?" in iss and "MB_YESNO" in iss)
check("it closes it with StormAmp.exe --quit", "'--quit'" in iss and "ExtractTemporaryFile('StormAmp.exe')" in iss)
check("Setup carries its own tray app for that, uninstalled", 'Source: "{#Stage}\\StormAmp.exe"; Flags: dontcopy' in iss)
check("it waits for it to go, and says so if it won't", "CloseRunning" in iss and "right-click its icon in the system tray" in iss)
check("the tray app takes --quit", '"--quit"' in tray and "Quitter.Run()" in tray)
check("--quit asks through a named event and waits for the mutex to go",
      "EventWaitHandle.TryOpenExisting(Names.QuitEvent" in tray and "Mutex.TryOpenExisting(Names.Mutex" in tray)
check("the running tray watches for it and stops as Quit does",
      "quitAsked.WaitOne(0)" in tray and "quitWatch.Stop(); Quit();" in tray)
check("a test build's quit event is its own too",
      sorted(set(re.findall(r'QuitEvent = "([^"]+)"', plain))) == [r"Local\StormAmpTestTrayQuit", r"Local\StormAmpTrayQuit"])

# --- the data folder it offers: the one this PC already uses, wherever StormAmp is installed
check("it looks at this install's data-folder.txt first",
      "function DataAlreadyHere" in iss and "CurrentDataAt(WizardDirValue)" in iss)
check("then at the copy Windows has installed",
      "CurrentVersion\\Uninstall" in iss and "'InstallLocation'" in iss and "CurrentDataAt(Loc)" in iss)
check("then at an old %LOCALAPPDATA% one", "{localappdata}\\StormAmp')" in iss and "settings.json" in iss)
check("the page and a silent install both use it", iss.count("DataAlreadyHere") >= 3)
check("with none of those, it offers %LOCALAPPDATA%\\StormAmp Data",
      "DataPage.Values[0] := ExpandConstant('{localappdata}\\StormAmp Data')" in iss)
check("the name follows StormAmp Player and StormAmp Server", "'StormAmp Data'" in iss)

# --- a program folder is not a data folder (how a fresh start got written into the checkout, 2026-11-18)
check("a folder with app.py or .git in it, and no settings.json, is turned down",
      "function IsProgramFolder" in iss and "'app.py'" in iss and "'.git'" in iss)
check("an old copy whose data sits beside app.py is still allowed", "not FileExists(Dir + 'settings.json')" in iss)
check("the page says what to choose instead", "it''s a program folder, not a data folder" in iss)
check("a silent install is turned down too", iss.count("IsProgramFolder") >= 3)

# --- a silent install puts NOTHING on screen: the updater installs that way, with nobody there to click
# (2026-11-18: /SILENT showed the data folder's messages, which would hang an unattended update)
code = iss.split("[Code]", 1)[1]
check("a silent install is settled before anything can be shown",
      "function SilentlyRefused" in code and "if WizardSilent then" in code.split("function InitializeSetup", 1)[1])
check("it says why in the log and ends with 1",
      "Log('StormAmp: nothing was installed. ' + Why)" in code and "Result := False" in code)
check("the pages' own messages are never reached by one",
      "if WizardSilent then Exit;" in code.split("function NextButtonClick", 1)[1])
check("it checks the same things the pages do",
      all(w in code.split("function SilentlyRefused", 1)[1].split("end;", 1)[0]
          for w in ("Within(D, Dir)", "IsProgramFolder(D)", "CanWriteIn(Dir)", "CanWriteIn(D)", "{param:DATA|}")))
check("nothing is left that would stop and wait", "MsgBox(" in code
      and all("Suppressible" in ln or ln.strip().startswith(("//", "function", "if Suppressible"))
              for ln in code.splitlines() if "MsgBox(" in ln))
check("a silent install closes a running StormAmp without asking",
      "Result := CloseRunning;" in code and "closed the StormAmp that was running" in code)
early = code.split("function SilentlyRefused", 1)[1].split("procedure InitializeWizard", 1)[0]
check("nothing InitializeSetup runs expands {app}, which isn't set yet (a runtime error, even when silent)",
      "{app}" not in early and "WizardDirValue" not in early and "DataAlreadyHere" not in early)
check("a silent install without /DIR= uses the installed copy's folder, else the default",
      "InstalledAt" in early and "{autopf}" in early)
check("a silent install still works out the data folder for itself",
      "DataPage.Values[0] := DataAlreadyHere" in code and "function DataInstalledHere" in code)

# --- the Start menu entry opens the app: StormAmp.exe started again opens it (Windows app or browser), not just a message
second = tray.split("if (!first)", 1)[1].split("return;", 1)[0]
check("started again, it opens the app", "Opener.Open()" in second)
check("the tray's own Open StormAmp is still there", '"Open StormAmp"' in tray)

# --- a test build is a different app on this PC, and a different file
test = re.search(r"if \(\$TestTray\) \{ \$Define \+=(.*?)\}", build, re.S)
check("-TestTray overrides the names", bool(test))
over = dict(re.findall(r"'(\w+)=([^']*)'", test.group(1))) if test else {}
check("its app id, mutex, Run value, name and file are its own",
      set(over) == {"AppGuid", "TrayMutex", "RunValue", "AppTitle", "OutputName", "ServiceName"}, str(sorted(over)))
for k, v in over.items():
    real = re.search(r'#define\s+%s\s+"([^"]*)"' % k, iss)
    check(f"its {k} isn't the real one", bool(real) and real.group(1) != v, f"both {v}")
check("the test build's tray app is built with TESTTRAY", "/define:TESTTRAY" in build)
check("the names the test tray app uses are the ones the test installer sets",
      over.get("TrayMutex", "x") in plain and over.get("RunValue", "x") in plain)
check("the file is named after OutputName, so a test build can't overwrite the real installer",
      "$outName" in build and "OutputName=*" in build and 'dist\\$outName.exe' in build)

# --- the installer is built from what's committed, with the tests, and brings everything with it
check("built from the committed files, listed from the commit too", "git -C $root archive" in build and "ls-tree -r --name-only HEAD" in build
      and "git -C $root ls-files" not in build)
check("Python, the packages and FFmpeg are inside it", all(s in build for s in ("python-", "requirements.txt", "ffmpeg")))
check("the downloads are checked against their published SHA-256", "Get-FileHash" in build and "$PythonSha" in build)
check("the tests run with the bundled Python before it builds", r"tests\run_all.py" in build)
check("Inno Setup 6 is what builds it", "ISCC.exe" in build)

print(("FAILED: " + str(fails)) if fails else "The server installs and registers like an app: all checks passed")
sys.exit(1 if fails else 0)
