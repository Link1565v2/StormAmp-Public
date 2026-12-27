"""What StormAmp Server Setup knows and does, without any windows: the settings it keeps, the compose file it
writes from them, and the steps that check for Docker, fetch StormAmp, mount network shares and start the
server. The window (gui.py) and the command line (cli.py) both use this.

Nothing secret is kept here: a network share's password goes straight to the root helper (helper.py), which
puts it in a file only root can read, and it never appears in the compose file, the settings or a log."""
import json
import os
import pwd
import grp
import re
import shlex
import shutil
import subprocess

from . import VERSION

PUBLIC_REPO = "https://github.com/Link1565v2/StormAmp-Public.git"
SETTINGS_NAME = "stormamp-setup.json"
POINTER = os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"),
                       "stormamp-server-setup", "install-folder")
DEFAULT_INSTALL = "/opt/stormamp"
CONTAINER_PORT = 8765
HELPER = os.environ.get("STORMAMP_SETUP_HELPER") or "/usr/lib/stormamp-server-setup/stormamp-setup-helper"

# The folders StormAmp's server can use. key: (title, where it goes inside the container, read only to begin
# with, what it's for). "data" is the only one it can't do without.
FOLDERS = [
    ("data", "Data Folder", "/data", False,
     "StormAmp's settings, sign-ins, caches and secret key. Back this up."),
    ("music", "Music", "/music", False,
     "Your music library. Best at the same path Plex uses for it; otherwise add the pair in StormAmp's "
     "Settings › Folders. Needed for downloads, Tidarr, making Atmos songs stereo and deleting songs."),
    ("videos", "Music Videos", "/videos", False,
     "Plex's music videos folder (its Global music videos path), where downloaded and Tidarr videos go when Music "
     "Videos Go In is Separate Folder. Not needed for Alongside The Music."),
    ("tidarrvideos", "Tidarr's Videos", "/tidarr-videos", False,
     "Only if Tidarr saves music videos somewhere other than the music folder: where they land once downloaded. "
     "StormAmp looks there and moves each one where music videos go. Leave it off when Tidarr saves into the music "
     "folder (the usual way)."),
    ("videowork", "Video Downloads", "/video-downloads", False,
     "Where yt-dlp saves YouTube Music videos while it downloads them, before each is moved where music videos go. "
     "Leave it off to use the data folder. A folder on the same drive as the music videos makes the move quicker."),
    ("backups", "Playlist Backups", "/backups", False,
     "A folder of your own for the nightly playlist backups (choose /backups in StormAmp's Settings › "
     "Playlist Backups). Without it they're kept in the data folder."),
    ("plexdata", "Plex's Data Folder", "/plexdata", True,
     "Only if Plex runs on this machine; leave it off if Plex is on another computer. It's where Plex keeps its "
     "own database, which StormAmp reads (and never changes) to find repeats of a song that Plex hides in a "
     "playlist."),
]
# What each one's switch says: turning it on is adding it, not using one that's been chosen already.
ADD_FOLDER = {"music": "Add A Music Folder", "videos": "Add A Music Videos Folder",
              "tidarrvideos": "Add A Folder For Tidarr's Videos", "videowork": "Add A Folder For Video Downloads",
              "backups": "Add A Playlist Backups Folder", "plexdata": "Add Plex's Data Folder"}
FOLDER_KEYS = [f[0] for f in FOLDERS]
MADE = ("data", "backups", "videowork")         # the folders Setup makes when they aren't there
SHARE_PORTS = {"smb": 445, "nfs": 2049}
# Where music videos go once they're downloaded or moved out of the music folder (StormAmp's Settings › Folders ›
# Music Videos; STORMAMP_MV_PLACE). "": chosen in StormAmp itself, as before Setup 1.0.6.
MV_PLACES = [("", "Choose In StormAmp"), ("folder", "Separate Folder"), ("alongside", "Alongside The Music")]


class SetupError(Exception):
    """A problem to show the person, in plain words."""


# ---------------------------------------------------------------- settings

def default_settings():
    uid, gid = os.getuid(), os.getgid()
    folders = {}
    for key, _title, target, ro, _why in FOLDERS:
        folders[key] = {"enabled": key == "data", "host": "", "target": target, "readOnly": ro, "share": None}
    return {
        "version": 1,
        "installFolder": DEFAULT_INSTALL,
        "container": "stormamp",
        "source": "github",            # github | folder | image
        "sourceFolder": "",
        "image": "",
        "port": CONTAINER_PORT,
        "timeZone": local_time_zone(),
        "hostNames": "",
        "plex": {"scheme": "http", "host": "", "port": ""},
        "uid": uid or 1000,
        "gid": gid if uid else 1000,
        "folders": folders,
        "extra": [],                   # [{"host", "target", "readOnly", "share"}]
        "service": False,              # a systemd service of its own
        "updates": "off",              # off | tell | auto
        "updateHour": 4,
        "offered": False,              # whether running as a service has been offered
        "mvPlace": "",                 # MV_PLACES: where music videos go ("" chosen in StormAmp)
    }


