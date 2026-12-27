"""StormAmp Server Setup on the command line, for a machine with no screen (a NAS, a server reached over ssh).
The same settings and steps as the window: see `stormamp-server-setup --help`."""
import argparse
import copy
import getpass
import os
import shutil
import subprocess
import sys

from . import VERSION, core, updates


def ask(prompt, default="", check=None):
    """Asks until the answer passes check (which returns an error or None). Enter keeps the default."""
    while True:
        shown = " [%s]" % default if default not in ("", None) else ""
        try:
            v = input("%s%s: " % (prompt, shown)).strip()
        except EOFError:
            print()
            raise SystemExit(1)
        v = v or ("" if default is None else str(default))
        err = check(v) if check else None
        if not err:
            return v
        print("  " + err)


def yes(prompt, default=False):
    v = ask(prompt + (" (Y/n)" if default else " (y/N)"), "",
            lambda v: None if v.lower() in ("", "y", "yes", "n", "no") else "Answer y or n.")
    return default if not v else v.lower().startswith("y")


def choose(prompt, options, default=0):
    for i, o in enumerate(options, 1):
        print("  %d. %s" % (i, o))
    v = ask(prompt, str(default + 1),
            lambda v: None if v.isdigit() and 1 <= int(v) <= len(options) else "Choose 1-%d." % len(options))
    return int(v) - 1


def ask_folder(title, why, e, default_target, default_mount, passwords, optional=True, key=""):
    print("\n== %s ==\n%s" % (title, why))
    e = dict(e)
    if optional:
        e["enabled"] = yes("%s?" % core.ADD_FOLDER[key].capitalize().replace("plex's", "Plex's"), bool(e.get("enabled")))
        if not e["enabled"]:
            return e
    sh = e.get("share") or {}
    is_share = choose("Where is it?", ["A folder on this machine", "A network share (SMB or NFS)"],
                      1 if sh else 0) == 1
    if is_share:
        kind = "nfs" if choose("Share type?", ["SMB (Windows, Samba, most NAS)", "NFS"],
                               1 if sh.get("kind") == "nfs" else 0) else "smb"
        sh = dict(sh, kind=kind)
        sh["server"] = ask("Server (a name like nas.local or an address)", sh.get("server", ""), core.check_host)
        sh["port"] = ask("Port (optional; usual: %d)" % core.SHARE_PORTS[kind], sh.get("port", ""), core.check_port)
        sh["path"] = ask("Exported folder, e.g. /volume1/music" if kind == "nfs" else "Share name, e.g. Music",
                         sh.get("path", ""), lambda v: core.check_share(dict(sh, path=v)).get("path"))
        if kind == "smb":
            sh["username"] = ask("Username (empty for a share anyone can open)", sh.get("username", ""),
                                 lambda v: core.check_share(dict(sh, username=v)).get("username"))
            sh["domain"] = ask("Domain or workgroup (optional)", sh.get("domain", ""),
                               lambda v: core.check_share(dict(sh, domain=v)).get("domain"))
        else:
            sh["username"] = sh["domain"] = ""
        sh["mountPoint"] = ask("Mount it at", sh.get("mountPoint") or default_mount,
                               lambda v: core.check_path(v, "Where to mount it"))
        if sh["username"]:
            saved = bool((e.get("share") or {}).get("username"))
            while True:
                pw = getpass.getpass("Password%s: " % (" (Enter keeps the saved one)" if saved else ""))
                if pw or saved:
                    break
                print("  Type the password.")
            if pw:
                passwords[sh["mountPoint"]] = pw
        e["share"] = sh
    else:
        e["share"] = None
        host = e.get("host", "")
        if key == "plexdata" and not host:
            host = core.find_plex_data() or ""
            print("Found Plex's data folder." if host else "Plex's data folder wasn't found on this machine.")
        e["host"] = ask("Folder on this machine", host, lambda v: core.check_path(v, "The folder"))
        if key == "plexdata":
            e["host"] = core.plex_data_folder(e["host"])
    if not optional and default_target == "/data":
        return e                     # always /data, and always written to
    e["target"] = ask("Folder inside StormAmp", e.get("target") or default_target,
                      lambda v: core.check_path(v, "The folder inside StormAmp"))
    e["readOnly"] = yes("Read only (StormAmp can't change anything in it)?", bool(e.get("readOnly")))
    return e


