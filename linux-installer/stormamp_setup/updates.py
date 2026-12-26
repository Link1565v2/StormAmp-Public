"""Watching for new StormAmp releases, and updating so a version that doesn't start is swapped back.

What counts as new is a release on GitHub (never a pre-release), not every change to the source, which happens many
times a day. A timer the root helper made (the "background" verb) runs `stormamp-server-setup check-updates
--scheduled` once a day as the account that set StormAmp up, whether or not anyone's signed in. What it found is kept
in updates.json in the install folder, which the window shows."""
import contextlib
import datetime
import fcntl
import json
import os
import re
import time
import urllib.request

from . import VERSION, core

FEED = os.environ.get("STORMAMP_SETUP_FEED") or "https://api.github.com/repos/Link1565v2/StormAmp-Public"
GET = os.environ.get("STORMAMP_SETUP_GET") or \
    "https://raw.githubusercontent.com/Link1565v2/StormAmp-Public/main/linux-installer/get.sh"
STATE_NAME = "updates.json"
PREVIOUS = "stormamp-previous"          # the image that was running before the last update
START_WAIT = 300                        # s for a new version to answer (its first health check can be a minute in)


def state_path(s):
    return os.path.join(s["installFolder"], STATE_NAME)


def load_state(s):
    try:
        with open(state_path(s)) as f:
            d = json.load(f)
            return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def save_state(s, st):
    tmp = state_path(s) + ".tmp"
    with open(tmp, "w") as f:
        json.dump(st, f, indent=2)
        f.write("\n")
    os.replace(tmp, state_path(s))


@contextlib.contextmanager
def only_one(s):
    """One update or save at a time: the daily one and the window's would build over each other."""
    with open(os.path.join(s["installFolder"], ".setup.lock"), "w") as f:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise core.SetupError("Setup is already saving or updating StormAmp. Try again when that's finished.")
        yield


# ---------------------------------------------------------------- looking