def local_time_zone():
    try:
        link = os.readlink("/etc/localtime")
        if "zoneinfo/" in link:
            return link.split("zoneinfo/", 1)[1]
    except OSError:
        pass
    try:
        with open("/etc/timezone") as f:
            tz = f.read().strip()
            if tz:
                return tz
    except OSError:
        pass
    return "Etc/UTC"


def install_folder_remembered():
    try:
        with open(POINTER) as f:
            p = f.read().strip()
            return p or None
    except OSError:
        return None


def remember_install_folder(path):
    os.makedirs(os.path.dirname(POINTER), exist_ok=True)
    with open(POINTER, "w") as f:
        f.write(path + "\n")


def load_settings(install=None):
    """The settings saved in the install folder, over the defaults (so a newer version's new keys are filled in).
    Returns (settings, found)."""
    s = default_settings()
    remembered = install_folder_remembered()
    if remembered and not install and not os.path.isdir(remembered):
        remembered = None                    # (deleted since: start again from the usual place)
    install = install or remembered or DEFAULT_INSTALL
    s["installFolder"] = install
    path = os.path.join(install, SETTINGS_NAME)
    try:
        with open(path) as f:
            saved = json.load(f)
    except (OSError, ValueError):
        return s, False
    for k, v in saved.items():
        if k == "folders" and isinstance(v, dict):
            for fk, fv in v.items():
                if fk in s["folders"] and isinstance(fv, dict):
                    s["folders"][fk].update(fv)
        elif k == "plex" and isinstance(v, dict):
            s["plex"].update(v)
        elif k in s:
            s[k] = v
    s["installFolder"] = install
    return s, True


def save_settings(s):
    path = os.path.join(s["installFolder"], SETTINGS_NAME)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(s, f, indent=2)
        f.write("\n")
    os.replace(tmp, path)
    remember_install_folder(s["installFolder"])


# ---------------------------------------------------------------- checking what was typed

def mounts(s):
    """Every folder in use, as (label, entry) with entry {"host", "target", "readOnly", "share"}."""
    out = []
    for key, title, _t, _ro, _w in FOLDERS:
        e = s["folders"][key]
        if e.get("enabled") or key == "data":
            out.append((title, e))
    for i, e in enumerate(s.get("extra") or []):
        out.append(("Other Folder %d" % (i + 1), e))
    return out


def check_path(p, what):
    """None if p is usable as an absolute folder path, else what's wrong."""
    if not p:
        return "%s is empty." % what
    if not p.startswith("/"):
        return "%s has to start with / (a full path)." % what
    if any(c in p for c in "\n\r\0"):
        return "%s can't have a line break in it." % what
    if "/../" in p + "/" or p.endswith("/.."):
        return "%s can't have .. in it." % what
    return None


def check_host(h):
    if not h:
        return "The address is empty."
    if "://" in h:
        return "Leave out http:// or https://: choose it in the drop-down."
    if not re.fullmatch(r"[A-Za-z0-9.\-]+|\[[0-9A-Fa-f:.]+\]", h):
        return "That isn't a machine name or IP address (letters, numbers, dots and dashes only)."
    return None


def check_port(p, blank_ok=True):
    if p in ("", None):
        return None if blank_ok else "The port is empty."
    try:
        n = int(str(p).strip())
    except ValueError:
        return "The port has to be a number."
    if not 1 <= n <= 65535:
        return "The port has to be between 1 and 65535."
    return None


def check_share(sh):
    """Problems with a network share's details, as {field: message}."""
    errs = {}
    if sh.get("kind") not in SHARE_PORTS:
        errs["kind"] = "Choose SMB or NFS."
    e = check_host(sh.get("server", ""))
    if e and "://" in sh.get("server", ""):
        e = "Just the name or address, with nothing like smb:// in front."
    if e:
        errs["server"] = e
    e = check_port(sh.get("port", ""))
    if e:
        errs["port"] = e
    name = sh.get("path", "")
    if not name:
        errs["path"] = "Say which share (SMB) or exported folder (NFS)."
    elif any(c in name for c in "\n\r\0"):
        errs["path"] = "The share can't have a line break in it."
    elif sh.get("kind") == "nfs" and not name.startswith("/"):
        errs["path"] = "An NFS export starts with /, e.g. /volume1/music."
    e = check_path(sh.get("mountPoint", ""), "Where to mount it")
    if e:
        errs["mountPoint"] = e
    for f in ("username", "domain"):
        if any(c in (sh.get(f) or "") for c in "\n\r\0,="):
            errs[f] = "That can't have a comma, = or a line break in it."
    return errs


