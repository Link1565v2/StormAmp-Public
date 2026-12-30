"""Offline: service mode (tools\\tray\\StormAmpService.cs, the Windows service that runs the server).

What can be checked without admin: both programs build, the server saves what's only in memory on a clean stop, and
the rules that keep it safe are still in the source (built-in accounts refused, no password handled, one server per
port, the tray standing aside, the data folder left alone). A real service needs admin: see README, "Run as a Windows
service".

    python tests\\run_all.py service
"""
import os
import re
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


def src(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return f.read()


svc, info, tray, iss, deploy, app_py = (src("tools", "tray", "StormAmpService.cs"), src("tools", "tray", "ServiceInfo.cs"),
                                        src("tools", "tray", "StormAmp.cs"), src("installer", "server.iss"),
                                        src("tools", "deploy_local.ps1"), src("app.py"))

# --- both programs build, with the compiler that comes with Windows, as the real and the test build
csc = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe")
if os.path.exists(csc):
    t = os.path.join(ROOT, "tools", "tray")
    with tempfile.TemporaryDirectory() as d:
        for defs in ([], ["/define:TESTTRAY"]):
            r = subprocess.run([csc, "/nologo", "/target:exe", *defs, f"/out:{d}\\s.exe", "/reference:System.Core.dll",
                                "/reference:System.ServiceProcess.dll", f"{t}\\StormAmpService.cs", f"{t}\\ServiceInfo.cs"],
                               capture_output=True, text=True)
            check(f"the service builds {defs}", r.returncode == 0, r.stdout[-400:])
            r = subprocess.run([csc, "/nologo", "/target:winexe", *defs, f"/out:{d}\\t.exe", "/reference:System.Windows.Forms.dll",
                                "/reference:System.Drawing.dll", "/reference:System.Core.dll", "/reference:System.Web.Extensions.dll",
                                "/reference:System.ServiceProcess.dll", "/reference:System.Numerics.dll",
                                f"{t}\\StormAmp.cs", f"{t}\\ServiceInfo.cs", f"{t}\\Release.cs"],
                               capture_output=True, text=True)
            check(f"the tray app builds {defs}", r.returncode == 0, r.stdout[-400:])

# --- the account
check("built-in accounts are refused when it starts", "IsWellKnown(WellKnownSidType.LocalSystemSid)" in svc and "ServiceInfo.State() != \"Running\"" in svc)
check("...as a clean stop, so crash recovery doesn't retry it for ever", "ExitCode = 0;" in svc and "ExitCode = 1;" not in svc)
check("a built-in account never counts as set up", "!IsBuiltIn(Account)" in info)
for word in ("password=", "password =", "SecureString", "CredUI", "ReadPassword"):
    check(f"no password is handled ({word})", word.lower() not in svc.lower().replace("your windows password", ""))
check("sc is never given a password", "password=" not in svc.lower())

# --- Keep Plex Running
check("Keep Plex Running is off unless turned on", '(int)k.GetValue("KeepPlexRunning") == 1' in info)
check("...only ever runs the copy in Program Files", 'Combine(pf, @"Plex\\Plex Media Server\\Plex Media Server.exe")' in info)
check("...waits for two checks in a row", "++missing < 2" in svc)
check("...leaves Plex's own installer be", "KeepPlex.Updating" in svc and '"Plex-Media-Server"' in info)
check("...keeps Plex out of the server's job, so a restart never stops it",
      "Job.Add" not in svc[svc.index("void KeepPlexLoop()"):svc.index("// (only ever on the supervising thread")])
check("...the service stands back while a signed-in tray keeps Plex", "KeepPlex.KeeperSignedIn()) { missing = 0; continue; }" in svc)
check("...the tray holds the keeper mark in its own session", 'new Mutex(false, @"Local\\" + KeepPlex.KeeperName)' in tray)
check("...the service looks for it in each session", '@"Session\\" + s + @"\\" + KeeperName' in info)
check("...a hidden copy is handed over before one starts here", tray.index("HandOverPlex()) {") < tray.index("started it in this sign-in"))
check("...never two: nothing starts here if the hand-over didn't take", "if (!HandOverPlex()) { missing = 0; continue; }" in tray)
check("...Plex's own start at sign-in goes first", "!waited ||" in tray and "SignInWaitMs" in info)
check("...the hand-over closes cleanly first, then ends it", svc.index("PostMessage(w, 0x0010") < svc.index("p.Kill();"))
check("...the setting is read again right before Plex starts (StormKeeper's backups turn it off)",
      tray.index("if (!KeepPlex.On || KeepPlex.Updating || KeepPlex.RunningIn(me))") < tray.index("started it in this sign-in")
      and svc.index("if (!KeepPlex.On || KeepPlex.Running || KeepPlex.KeeperSignedIn())") < svc.index("started it (process"))
check("...and never touches Plex's own update service", '"Plex Update Service"' in svc)
check("...only the owner's account can ask for the hand-over", "EventWaitHandleAccessRule(WindowsIdentity.GetCurrent().User" in svc)
check("...the tray's tick is only there under the service", 'if (service)\r\n        {\r\n            var keepPlex' in open(os.path.join(ROOT, "tools", "tray", "StormAmp.cs"), encoding="utf-8", newline="").read())

# --- never two servers
check("the tray stays, as the service's icon", "readonly bool service = ServiceInfo.Active(AppDomain.CurrentDomain.BaseDirectory)" in tray)
check("...and never starts a server of its own then", "if (service) { WatchService(); return; }" in tray and
      tray.index("if (service) { WatchService(); return; }") < tray.index("string pyw = FindPythonw();"))
check("...closing it says the server keeps running", "Close Icon (Server Keeps Running)" in tray)
check("...its Restart goes through Windows", "ServiceInfo.Stop(60) && ServiceInfo.Start(60)" in tray)
check("...it doesn't start a second updater", "if (!service && File.Exists(Path.Combine(DataDir, @\"updates\\apply.json\")))" in tray)
check("...it gets out of an update's way, and comes back", "ReopenAfterUpdate()" in tray and "--reopen" in tray and "CloseIcons()" in tray)
check("setup starts it after switching to the service", svc.index("if (Admin.Run(\"--finish\")") < svc.index("(now the service's icon"))
check("setup keeps its sign-in entry", "RememberRun" not in svc)
check("the tray is closed before the service starts", svc.index("QuitTray())") < svc.index('Admin.Run("--finish")'))
check("the server is in a job, so a crashed host can't leave it on the port", "Job.Add(job, p.Handle)" in svc and "0x2000" in svc)
check("the server still refuses a port in use", 'allow_reuse_address = os.name != "nt"' in app_py)
check("the installer keeps the tray's sign-in entry under a service", "Tasks: startup; Check:" not in iss)

# --- restart, update, deploy
check("the server counts the service as its supervisor", '"stormampservice.exe"' in app_py)
check("the updater stops and starts the service", "ServiceInfo.Stop(60)" in tray and "ServiceInfo.Start(60)" in tray)
check("the updater shows no icon in session 0", "SessionId != 0" in tray)
check("whoever set it up can start and stop it without admin", "(A;;RPWPLCRC;;;" in svc)
check("it restarts itself after a crash", "actions= restart/5000" in svc and "failureflag" in svc)
check("the deploy restarts it through Windows", "$svc.Stop()" in deploy and "$svc.Start()" in deploy)
check("...only if the service is this server's", '-ieq (Join-Path $To "StormAmpService.exe")' in deploy)
check("no window is opened under a service", re.search(r"if under_service\(\):\s+raise ApiError\(409", app_py) is not None)

# --- the choice: at install, and on an existing install
check("the installer asks: tray or service", "CreateInputOptionPage" in iss and "Tray App Only" in iss and "Windows Service:" in iss)
check("...opening on how this copy runs now", "if ServiceHere then ModePage.SelectedValueIndex := 1" in iss)
check("...and it can switch either way", "'--setup on'" in iss and "'--setup off'" in iss)
check("...never in a silent install (updates keep how it runs)", iss.count("(not WizardSilent) and (ModePage.SelectedValueIndex") == 2)
check("the tray menu can add or remove the service", '"Run as a Windows Service..."' in tray and '"Stop Running as a Service..."' in tray
      and 'service ? "off" : "on"' in tray)
check("the Start menu entry adds or removes it", 'Parameters: "--setup"' in iss)
check("asking for what's already so changes nothing", 'want == "on" && active' in svc and 'want == "off" && !ServiceInfo.Exists' in svc)

# --- Open StormAmp: the Windows app if it's there
check("Open StormAmp uses the Windows app when installed", "Opener.Open()" in tray and "{6E1F3C52-8A0B-4D7E-9C41-57A3B0F2D8E6}_is1" in tray)
check("...and the same id as the Windows app's installer",
      "6E1F3C52-8A0B-4D7E-9C41-57A3B0F2D8E6" in src("windows", "setup.iss"))
check("...it's a choice", '"Open in Windows App"' in tray and "OpenInBrowser" in tray)
check("...the browser if it can't start", tray.index("catch (Exception) { }       // (the browser, then)") < tray.index("Process.Start(new ProcessStartInfo(Names.Url) { UseShellExecute = true });\n    }\n}"))
check("a test build never opens the real app", "STORMAMP_TEST_PLAYER" in tray)

# --- uninstall
check("uninstalling removes the service first", "function InitializeUninstall" in iss and "'--uninstall'" in iss)
check("...and stops if it can't", "Result := not ServiceExists" in iss)
check("the data folder is not removed", not re.search(r"(?i)delete.*\{code:|DelTree|data-folder\.txt.*filesandordirs", iss))
check("removing it only touches its own service", 'if (!ServiceInfo.IsFor(Paths.Dir)) { Paths.Log("That service belongs' in svc)

# --- a clean stop saves what's only in memory
sys.path.insert(0, os.path.join(ROOT, "tests"))
sys.path.insert(0, ROOT)
import _isolate  # noqa: E402,F401
import app  # noqa: E402

saved, ended = [], []
real_exit, real_places = app.os._exit, app.places
app.os._exit = ended.append
app.places = type("P", (), {"save": lambda self: saved.append(1)})()
app.clean_stop("a test")
check("a clean stop saves each player's last place", saved == [1])
check("...then ends", ended == [0])
saved.clear(), ended.clear()
app.places = type("P", (), {"save": lambda self: 1 / 0})()
app.clean_stop("a test where saving fails")
check("...and still ends if saving fails", ended == [0])
app.os._exit, app.places = real_exit, real_places

os.environ["STORMAMP_SERVICE"] = "1"
check("the server knows it's under the service", app.under_service())
del os.environ["STORMAMP_SERVICE"]
check("...and when it isn't", not app.under_service())

print("ALL OK" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