def _get(path):
    req = urllib.request.Request(FEED + path, headers={"User-Agent": "stormamp-server-setup/" + VERSION,
                                                       "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def numbers(v):
    return tuple(int(n) for n in re.findall(r"\d+", v or ""))


def _when(text):
    return datetime.datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc).timestamp()


def _source_older(s, tag):
    """Whether StormAmp's source here is from before the release `tag`."""
    src = core.build_context(s)
    out = core.run(["git", "-C", src, "log", "-1", "--format=%H %ct"])
    if out.returncode:
        raise core.SetupError("Setup can't tell which StormAmp is installed: its source isn't there. "
                              "Save And Start fetches it.")
    sha, at = out.stdout.split()
    c = _get("/commits/" + tag)
    # (By date, not by history: the source is fetched without its history.)
    return c["sha"] != sha and _when(c["commit"]["committer"]["date"]) > int(at)


def _image_newer(s):
    """Fetches the published image (what's running stays running) and says whether it isn't the one in use."""
    got = core.run(["docker", "pull", "-q", s["image"]])
    if got.returncode:
        raise core.SetupError("The image couldn't be looked at: %s" % (got.stdout.strip().split("\n")[-1]))
    new = core.run(["docker", "image", "inspect", "--format", "{{.Id}}", s["image"]]).stdout.strip()
    used = core.run(["docker", "inspect", "--format", "{{.Image}}", s["container"]])
    return used.returncode == 0 and new != used.stdout.strip()


def check(s):
    """Looks for a newer StormAmp (and a newer Setup) and keeps what it found. Returns the state."""
    st = load_state(s)
    st["error"] = ""
    try:
        st["setup"] = newer_setup()
    except core.SetupError:
        st["setup"] = ""                     # (what's wrong is said for StormAmp, below, or by Setup's own button)
    try:
        rel = _get("/releases/latest")
        tag = rel["tag_name"]
        if not re.fullmatch(r"[A-Za-z0-9._-]+", tag):
            raise ValueError("a release with an odd name")
        st["latest"], st["url"] = tag.lstrip("v"), "https://github.com/Link1565v2/StormAmp-Public/releases/tag/" + tag
        if s["source"] == "github":
            st["newer"] = _source_older(s, tag)
        elif s["source"] == "image":
            st["newer"] = _image_newer(s)
        else:
            st["newer"] = False
        # One that was tried and swapped back is still new, though its source is here by now.
        if st.get("failed") and st["failed"]["version"] in ("", st["latest"]):
            st["newer"] = True
        elif st.get("failed"):
            st["failed"] = None
        st["checked"] = int(time.time())
    except core.SetupError as e:
        st["error"] = str(e)
    except (OSError, ValueError, KeyError, TypeError) as e:
        st["error"] = "Couldn't look for updates: %s" % (getattr(e, "reason", None) or e)
    save_state(s, st)
    return st


def describe(s, st, mode="off"):
    """What the window and the command line say about updates."""
    if s["source"] == "folder":
        return "StormAmp is built from your own source folder, so updating that is up to you."
    lines = []
    if st.get("failed"):
        lines.append("StormAmp %s was tried and %s The version before it was put back." % (
            st["failed"]["version"] or "(the newest)", st["failed"]["why"])
            if st["failed"].get("back") else "The last update didn't finish: %s" % st["failed"]["why"])
        lines.append("Update StormAmp tries again.")
    elif st.get("newer"):
        lines.append("A newer StormAmp is available: %s. Choose Update StormAmp to get it." % st["latest"]
                     if s["source"] == "github" else "A newer StormAmp image is ready. Choose Update StormAmp to use it.")
    elif st.get("checked"):
        lines.append("StormAmp is up to date.")
    else:
        lines.append("Setup hasn't looked for updates yet.")
    if st.get("error"):
        lines.append(st["error"])
    if st.get("checked"):
        lines.append("Last checked %s." % time.strftime("%d %b %Y, %H:%M", time.localtime(st["checked"])))
    return "\n".join(lines)


# ---------------------------------------------------------------- Setup itself

SETUP_MODES = ("off", "tell", "auto")
SETUP_CHOICE = os.path.join(os.path.dirname(core.POINTER), "setup-updates")
SETUP_TIMER = "stormamp-setup-update.timer"


def newer_setup():
    """The newest Setup's version if it's newer than this one, else "". It's the one the install command installs."""
    req = urllib.request.Request(GET, headers={"User-Agent": "stormamp-server-setup/" + VERSION})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            m = re.search(rb"^VERSION=([\d.]+)\s*$", r.read(1 << 20), re.M)
    except (OSError, ValueError) as e:
        raise core.SetupError("Couldn't look for a newer Setup: %s" % (getattr(e, "reason", None) or e))
    if not m:
        raise core.SetupError("Couldn't look for a newer Setup: StormAmp's GitHub didn't say what's newest.")
    v = m.group(1).decode()
    return v if numbers(v) > numbers(VERSION) else ""


def setup_on_disk():
    """The version that's installed now, which isn't this one once Setup has been updated while it's open."""
    try:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "__init__.py")) as f:
            m = re.search(r'^VERSION = "([\d.]+)"', f.read(), re.M)
            return m.group(1) if m else VERSION
    except OSError:                          # (in the middle of being replaced)
        return VERSION


def setup_mode():
    """off, tell or auto. Automatic is the root helper's timer being there; the rest is this account's choice."""
    if os.path.exists(os.path.join(core.UNIT_DIR, SETUP_TIMER)):
        return "auto"
    try:
        with open(SETUP_CHOICE) as f:
            return "off" if f.read().strip() == "off" else "tell"
    except OSError:
        return "tell"


def set_setup_mode(r, mode):
    if (mode == "auto") != (setup_mode() == "auto"):
        if mode == "auto" and not core.has_systemd():
            raise core.SetupError("This machine doesn't use systemd, so Setup can't update itself here.")
        r.helper({"verb": "setup-updates", "auto": mode == "auto"})
    os.makedirs(os.path.dirname(SETUP_CHOICE), exist_ok=True)
    with open(SETUP_CHOICE, "w") as f:
        f.write(("off" if mode == "off" else "tell") + "\n")


def update_setup(r):
    r.helper({"verb": "update-setup"})


# ---------------------------------------------------------------- updating

def _image_id(name, what=("image", "inspect"), fmt="{{.Id}}"):
    r = core.run(["docker"] + list(what) + ["--format", fmt, name])
    return "" if r.returncode else r.stdout.strip()