def check_settings(s):
    """Every problem, as {where: message}: where is "port", "plex.host", "folders.music.host", "extra.0.target",
    ..., so each message can be shown beside its own box."""
    errs = {}
    e = check_path(s.get("installFolder", ""), "The install folder")
    if e:
        errs["installFolder"] = e
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*", s.get("container") or ""):
        errs["container"] = "Letters, numbers, dots, dashes and underscores only."
    e = check_port(s.get("port"), blank_ok=False)
    if e:
        errs["port"] = e
    tz = s.get("timeZone") or ""
    if not re.fullmatch(r"[A-Za-z0-9_+\-/]+", tz):
        errs["timeZone"] = "A time zone like Australia/Brisbane or Etc/UTC."
    elif os.path.isdir("/usr/share/zoneinfo") and not os.path.exists(os.path.join("/usr/share/zoneinfo", tz)):
        errs["timeZone"] = "This machine doesn't know that time zone."
    names = [n.strip() for n in (s.get("hostNames") or "").split(",") if n.strip()]
    for n in names:
        if not re.fullmatch(r"[A-Za-z0-9.\-]+", n):
            errs["hostNames"] = "Machine names with commas between them, e.g. nas,nas.local."
            break
    plex = s.get("plex") or {}
    if plex.get("host"):
        e = check_host(plex["host"])
        if e:
            errs["plex.host"] = e
        e = check_port(plex.get("port"))
        if e:
            errs["plex.port"] = e
    elif plex.get("port"):
        errs["plex.host"] = "Give Plex's address too, or leave the port empty."
    for f in ("uid", "gid"):
        try:
            if int(s.get(f)) < 0:
                raise ValueError
        except (TypeError, ValueError):
            errs[f] = "A number (the account's id, e.g. 1000)."
    if s.get("mvPlace", "") not in [k for k, _l in MV_PLACES]:
        errs["mvPlace"] = "Choose where music videos go."
    elif s.get("mvPlace") == "alongside":
        m = s["folders"]["music"]
        if not m.get("enabled"):
            errs["mvPlace"] = "Alongside The Music needs the Music folder: add it on the Folders page."
        elif m.get("readOnly"):
            errs["mvPlace"] = "Alongside The Music puts videos in the Music folder, so it can't be read only."
    elif s.get("mvPlace") == "folder" and not s["folders"]["videos"].get("enabled"):
        errs["mvPlace"] = "Separate Folder needs the Music Videos folder: add it on the Folders page."
    if s.get("updates") not in ("off", "tell", "auto"):
        errs["updates"] = "off, tell or auto."
    if not isinstance(s.get("updateHour"), int) or not 0 <= s["updateHour"] <= 23:
        errs["updateHour"] = "An hour from 0 to 23."
    src = s.get("source")
    if src == "folder":
        p = s.get("sourceFolder", "")
        e = check_path(p, "StormAmp's source folder")
        if e:
            errs["sourceFolder"] = e
        elif not os.path.isfile(os.path.join(p, "Dockerfile")):
            errs["sourceFolder"] = "There's no Dockerfile in that folder."
    elif src == "image":
        if not re.fullmatch(r"[a-z0-9][a-z0-9._/:@\-]*", s.get("image") or ""):
            errs["image"] = "An image name like ghcr.io/owner/stormamp:latest."
    elif src != "github":
        errs["source"] = "Choose where StormAmp comes from."
    d = s["folders"]["data"]
    if d.get("target") != "/data" or d.get("readOnly"):
        errs["folders.data.host"] = "StormAmp's data folder is always /data inside it, and never read only."
    targets = {}
    for key, _title, _t, _ro, _w in FOLDERS:
        e_ = s["folders"][key]
        if not (e_.get("enabled") or key == "data"):
            continue
        _check_mount(e_, "folders." + key, errs, targets)
    for i, e_ in enumerate(s.get("extra") or []):
        _check_mount(e_, "extra.%d" % i, errs, targets)
    return errs


def _check_mount(e, where, errs, targets):
    sh = e.get("share")
    if sh:
        for f, m in check_share(sh).items():
            errs["%s.share.%s" % (where, f)] = m
    else:
        m = check_path(e.get("host", ""), "The folder on this machine")
        if m:
            errs[where + ".host"] = m
    t = e.get("target", "")
    m = check_path(t, "The folder inside StormAmp")
    if not m and t.rstrip("/") in ("", "/app", "/proc", "/sys", "/dev", "/etc", "/usr", "/bin", "/lib", "/tmp"):
        m = "StormAmp needs %s for itself: choose another, e.g. /music." % t
    if not m and t.rstrip("/") in targets:
        m = "%s is already used for %s." % (t, targets[t.rstrip("/")])
    if m:
        errs[where + ".target"] = m
    else:
        titles = {"folders." + f[0]: f[1] for f in FOLDERS}
        targets[t.rstrip("/")] = titles.get(where) or "another of the Other Folders"