UPDATE_MODES = ["Don't look", "Look each day and tell me", "Look each day and install it"]


def check_hour(v):
    return None if str(v).isdigit() and int(v) <= 23 else "A number from 0 to 23."


def interactive(s):
    passwords = {}
    print("StormAmp Server Setup %s. Press Enter to keep what's in [brackets].\n" % VERSION)
    s["installFolder"] = os.path.expanduser(ask("Install folder (compose file, settings, StormAmp's source)",
                                                s["installFolder"], lambda v: core.check_path(os.path.expanduser(v),
                                                                                              "The install folder")))
    if not s["folders"]["data"]["host"]:
        s["folders"]["data"]["host"] = os.path.join(s["installFolder"], "data")
    for key, title, target, _ro, why in core.FOLDERS:
        s["folders"][key] = ask_folder(title, why, s["folders"][key], target, "/mnt/stormamp/" + key, passwords,
                                       optional=key != "data", key=key)
    extra = []
    for i, e in enumerate(s.get("extra") or []):
        print("\nOther folder %d: %s -> %s" % (i + 1, core.host_folder(e), e["target"]))
        if yes("Keep it?", True):
            extra.append(ask_folder("Other Folder %d" % (i + 1), "", e, e["target"],
                                    "/mnt/stormamp/other%d" % (i + 1), passwords, optional=False))
    while yes("\nAdd another folder (a Tidarr or downloads folder, say)?", False):
        n = len(extra) + 1
        extra.append(ask_folder("Other Folder %d" % n, "", {}, "/other%d" % n, "/mnt/stormamp/other%d" % n,
                                passwords, optional=False))
    s["extra"] = extra
    keys = [k for k, _l in core.MV_PLACES]
    print("\nWhere music videos go once they're downloaded (yt-dlp) or moved out of the music folder (Tidarr):\n"
          "Separate Folder is the Music Videos folder above; Alongside The Music puts each beside its song in the\n"
          "Music folder; Choose In StormAmp leaves it to StormAmp's Settings > Folders.")
    s["mvPlace"] = keys[choose("Music videos go in", [lbl for _k, lbl in core.MV_PLACES],
                               keys.index(s.get("mvPlace", "")) if s.get("mvPlace", "") in keys else 0)]

    print("\n== Settings ==")
    s["port"] = int(ask("Port StormAmp answers on (usual: 8765)", s["port"], lambda v: core.check_port(v, False)))
    s["timeZone"] = ask("Time zone", s["timeZone"], lambda v: core.check_settings(dict(s, timeZone=v)).get("timeZone"))
    s["hostNames"] = ask("Machine names you open it by, commas between (optional)", s["hostNames"])
    if yes("Give Plex's address (only when Plex runs on this machine)?", bool(s["plex"].get("host"))):
        p = s["plex"]
        p["scheme"] = ["http", "https"][choose("http or https?", ["http", "https"], 1 if p.get("scheme") == "https" else 0)]
        p["host"] = ask("Plex's address on your network (not 127.0.0.1)", p.get("host", ""), core.check_host)
        p["port"] = ask("Port (optional; usual: 32400)", p.get("port", ""), core.check_port)
    else:
        s["plex"] = {"scheme": "http", "host": "", "port": ""}
    srcs = ["github", "folder", "image"]
    s["source"] = srcs[choose("Where does StormAmp come from?",
                              ["Its source on GitHub (built here)", "A folder of its source (built here)",
                               "A published Docker image"], srcs.index(s["source"]))]
    if s["source"] == "folder":
        s["sourceFolder"] = ask("Source folder (with the Dockerfile)", s["sourceFolder"],
                                lambda v: core.check_settings(dict(s, sourceFolder=v)).get("sourceFolder"))
    elif s["source"] == "image":
        s["image"] = ask("Image", s["image"], lambda v: core.check_settings(dict(s, image=v)).get("image"))
    if core.has_systemd():
        first = not s["offered"]
        s["service"] = yes("Run StormAmp as a system service (it starts with this machine either way; this way systemctl "
                           "looks after it too)?", s["service"] or first)
        if s["source"] != "folder":
            modes = ["off", "tell", "auto"]
            s["updates"] = modes[choose("When there's a newer StormAmp?", UPDATE_MODES,
                                        1 if first else modes.index(s["updates"]))]
            if s["updates"] != "off":
                s["updateHour"] = int(ask("Hour of the day to look (0 to 23)", s["updateHour"], check_hour))
        s["offered"] = True
    return s, passwords