def _answers(s, say):
    """Waits for the container to be healthy. None once it is, or what's wrong."""
    end = time.time() + START_WAIT
    say("Waiting for StormAmp to answer.")
    while time.time() < end:
        r = core.run(["docker", "inspect", "--format", "{{.State.Status}} {{.RestartCount}} "
                      "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}", s["container"]])
        word = (r.stdout.split() + ["", "", ""])[:3]
        if r.returncode or word[0] in ("exited", "dead") or (word[1].isdigit() and int(word[1]) >= 2):
            return "it stopped as soon as it started."
        if word[2] == "unhealthy":
            return "it didn't answer."
        if word[0] == "running" and word[2] in ("healthy", "none"):
            return None
        time.sleep(3)
    return "it didn't answer within %d minutes." % (START_WAIT // 60)


def update(r, s):
    """A newer StormAmp: the latest source built again, or the image pulled again, and the container replaced. If the
    new one doesn't answer, the one before is put back. (Without direct use of Docker, through the root helper, which
    only does the plain steps, it isn't watched or put back.)"""
    with only_one(s):
        st = load_state(s)
        r.can_use_docker()
        old = _image_id(s["container"], ("inspect",), "{{.Image}}") if r.docker_direct else ""
        core.fetch_source(r, s)
        try:
            if old and core.run(["docker", "tag", old, PREVIOUS]).returncode:
                old = ""
            if s["source"] == "image":
                r.docker(s, ["pull"])
            else:
                r.build(s, pull=True)
            r.docker(s, ["up", "-d", "--remove-orphans"])
            wrong = _answers(s, r.say) if r.docker_direct else None
        except core.SetupError as e:
            st["failed"] = {"version": st.get("latest") or "", "why": str(e), "back": False}
            save_state(s, st)
            raise
        if not wrong:
            st.update(failed=None, newer=False, updated=int(time.time()))
            save_state(s, st)
            r.say("StormAmp is updated.")
            return
        back = False
        if old and old != _image_id(core.image_name(s)):
            r.say("The new version isn't working: %s Putting the one before back." % wrong)
            if core.run(["docker", "tag", PREVIOUS, core.image_name(s)]).returncode == 0:
                r.docker(s, ["up", "-d", "--force-recreate"])
                back = _answers(s, r.say) is None
        st["failed"] = {"version": st.get("latest") or "", "why": wrong, "back": back}
        save_state(s, st)
        raise core.SetupError("The new version isn't working: %s %s" % (
            wrong, "The one before is running again." if back else "Look at the server log to see why."))


def tell(title, text):
    """A desktop notification to this account, if it's signed in to a desktop. Says whether it was sent."""
    bus = "/run/user/%d/bus" % os.getuid()
    if not os.path.exists(bus):
        return False
    try:
        from gi.repository import Gio, GLib
        con = Gio.DBusConnection.new_for_address_sync(
            "unix:path=" + bus, Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT
            | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
        con.call_sync("org.freedesktop.Notifications", "/org/freedesktop/Notifications", "org.freedesktop.Notifications",
                      "Notify", GLib.Variant("(susssasa{sv}i)", ("StormAmp Server Setup", 0,
                                                                 "io.github.stormamp.ServerSetup", title, text, [], {}, -1)),
                      None, Gio.DBusCallFlags.NONE, 5000, None)
        return True
    except Exception as e:                   # nobody there to show it: the window says it when it's opened
        print("(No desktop notification: %s)" % e)
        return False


def scheduled(r, s):
    """The timer's daily run: looks, then does what was chosen."""
    if s["updates"] == "off" or s["source"] == "folder":
        return
    st = check(s)
    r.say(describe(s, st))
    new = st.get("setup")
    if new and setup_mode() == "tell" and st.get("toldSetup") != new and tell(
            "StormAmp Server Setup Update", "A newer Setup is available: %s. Open Setup and choose Update Setup." % new):
        st["toldSetup"] = new
        save_state(s, st)
    if st.get("error") or not st.get("newer"):
        return
    ver = "StormAmp %s" % st["latest"] if s["source"] == "github" else "A newer StormAmp"
    failed = bool(st.get("failed"))
    if s["updates"] == "auto" and not failed:
        if core.status(s) != "running":
            r.say("StormAmp isn't running, so it's left as it is.")
            return
        try:
            update(r, s)
            tell("StormAmp Was Updated", "%s is installed and running." % ver)
        except core.SetupError as e:
            tell("StormAmp Couldn't Be Updated", str(e))
            raise
        return
    if not failed and st.get("told") != st["latest"] and tell(
            "StormAmp Update", "%s is available. Open StormAmp Server Setup to install it." % ver):
        st["told"] = st["latest"]
        save_state(s, st)