def check_there(s):
    """Folders that should already exist and don't, as check_settings gives its problems. The data, backups and
    video downloads folders are made if they're missing; an empty music folder made from a typing mistake would only
    confuse."""
    errs = {}
    todo = [("folders." + k, s["folders"][k]) for k in FOLDER_KEYS
            if k not in MADE and s["folders"][k].get("enabled")]
    todo += [("extra.%d" % i, e) for i, e in enumerate(s.get("extra") or [])]
    for where, e in todo:
        if e.get("share") or not e.get("host"):
            continue
        try:
            os.stat(e["host"])
            if not os.path.isdir(e["host"]):
                errs[where + ".host"] = "That's a file, not a folder."
            elif where == "folders.plexdata" and _has_plex(plex_data_folder(e["host"])) is False:
                errs[where + ".host"] = "There's no \"Plex Media Server\" folder in it."
        except PermissionError:
            pass                             # it may well be there: this account just can't look
        except OSError:
            errs[where + ".host"] = "There's no folder there."
    return errs


# ------------------------------------------------------------ Plex's data folder

PLEX_INNER = "Plex Media Server"
PLEX_SUPPORT = "Library/Application Support"
PLEX_PLACES = [                              # where each package of Plex keeps it
    "/var/lib/plexmediaserver/" + PLEX_SUPPORT,                       # Plex's own .deb
    "/var/lib/plex",                                                  # Arch (AUR)
    "/var/lib/plex/" + PLEX_SUPPORT,
    "/var/snap/plexmediaserver/common/" + PLEX_SUPPORT,               # Snap
]


def _has_plex(base):
    """True, False, or None when this account isn't allowed to look."""
    try:
        os.stat(os.path.join(base, PLEX_INNER))
        return os.path.isdir(os.path.join(base, PLEX_INNER))
    except PermissionError:
        return None
    except OSError:
        return False


def plex_data_folder(path):
    """The folder that holds "Plex Media Server", from that folder, from the one inside it, or from the one above
    (a Plex container's /config): whichever of them was chosen."""
    path = path.rstrip("/") or path
    if os.path.basename(path) == PLEX_INNER:
        return os.path.dirname(path)
    if not _has_plex(path) and _has_plex(os.path.join(path, PLEX_SUPPORT)):
        return os.path.join(path, PLEX_SUPPORT)
    return path


def _plex_service_folder():
    """Where Plex's service was told to keep its data, if it says."""
    if not shutil.which("systemctl"):
        return None
    out = run(["systemctl", "show", "plexmediaserver", "-p", "Environment", "--value"],
              stderr=subprocess.DEVNULL).stdout
    try:
        for word in shlex.split(out):
            if word.startswith("PLEX_MEDIA_SERVER_APPLICATION_SUPPORT_DIR="):
                return word.split("=", 1)[1]
    except ValueError:
        pass
    return None


def _plex_containers():
    """The folders on this machine that Plex containers keep their /config in."""
    if not shutil.which("docker"):
        return []
    ids = run(["docker", "ps", "-aq"], stderr=subprocess.DEVNULL).stdout.split()
    if not ids:
        return []
    try:
        found = json.loads(run(["docker", "inspect"] + ids, stderr=subprocess.DEVNULL).stdout)
    except ValueError:
        return []
    out = []
    for c in found:
        if "plex" in ((c.get("Config") or {}).get("Image") or "").lower():
            out += [os.path.join(m["Source"], PLEX_SUPPORT) for m in c.get("Mounts") or []
                    if m.get("Destination") == "/config" and m.get("Source")]
    return out


def find_plex_data():
    """Plex's data folder on this machine, or None. Looks where its service says, where its packages keep it, and in
    Plex's Docker containers (when this account may use Docker)."""
    hidden = None
    for base in [_plex_service_folder()] + PLEX_PLACES + _plex_containers():
        there = _has_plex(base) if base else False
        if there:
            return base
        if there is None:
            hidden = hidden or base          # something's there that only Plex's account can see into
    return hidden


def host_folder(e):
    """The folder on this machine a mount uses: a share's mount point, or the folder given."""
    return (e["share"]["mountPoint"] if e.get("share") else e.get("host", "")).rstrip("/") or "/"


# ---------------------------------------------------------------- the compose file

def _q(v):
    # A JSON string is a YAML string too, with every awkward character (spaces, colons, #, quotes) escaped.
    return json.dumps(str(v))


def plex_url(s):
    p = s.get("plex") or {}
    if not p.get("host"):
        return ""
    url = "%s://%s" % (p.get("scheme") or "http", p["host"])
    if str(p.get("port") or "").strip():
        url += ":%s" % str(p["port"]).strip()
    return url


def image_name(s):
    return s["image"] if s["source"] == "image" else "stormamp-local"


def project_name(s):
    """Compose's project name: the container's name, in the letters a project name may have."""
    return re.sub(r"[^a-z0-9_-]", "-", s["container"].lower())


def build_context(s):
    if s["source"] == "github":
        return os.path.join(s["installFolder"], "src")
    if s["source"] == "folder":
        return s["sourceFolder"]
    return None


