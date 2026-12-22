"""Offline: tools\\deploy_local.ps1 finds the server's data folder as the server does (review 2026-11-27).

Before it restarts a server it looks at that server's read-along queue, in its data folder. With no data-folder.txt it
looked in "StormAmp Data" beside the server's folder; the server itself (app.py _data_dir) then uses its own folder if
its settings.json is there, else %LOCALAPPDATA%\\StormAmp. So a queue there wasn't seen, and the server was restarted
under it.

Runs the real script (pwsh) against a throwaway folder under %TEMP%, as tools\\check_deploy.ps1 does: never the real
server. Nothing is restarted: no server runs from that folder.

    python tests\\run_all.py deploy_data
"""
import os
import shutil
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


script = os.path.join(ROOT, "tools", "deploy_local.ps1")
src = open(script, encoding="utf-8").read()
app_py = open(os.path.join(ROOT, "app.py"), encoding="utf-8").read()
check("the server's own order is still the one this was written against",
      app_py.index('os.path.join(HERE, "data-folder.txt")') < app_py.index('os.path.isfile(os.path.join(HERE, "settings.json"))')
      < app_py.index('return os.path.join(base, "StormAmp") if base'))
check("the script no longer looks beside the server's folder", 'Join-Path (Split-Path $To -Parent) "StormAmp Data"' not in src)

pwsh = shutil.which("pwsh")
if not pwsh or os.name != "nt":
    print("SKIP  no pwsh here: the script itself wasn't run")
    print("ALL OK" if not fails else f"{fails} FAILED")
    sys.exit(1 if fails else 0)

T = tempfile.mkdtemp(prefix="stormamp-deploydata-")
server, local = os.path.join(T, "server"), os.path.join(T, "localappdata")
QUEUED, IDLE = "Read-along has something queued", "isn't running, so there's nothing to restart"


def deploy():
    """A deploy that would restart (a .py differs each time), with %LOCALAPPDATA% pointed at the throwaway one."""
    with open(os.path.join(server, "app.py"), "a") as f:
        f.write("\n# not as committed\n")
    env = dict(os.environ, LOCALAPPDATA=local, NO_COLOR="1")
    env.pop("STORMAMP_NO_DEPLOY", None)
    r = subprocess.run([pwsh, "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-To", server, "-Port", "1"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=600)
    return r.stdout + r.stderr


def queue(folder, text):
    os.makedirs(os.path.join(folder, "readalong"), exist_ok=True)
    with open(os.path.join(folder, "readalong", "queue.json"), "w") as f:
        f.write(text)


try:
    os.makedirs(server)
    os.makedirs(local)
    open(os.path.join(server, "app.py"), "w").write("# stub\n")
    open(os.path.join(server, "deployed-at.txt"), "w").write("0")      # (a developer's server, with nothing chosen yet)
    # --- no data-folder.txt, settings.json beside app.py: the data is the server's own folder
    open(os.path.join(server, "settings.json"), "w").write("{}")
    queue(server, '["a book"]')
    queue(os.path.join(T, "StormAmp Data"), "[]")                       # (where it used to look: beside the server's folder)
    out = deploy()
    check("no data-folder.txt, settings.json in the server's folder: its queue there is seen", QUEUED in out and IDLE not in out, out[-600:])
    queue(server, "[]")
    out = deploy()
    check("...and an empty one there lets the restart go on", IDLE in out and QUEUED not in out, out[-600:])
    # --- nor settings.json: %LOCALAPPDATA%\StormAmp
    os.remove(os.path.join(server, "settings.json"))
    queue(server, '["left behind"]')                                    # (not the data folder any more: not looked at)
    queue(os.path.join(local, "StormAmp"), '["a book"]')
    out = deploy()
    check("no settings.json there either: the queue in %LOCALAPPDATA%\\StormAmp is seen", QUEUED in out and IDLE not in out, out[-600:])
    queue(os.path.join(local, "StormAmp"), "[]")
    out = deploy()
    check("...and an empty one there lets the restart go on", IDLE in out and QUEUED not in out, out[-600:])
    # --- data-folder.txt, as ever, comes first
    data = os.path.join(T, "data")
    open(os.path.join(server, "data-folder.txt"), "w").write(data + "\n")
    open(os.path.join(server, "settings.json"), "w").write("{}")
    queue(server, "[]")
    queue(data, '["a book"]')
    os.makedirs(os.path.join(data, "updates"))
    open(os.path.join(data, "updates", "prefs.json"), "w").write('{"developer": true}')
    out = deploy()
    check("data-folder.txt still comes first", QUEUED in out and IDLE not in out, out[-600:])
finally:
    shutil.rmtree(T, ignore_errors=True)

print("ALL OK" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