def print_errors(errs):
    for k, v in sorted(errs.items()):
        print("  %s: %s" % (k, v))


def main(argv=None):
    ap = argparse.ArgumentParser(prog="stormamp-server-setup", description=(
        "Puts StormAmp's server in Docker on this machine and looks after it. With no command and a screen, "
        "the window opens."))
    ap.add_argument("--version", action="version", version=VERSION)
    ap.add_argument("--install-folder", help="the install folder (default: the one used last, or %s)"
                    % core.DEFAULT_INSTALL)
    sub = ap.add_subparsers(dest="cmd")
    sub.add_parser("setup", help="ask for the folders and settings, then save and start StormAmp")
    p = sub.add_parser("install-docker", help="install Docker and its compose plugin")
    p.add_argument("--docker-repo", action="store_true", help="Docker's own packages (Debian/Ubuntu)")
    p.add_argument("--no-group", action="store_true", help="don't add me to the docker group")
    sub.add_parser("status", help="say whether Docker and StormAmp are running")
    sub.add_parser("start", help="start StormAmp")
    sub.add_parser("stop", help="stop StormAmp")
    sub.add_parser("restart", help="restart StormAmp")
    sub.add_parser("update", help="fetch or pull the newest StormAmp and start it")
    p = sub.add_parser("check-updates", help="look for a newer StormAmp")
    p.add_argument("--scheduled", action="store_true", help=argparse.SUPPRESS)
    p = sub.add_parser("updates", help="choose what happens each day: off, tell (look and say) or auto (install it)")
    p.add_argument("mode", choices=["off", "tell", "auto"])
    p.add_argument("--at", type=int, metavar="HOUR", help="the hour to look, 0 to 23 (default: 4)")
    sub.add_parser("update-setup", help="update StormAmp Server Setup itself")
    p = sub.add_parser("setup-updates", help="Setup's own updates: off, tell (say so when it's opened) or auto (install "
                                             "them by itself)")
    p.add_argument("mode", choices=updates.SETUP_MODES)
    p = sub.add_parser("service", help="run StormAmp as a system service, or not")
    p.add_argument("mode", choices=["on", "off"])
    sub.add_parser("apply", help="save again from the saved settings (after changing them in the window)")
    p = sub.add_parser("logs", help="show the server's log")
    p.add_argument("-f", "--follow", action="store_true")
    sub.add_parser("compose", help="print the compose file the saved settings make")
    sub.add_parser("open", help="open StormAmp in a browser")
    a = ap.parse_args(argv)

    s, found = core.load_settings(os.path.expanduser(a.install_folder) if a.install_folder else None)
    r = core.Runner(print, elevate="sudo")
    try:
        if a.cmd == "setup":
            before = copy.deepcopy(s) if found else None
            st = core.docker_state()
            if not (st["docker"] and st["compose"]):
                print("Docker and its compose plugin aren't installed.")
                if yes("Install them now?", True):
                    core.install_docker(r, "docker-repo" if core.distro_family() == "debian" and
                                        yes("Use Docker's own packages (needed on Debian 12)?", False) else "distro",
                                        yes("Add you to the docker group (as powerful as root)?", True))
                else:
                    return 1
            s, pws = interactive(s)
            errs = dict(core.check_there(s), **core.check_settings(s))
            if errs:
                print("These need changing:")
                print_errors(errs)
                return 1
            print("\nThe compose file will be:\n")
            print(core.compose_text(s))
            if not yes("Save and start StormAmp?", True):
                return 1
            core.apply(r, s, before=before, passwords=pws)
        elif a.cmd == "install-docker":
            core.install_docker(r, "docker-repo" if a.docker_repo else "distro", not a.no_group)
        elif a.cmd == "update-setup":
            updates.update_setup(r)
        elif a.cmd == "setup-updates":
            updates.set_setup_mode(r, a.mode)
        elif a.cmd == "status":
            print("Setup: %s, its own updates: %s" % (VERSION, updates.setup_mode()))
            st = core.docker_state()
            print("Docker: %s, compose plugin: %s, service: %s, usable without a password: %s"
                  % ("yes" if st["docker"] else "no", "yes" if st["compose"] else "no", st["service"] or "?",
                     "yes" if st["access"] else "no"))
            if not found:
                print("StormAmp isn't set up yet (stormamp-server-setup setup).")
            else:
                print("StormAmp (%s): %s, %s" % (s["installFolder"], core.status(s) if st["access"] else "unknown",
                                                 core.web_address(s)))
                bg = core.background_state()
                print("System service: %s. Updates: %s." % (
                    "yes" if bg["service"] == s["installFolder"] else "no",
                    "looked for each day after %02d:00, %s" % (bg["hour"] or 0, "installed" if s["updates"] == "auto"
                                                               else "you're told")
                    if bg["updates"] == s["installFolder"] else "not looked for"))
                print(updates.describe(s, updates.load_state(s)))
        elif a.cmd in ("start", "stop", "restart", "update", "logs", "apply", "open", "compose", "check-updates",
                       "updates", "service"):
            if not found:
                print("StormAmp isn't set up yet: run stormamp-server-setup setup first.")
                return 1
            if a.cmd == "start":
                r.docker(s, ["up", "-d"])
            elif a.cmd in ("stop", "restart"):
                r.docker(s, [a.cmd])
            elif a.cmd == "update":
                updates.update(r, s)
            elif a.cmd == "check-updates":
                if a.scheduled:
                    updates.scheduled(r, s)
                else:
                    st = updates.check(s)
                    print(updates.describe(s, st))
                    if st.get("setup"):
                        print("A newer StormAmp Server Setup is available: %s (you have %s). To get it: stormamp-server-setup update-setup"
                              % (st["setup"], VERSION))
                    return 1 if st.get("error") else 0
            elif a.cmd in ("updates", "service"):
                if a.cmd == "service":
                    s["service"] = a.mode == "on"
                else:
                    s["updates"] = a.mode
                    s["updateHour"] = s["updateHour"] if a.at is None else a.at
                s["offered"] = True
                errs = core.check_settings(s)
                if errs:
                    print_errors(errs)
                    return 1
                core.set_background(r, s)
                core.save_settings(s)
            elif a.cmd == "apply":
                core.apply(r, s, before=s)
            elif a.cmd == "compose":
                print(core.compose_text(s), end="")
            elif a.cmd == "open":
                url = core.web_address(s)
                if shutil.which("xdg-open") and (os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")):
                    subprocess.Popen(["xdg-open", url])
                print(url)
            else:
                args = ["logs", "--no-color", "--tail", "300"] + (["-f"] if a.follow else [])
                if core.run(["docker", "info"]).returncode == 0:
                    return subprocess.call(["docker", "compose"] + args, cwd=s["installFolder"])
                if a.follow:
                    print("(Following needs Docker without sudo; here's the latest.)")
                r.helper({"verb": "compose", "folder": s["installFolder"], "args": args[:4]})
        else:
            ap.print_help()
            return 2
    except core.SetupError as e:
        print(e)
        return 1
    except KeyboardInterrupt:
        print()
        return 130
    return 0


if __name__ == "__main__":
    sys.exit(main())