def compose_text(s):
    port = int(s["port"])
    env = [("TZ", s["timeZone"])]
    if port != CONTAINER_PORT:
        env.append(("STORMAMP_HOST_PORTS", str(port)))
    names = ",".join(n.strip() for n in (s.get("hostNames") or "").split(",") if n.strip())
    if names:
        env.append(("STORMAMP_HOST_NAMES", names))
    pd = s["folders"]["plexdata"]
    if pd.get("enabled"):
        env.append(("STORMAMP_PLEX_DATA", pd["target"]))
    if plex_url(s):
        env.append(("STORMAMP_PLEX_URL", plex_url(s)))
    if s.get("mvPlace") in ("folder", "alongside"):
        env.append(("STORMAMP_MV_PLACE", s["mvPlace"]))
    for key, var in (("tidarrvideos", "STORMAMP_TIDARR_VIDEOS"), ("videowork", "STORMAMP_VIDEO_WORK")):
        f = s["folders"][key]
        if f.get("enabled"):
            env.append((var, f["target"].rstrip("/") or "/"))
    out = [
        "# Written by StormAmp Server Setup %s. It's written again each time you save there, so changes" % VERSION,
        "# made here by hand are lost: put your own in compose.override.yaml beside this file instead",
        "# (docker compose reads both).",
        "name: %s" % _q(project_name(s)),
        "services:",
        "  stormamp:",
        "    image: %s" % _q(image_name(s)),
    ]
    if build_context(s):
        # Setup builds it (docker build), which works without the buildx plugin docker compose build needs.
        out += ["    # Built on this machine from %s" % json.dumps(build_context(s)), "    pull_policy: never"]
    out += [
        "    container_name: %s" % _q(s["container"]),
        "    restart: unless-stopped",
        "    user: %s" % _q("%d:%d" % (int(s["uid"]), int(s["gid"]))),
        "    environment:",
    ]
    out += ["      %s: %s" % (k, _q(v)) for k, v in env]
    out += ["    ports:", "      - %s" % _q("%d:%d" % (port, CONTAINER_PORT)), "    volumes:"]
    for label, e in mounts(s):
        out += [
            "      # %s" % label.replace("\n", " "),
            "      - type: bind",
            "        source: %s" % _q(host_folder(e)),
            "        target: %s" % _q(e["target"].rstrip("/") or "/"),
            "        read_only: %s" % ("true" if e.get("readOnly") else "false"),
            "        bind:",
            "          create_host_path: false",
        ]
    return "\n".join(out) + "\n"


def write_compose(s):
    path = os.path.join(s["installFolder"], "compose.yaml")
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        f.write(compose_text(s))
    os.replace(tmp, path)
    return path


# ---------------------------------------------------------------- this machine

def os_release():
    info = {}
    try:
        with open("/etc/os-release") as f:
            for line in f:
                if "=" in line:
                    k, v = line.rstrip("\n").split("=", 1)
                    info[k] = v.strip().strip('"')
    except OSError:
        pass
    return info


def distro_family(info=None):
    """'arch', 'debian' (Debian, Ubuntu, Mint...) or None."""
    info = info if info is not None else os_release()
    ids = [info.get("ID", "")] + info.get("ID_LIKE", "").split()
    if any(i in ("arch", "archlinux") for i in ids):
        return "arch"
    if any(i in ("debian", "ubuntu") for i in ids):
        return "debian"
    return None


def run(cmd, **kw):
    kw.setdefault("stdout", subprocess.PIPE)
    kw.setdefault("stderr", subprocess.STDOUT)
    kw.setdefault("text", True)
    return subprocess.run(cmd, **kw)


def docker_state():
    """{"docker": installed, "compose": the compose plugin works, "running": the daemon answers us,
    "group": we're in the docker group (now, or after signing in again), "service": systemd state}."""
    st = {"docker": bool(shutil.which("docker")), "compose": False, "running": False,
          "access": False, "group": False, "groupNow": False, "service": ""}
    try:
        st["group"] = pwd.getpwuid(os.getuid()).pw_name in grp.getgrnam("docker").gr_mem
        st["groupNow"] = grp.getgrnam("docker").gr_gid in os.getgroups()
    except KeyError:
        pass
    if shutil.which("systemctl"):
        word = run(["systemctl", "is-active", "docker"], stderr=subprocess.DEVNULL).stdout.strip()
        # (without systemd running it answers with something else, or nothing: then Docker itself is asked)
        st["service"] = word if word in ("active", "inactive", "failed", "activating", "deactivating") else ""
    if st["docker"]:
        st["compose"] = run(["docker", "compose", "version"]).returncode == 0
        r = run(["docker", "info", "--format", "{{.ServerVersion}}"])
        st["access"] = r.returncode == 0
        st["running"] = st["access"] or st["service"] == "active"
    return st


def is_root():
    return os.geteuid() == 0


# what pkexec says when there's nothing to show its password box (or no polkit at all): never "wrong password"
NO_AGENT = ("No authentication agent found", "Error getting authority")


def _sudo_check(args, given=None):
    env = dict(os.environ, LC_ALL="C")
    return run(["sudo"] + args, input=given, env=env, start_new_session=True,
               **({} if given is not None else {"stdin": subprocess.DEVNULL}))


def sudo_needs_password():
    return _sudo_check(["-n", "-k", "-v"]).returncode != 0


def check_password(password):
    """What's wrong with this account's password for sudo, or None. One try each time it's called."""
    if not password:
        return "Type your password."
    if "\n" in password or "\0" in password:
        return "That can't be a password: it has a line break in it."
    r = _sudo_check(["-S", "-k", "-v", "-p", ""], password + "\n")
    if not r.returncode:
        return None
    if "may not run sudo" in r.stdout or "not in the sudoers" in r.stdout or "not allowed" in r.stdout:
        return "This account isn't allowed to use sudo. Use Setup from an account that is."
    if "incorrect password" in r.stdout or "try again" in r.stdout or "no password was provided" in r.stdout:
        return "That password isn't right."
    return "sudo didn't accept that: %s" % (r.stdout.strip().split("\n")[-1] or "it didn't say why.")


class Runner:
    """Runs commands for the steps, sending each line of what they say to `say`, and things that need root
    through the helper: pkexec from the window, sudo from the command line (or directly when already root).
    `docker_direct`: whether this account can use Docker without root.
    `ask_password(check)`: how the window asks for the password itself, on a desktop with nothing running that can
    show pkexec's password box (many remote and virtual ones). check(password) says what's wrong with one, or None;
    it returns the password, or None if they'd rather not. It's kept only as long as this Runner: one job."""

    def __init__(self, say, elevate="pkexec", ask_password=None):
        self.say = say
        self.elevate = elevate
        self.ask_password = ask_password
        self.docker_direct = None
        self._own_sudo = False          # (pkexec had no way to ask: sudo, with the password asked for here)
        self._password = None

    def _stream(self, cmd, stdin_text=None, cwd=None, own_session=False):
        """Runs it, saying each line. pkexec having no way to ask isn't said: self.no_agent is set instead."""
        self.no_agent = False
        p = subprocess.Popen(cmd, cwd=cwd, text=True, bufsize=1, stdout=subprocess.PIPE,
                             stderr=subprocess.STDOUT, start_new_session=own_session,
                             stdin=subprocess.PIPE if stdin_text is not None else subprocess.DEVNULL)
        if stdin_text is not None:
            try:
                p.stdin.write(stdin_text)
                p.stdin.close()
            except BrokenPipeError:     # (it stopped before reading it: its exit code says so)
                pass
        with p.stdout:
            for line in p.stdout:
                line = line.rstrip("\n")
                if cmd[0] == "pkexec" and any(m in line for m in NO_AGENT):
                    self.no_agent = True
                    continue
                self.say(line)
        return p.wait()

    def cmd(self, cmd, cwd=None):
        self.say("$ " + " ".join(shlex.quote(c) for c in cmd))
        return self._stream(cmd, cwd=cwd)

    def helper(self, request):
        """Asks the root helper to do one thing. The request goes on its standard input (so a password is never
        on a command line, where other programs could see it), and it's never echoed here."""
        if is_root():
            cmd = [HELPER]
        elif self.elevate == "sudo":
            cmd = ["sudo", HELPER]
        else:
            # (its own text prompt would come up in a terminal nobody's looking at)
            cmd = ["pkexec", "--disable-internal-agent", HELPER]
        self.say("(asking for permission: %s)" % request["verb"])
        if cmd[0] == "pkexec" and self._own_sudo:
            code = self._sudo_helper(request)
        else:
            code = self._stream(cmd, stdin_text=json.dumps(request))
            if self.no_agent and code == 127:
                if not self.ask_password:
                    raise SetupError("This desktop has nothing running that can ask for your password. Run "
                                     "stormamp-server-setup setup in a terminal instead.")
                self._own_sudo = True
                code = self._sudo_helper(request)
            elif code in (126, 127) and cmd[0] == "pkexec":
                raise SetupError("Permission wasn't given, so that wasn't done.")
        if code:
            raise SetupError("That didn't work (the helper stopped with %d): the lines above say why." % code)

    def _sudo_helper(self, request):
        """The helper through sudo. The password is sudo's first line of input and the request is the next: neither
        is ever on a command line or said. It's checked by itself first, so sudo never takes a request for a
        second try at the password."""
        if sudo_needs_password():
            if self._password is None:
                self._password = self.ask_password(check_password)
                if self._password is None:
                    raise SetupError("Permission wasn't given, so that wasn't done.")
            # (-k: always asked for, whatever sudo remembers, so what's on its input is always what it expects)
            return self._stream(["sudo", "-S", "-k", "-p", "", HELPER],
                                stdin_text=self._password + "\n" + json.dumps(request), own_session=True)
        return self._stream(["sudo", "-n", HELPER], stdin_text=json.dumps(request), own_session=True)

    def can_use_docker(self):
        if self.docker_direct is None:
            self.docker_direct = run(["docker", "info", "--format", "{{.ServerVersion}}"]).returncode == 0
        return self.docker_direct

    def docker(self, s, args):
        """docker compose in the install folder: as this account if it can use Docker, otherwise through the helper."""
        if self.can_use_docker():
            code = self.cmd(["docker", "compose"] + args, cwd=s["installFolder"])
            if code:
                raise SetupError("docker compose %s didn't work: the lines above say why." % " ".join(args))
        else:
            self.helper({"verb": "compose", "folder": s["installFolder"], "args": args})

    def build(self, s, pull=False):
        """Builds StormAmp's image from its source."""
        ctx = build_context(s)
        if self.can_use_docker():
            if self.cmd(["docker", "build"] + (["--pull"] if pull else []) + ["-t", image_name(s), ctx]):
                raise SetupError("StormAmp couldn't be built: the lines above say why.")
        else:
            self.helper({"verb": "build", "folder": ctx, "pull": bool(pull)})


# ---------------------------------------------------------------- the steps

def install_docker(r, method="distro", add_group=True):
    fam = distro_family()
    if not fam:
        raise SetupError("This doesn't look like Arch or Debian/Ubuntu, so Docker has to be installed by hand: "
                         "see docs.docker.com/engine/install.")
    r.helper({"verb": "install-docker", "family": fam, "method": method,
              "user": pwd.getpwuid(os.getuid()).pw_name if add_group else ""})


def prepare_install_folder(r, s):
    """Makes the install folder (as root if it's somewhere like /opt) and gives it to this account."""
    d = s["installFolder"]
    if os.path.isdir(d) and os.access(d, os.W_OK):
        return
    try:
        os.makedirs(d, exist_ok=True)
        if os.access(d, os.W_OK):
            return
    except OSError:
        pass
    r.helper({"verb": "prepare-folder", "path": d, "uid": os.getuid(), "gid": os.getgid()})


def prepare_folders(r, s):
    """Makes the data, backups and video downloads folders if they aren't there, belonging to the account in the
    compose file, so the container can write there."""
    uid, gid = int(s["uid"]), int(s["gid"])
    for label, e in mounts(s):
        is_data = e is s["folders"]["data"]
        if e.get("share") or not (is_data or any(e is s["folders"][k] for k in MADE[1:])):
            continue
        p = host_folder(e)
        if os.path.isdir(p):
            if is_data:
                st = os.stat(p)
                if (st.st_uid, st.st_gid) != (uid, gid) and not _writable_by(p, uid, gid):
                    r.say("%s isn't writable by %d:%d: giving it to them." % (p, uid, gid))
                    r.helper({"verb": "prepare-folder", "path": p, "uid": uid, "gid": gid})
            continue
        r.say("Making %s (%s)" % (p, label))
        if (uid, gid) == (os.getuid(), os.getgid()):
            try:
                os.makedirs(p)
                continue
            except OSError:
                pass                         # somewhere only root can make it
        r.helper({"verb": "prepare-folder", "path": p, "uid": uid, "gid": gid})


def _writable_by(p, uid, gid):
    st = os.stat(p)
    if st.st_uid == uid:
        return bool(st.st_mode & 0o200)
    if st.st_gid == gid:
        return bool(st.st_mode & 0o020)
    return bool(st.st_mode & 0o002)


def mount_shares(r, s, passwords):
    """Mounts each network share on this machine (a systemd mount unit, started now and at every start-up).
    passwords: {mount point: password} typed this time; a share with none keeps the one saved before."""
    need = set()
    for _label, e in mounts(s):
        if e.get("share"):
            need.add(e["share"]["kind"])
    for kind in sorted(need):
        tool = "mount.cifs" if kind == "smb" else "mount.nfs"
        if not (shutil.which(tool) or os.path.exists("/usr/sbin/" + tool) or os.path.exists("/sbin/" + tool)):
            r.say("Installing what this machine needs to mount %s shares." % kind.upper())
            r.helper({"verb": "install-share-tools", "family": distro_family(), "kind": kind})
    for label, e in mounts(s):
        sh = e.get("share")
        if not sh:
            continue
        req = {"verb": "mount-share", "kind": sh["kind"], "server": sh["server"], "port": str(sh.get("port") or ""),
               "path": sh["path"], "mountPoint": sh["mountPoint"], "username": sh.get("username", ""),
               "domain": sh.get("domain", ""), "readOnly": bool(e.get("readOnly")),
               "uid": int(s["uid"]), "gid": int(s["gid"]), "label": label}
        pw = passwords.get(sh["mountPoint"])
        if pw is not None:
            req["password"] = pw
        r.say("Mounting %s at %s" % (share_name(sh), sh["mountPoint"]))
        r.helper(req)


def share_name(sh):
    if sh["kind"] == "nfs":
        return "%s:%s" % (sh["server"], sh["path"])
    return "//%s/%s" % (sh["server"], sh["path"].lstrip("/"))


def forget_shares(r, before, after):
    """Unmounts and removes the mount units of shares that were in `before` and aren't in `after`."""
    keep = {e["share"]["mountPoint"] for _l, e in mounts(after) if e.get("share")}
    for _l, e in mounts(before):
        sh = e.get("share")
        if sh and sh["mountPoint"] not in keep:
            r.say("Unmounting %s (no longer used)" % sh["mountPoint"])
            r.helper({"verb": "unmount-share", "mountPoint": sh["mountPoint"]})


def fetch_source(r, s):
    if s["source"] != "github":
        return
    src = os.path.join(s["installFolder"], "src")
    if not shutil.which("git"):
        raise SetupError("git isn't installed, and it's needed to fetch StormAmp's source.")
    if os.path.isdir(os.path.join(src, ".git")):
        code = r.cmd(["git", "-C", src, "pull", "--ff-only"])
    else:
        code = r.cmd(["git", "clone", "--depth", "1", PUBLIC_REPO, src])
    if code:
        raise SetupError("StormAmp's source couldn't be fetched from GitHub: the lines above say why.")
    if not os.path.isfile(os.path.join(src, "Dockerfile")):
        raise SetupError("The source from GitHub has no Dockerfile yet, so it can't be built. Choose a folder of "
                         "StormAmp's source or a published image in Settings instead.")


def apply(r, s, before=None, passwords=None):
    """Everything Save And Start does, in order. Raises SetupError with what went wrong."""
    errs = dict(check_there(s), **check_settings(s))
    if errs:
        raise SetupError("Some boxes need changing first: " + "; ".join(errs.values()))
    st = docker_state()
    if not (st["docker"] and st["compose"]):
        raise SetupError("Docker and its compose plugin need installing first.")
    if st["service"] not in ("active", ""):
        r.say("Starting Docker.")
        r.helper({"verb": "enable-docker"})
    prepare_install_folder(r, s)
    if before and before["container"] != s["container"] and status(before) in ("running", "stopped"):
        r.say("Removing the container under its old name, %s (its data stays)." % before["container"])
        r.docker(before, ["down"])
    if before:
        forget_shares(r, before, s)
    mount_shares(r, s, passwords or {})
    prepare_folders(r, s)
    from . import updates
    with updates.only_one(s):
        save_settings(s)
        r.say("Writing " + write_compose(s))
        fetch_source(r, s)
        if s["source"] == "image":
            r.docker(s, ["pull"])
        else:
            r.build(s)
        # A share that was mounted again isn't seen by a container that's already running, so it's made again.
        shares = any(e.get("share") for _l, e in mounts(s))
        r.docker(s, ["up", "-d", "--remove-orphans"] + (["--force-recreate"] if shares else []))
        if os.path.exists(updates.state_path(s)):    # (this fetched the newest too)
            updates.save_state(s, dict(updates.load_state(s), newer=False, failed=None))
    r.say("StormAmp is starting: open %s" % web_address(s))
    set_background(r, s, before)


# ---------------------------------------------------------------- a service, and the daily look for updates

UNIT_DIR = "/etc/systemd/system"
SERVICE_UNIT, TIMER_UNIT = "stormamp-server.service", "stormamp-server-updates.timer"


def has_systemd():
    return os.path.isdir("/run/systemd/system")


def background_state():
    """What the helper has set up: {"service": the install folder it runs, or None, "updates": the folder it looks
    for updates for, or None, "hour"}."""
    def notes(name):
        try:
            with open(os.path.join(UNIT_DIR, name)) as f:
                return dict(re.findall(r"^# (Folder|Hour): (.*)$", f.read(), re.M))
        except OSError:
            return {}
    t = notes(TIMER_UNIT)
    return {"service": notes(SERVICE_UNIT).get("Folder"), "updates": t.get("Folder"),
            "hour": int(t["Hour"]) if t.get("Hour", "").isdigit() else None}


def set_background(r, s, before=None):
    """Makes the service and the updates timer what the settings say. Asks for nothing when they already are."""
    folder, looks = s["installFolder"], s["updates"] != "off" and s["source"] != "folder"
    now = background_state()
    mine = {folder, before["installFolder"]} if before else {folder}
    if (now["service"] == folder if s["service"] else now["service"] not in mine) and (
            (now["updates"] == folder and now["hour"] == int(s["updateHour"])) if looks else now["updates"] not in mine):
        return
    if not has_systemd():
        if s["service"] or looks:
            raise SetupError("This machine doesn't use systemd, so StormAmp can't be a service here or be checked for "
                             "updates by itself. It still starts when Docker does.")
        return
    r.helper({"verb": "background", "folder": folder, "replaces": before["installFolder"] if before else "",
              "user": pwd.getpwuid(os.getuid()).pw_name, "service": bool(s["service"]), "updates": looks,
              "hour": int(s["updateHour"])})


def web_address(s):
    return "http://localhost:%d" % int(s["port"])


def status(s):
    """'running', 'stopped', 'missing' (no container) or 'unknown' (Docker can't be asked)."""
    if not os.path.isfile(os.path.join(s["installFolder"], "compose.yaml")):
        return "missing"
    r = run(["docker", "inspect", "--format", "{{.State.Status}}", s["container"]])
    if r.returncode:
        return "missing" if "No such" in r.stdout else "unknown"
    return "running" if r.stdout.strip() == "running" else "stopped"
