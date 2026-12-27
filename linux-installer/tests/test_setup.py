"""StormAmp Server Setup's own checks (Linux): python3 -m unittest discover -s tests  (from linux-installer)."""
import copy
import importlib.machinery
import importlib.util
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from stormamp_setup import core  # noqa: E402


def load_helper():
    path = os.path.join(os.path.dirname(HERE), "helper", "stormamp-setup-helper")
    loader = importlib.machinery.SourceFileLoader("helper", path)
    spec = importlib.util.spec_from_loader("helper", loader)
    mod = importlib.util.module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def settings(**kw):
    s = core.default_settings()
    s["installFolder"] = "/opt/stormamp"
    s["timeZone"] = "Etc/UTC"
    s["uid"], s["gid"] = 1000, 1000
    s["folders"]["data"]["host"] = "/opt/stormamp/data"
    s.update(kw)
    return s


class Compose(unittest.TestCase):
    def test_minimal(self):
        t = core.compose_text(settings())
        self.assertIn('container_name: "stormamp"', t)
        self.assertIn("pull_policy: never", t)              # built here, never looked for on Docker Hub
        self.assertIn('- "8765:8765"', t)
        self.assertIn('source: "/opt/stormamp/data"', t)
        self.assertIn('target: "/data"', t)
        self.assertNotIn("STORMAMP_HOST_PORTS", t)
        self.assertNotIn("/music", t)

    def test_everything(self):
        s = settings(port=9000, hostNames="nas, nas.local", source="image", image="ghcr.io/x/stormamp:1")
        s["plex"] = {"scheme": "https", "host": "192.168.1.5", "port": "32400"}
        m = s["folders"]["music"]
        m.update(enabled=True, host="/srv/My Music: #1", readOnly=False)
        v = s["folders"]["videos"]
        v.update(enabled=True, share={"kind": "smb", "server": "nas.local", "port": "", "path": "Videos",
                                      "mountPoint": "/mnt/stormamp/videos", "username": "zzuserzz", "domain": ""})
        s["folders"]["plexdata"].update(enabled=True, host="/var/lib/plex")
        s["extra"] = [{"host": "/srv/tidarr", "target": "/tidarr", "readOnly": True, "share": None}]
        t = core.compose_text(s)
        self.assertIn('- "9000:8765"', t)
        self.assertIn('STORMAMP_HOST_PORTS: "9000"', t)
        self.assertIn('STORMAMP_HOST_NAMES: "nas,nas.local"', t)
        self.assertIn('STORMAMP_PLEX_URL: "https://192.168.1.5:32400"', t)
        self.assertIn('STORMAMP_PLEX_DATA: "/plexdata"', t)
        self.assertIn('image: "ghcr.io/x/stormamp:1"', t)
        self.assertNotIn("pull_policy", t)
        self.assertIn('source: "/srv/My Music: #1"', t)       # quoted, so the colon and # are safe
        self.assertIn('source: "/mnt/stormamp/videos"', t)    # a share is bound from where it's mounted
        self.assertIn('target: "/tidarr"', t)
        self.assertNotIn("zzuserzz", t)                       # no username in it
        self.assertEqual(core.check_settings(s), {})

    def test_music_videos(self):
        # where they go (StormAmp's Settings › Folders › Music Videos) and where Tidarr's and yt-dlp's land
        s = settings()
        t = core.compose_text(s)
        self.assertNotIn("STORMAMP_MV_PLACE", t)              # chosen in StormAmp, as before 1.0.6
        self.assertNotIn("STORMAMP_TIDARR_VIDEOS", t)
        self.assertNotIn("STORMAMP_VIDEO_WORK", t)
        s["mvPlace"] = "alongside"
        self.assertIn("mvPlace", core.check_settings(s))       # needs the music folder
        s["folders"]["music"].update(enabled=True, host="/srv/music", readOnly=True)
        self.assertIn("mvPlace", core.check_settings(s))       # ... one it may change
        s["folders"]["music"]["readOnly"] = False
        s["folders"]["tidarrvideos"].update(enabled=True, host="/srv/tidarr/videos")
        s["folders"]["videowork"].update(enabled=True, host="/srv/scratch")
        self.assertEqual(core.check_settings(s), {})
        t = core.compose_text(s)
        self.assertIn('STORMAMP_MV_PLACE: "alongside"', t)
        self.assertIn('STORMAMP_TIDARR_VIDEOS: "/tidarr-videos"', t)
        self.assertIn('STORMAMP_VIDEO_WORK: "/video-downloads"', t)
        self.assertIn('source: "/srv/tidarr/videos"', t)
        self.assertIn('target: "/video-downloads"', t)
        s["mvPlace"] = "folder"
        self.assertIn("mvPlace", core.check_settings(s))       # needs the music videos folder
        s["folders"]["videos"].update(enabled=True, host="/srv/videos")
        self.assertEqual(core.check_settings(s), {})
        self.assertIn('STORMAMP_MV_PLACE: "folder"', core.compose_text(s))
        s["mvPlace"] = "elsewhere"
        self.assertIn("mvPlace", core.check_settings(s))
        # the video downloads folder is made when it isn't there; Tidarr's is said to be missing
        s["mvPlace"] = ""
        s["folders"]["videowork"]["host"] = "/no/such/scratch"
        s["folders"]["tidarrvideos"]["host"] = "/no/such/tidarr"
        s["folders"]["videos"]["host"] = "/"
        s["folders"]["music"]["host"] = "/"
        self.assertEqual(list(core.check_there(s)), ["folders.tidarrvideos.host"])

    def test_yaml_parses(self):
        try:
            import yaml
        except ImportError:
            self.skipTest("no PyYAML here")
        s = settings()
        s["folders"]["music"].update(enabled=True, host='/srv/a "quoted" folder', readOnly=True)
        doc = yaml.safe_load(core.compose_text(s))
        vols = doc["services"]["stormamp"]["volumes"]
        self.assertEqual(vols[1]["source"], '/srv/a "quoted" folder')
        self.assertTrue(vols[1]["read_only"])


class Checks(unittest.TestCase):
    def test_errors_are_placed(self):
        s = settings(port="80a", timeZone="Not/AZone", container="bad name")
        s["folders"]["music"].update(enabled=True, host="relative/path", target="/data")
        s["plex"] = {"scheme": "http", "host": "http://x", "port": "99999"}
        e = core.check_settings(s)
        self.assertIn("port", e)
        self.assertIn("container", e)
        self.assertIn("folders.music.host", e)
        self.assertIn("folders.music.target", e)        # /data is the data folder's
        self.assertIn("plex.host", e)
        self.assertIn("plex.port", e)
        if os.path.isdir("/usr/share/zoneinfo"):
            self.assertIn("timeZone", e)

    def test_missing_folder_is_said_not_made(self):
        s = settings()
        s["folders"]["music"].update(enabled=True, host="/no/such/folder")
        self.assertEqual(list(core.check_there(s)), ["folders.music.host"])
        s["folders"]["music"]["host"] = "/"
        self.assertEqual(core.check_there(s), {})

    def test_disabled_folder_not_checked(self):
        s = settings()
        s["folders"]["music"].update(enabled=False, host="")
        self.assertEqual(core.check_settings(s), {})

    def test_share_checks(self):
        sh = {"kind": "nfs", "server": "nas", "port": "", "path": "music", "mountPoint": "/mnt/x",
              "username": "", "domain": ""}
        self.assertIn("path", core.check_share(sh))    # NFS exports start with /
        sh.update(kind="smb", username="a,b")
        self.assertIn("username", core.check_share(sh))
        sh.update(username="me", path="Music")
        self.assertEqual(core.check_share(sh), {})

    def test_reserved_targets(self):
        s = settings()
        s["extra"] = [{"host": "/srv/x", "target": "/app", "readOnly": False, "share": None}]
        self.assertIn("extra.0.target", core.check_settings(s))


class SettingsFile(unittest.TestCase):
    def test_round_trip_and_new_keys(self):
        d = tempfile.mkdtemp()
        try:
            with mock.patch.object(core, "POINTER", os.path.join(d, "cfg", "install-folder")):
                s = settings(installFolder=d, port=9100)
                s["folders"]["music"].update(enabled=True, host="/m")
                core.save_settings(s)
                with open(os.path.join(d, core.SETTINGS_NAME)) as f:
                    saved = json.load(f)
                del saved["hostNames"]                         # as if saved by an older version
                with open(os.path.join(d, core.SETTINGS_NAME), "w") as f:
                    json.dump(saved, f)
                back, found = core.load_settings()
                self.assertTrue(found)
                self.assertEqual(back["port"], 9100)
                self.assertEqual(back["folders"]["music"]["host"], "/m")
                self.assertEqual(back["hostNames"], "")
        finally:
            shutil.rmtree(d)

    def test_distro(self):
        self.assertEqual(core.distro_family({"ID": "endeavouros", "ID_LIKE": "arch"}), "arch")
        self.assertEqual(core.distro_family({"ID": "linuxmint", "ID_LIKE": "ubuntu debian"}), "debian")
        self.assertEqual(core.distro_family({"ID": "fedora"}), None)


class Permission(unittest.TestCase):
    """Asking for the password in the window, with stand-ins for pkexec, sudo and the helper."""
    PW = " not a real one "

    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.d)
        self.said = []
        self.script("helper", 'cat > "$D/got"; echo helped')
        self.script("pkexec", 'echo "Error executing command as another user: No authentication agent found." >&2; exit 127')
        # (as sudo does: -v only checks, and a wrong line is a failed try)
        self.script("sudo", r"""
echo "$*" >> "$D/args"
case "$*" in
  "-n -k -v") exit 1;;
  "-S -k -v -p ") IFS= read -r p; [ "$p" = "$PW" ] && exit 0; echo x >> "$D/wrong"; echo "sudo: 1 incorrect password attempt"; exit 1;;
  "-S -k -p  "*) IFS= read -r p; [ "$p" = "$PW" ] || { echo x >> "$D/wrong"; exit 1; }; shift 4; exec "$@";;
esac
exit 9""")
        for p in (mock.patch.dict(os.environ, PATH=self.d + ":" + os.environ["PATH"], D=self.d, PW=self.PW),
                  mock.patch.object(core, "HELPER", os.path.join(self.d, "helper")),
                  mock.patch.object(core, "is_root", lambda: False)):
            p.start()
            self.addCleanup(p.stop)

    def script(self, name, body):
        with open(os.path.join(self.d, name), "w") as f:
            f.write("#!/bin/sh\n" + body + "\n")
        os.chmod(f.name, 0o755)

    def read(self, name):
        try:
            with open(os.path.join(self.d, name)) as f:
                return f.read()
        except FileNotFoundError:
            return ""

    def runner(self, answers):
        self.wrongs, self.asked = [], 0

        def ask(check):
            self.asked += 1
            for a in answers:
                if a is None:
                    return None
                w = check(a)
                if not w:
                    return a
                self.wrongs.append(w)
        return core.Runner(self.said.append, ask_password=ask)

    def test_asks_once_a_job_and_never_shows_it(self):
        r = self.runner(["", "wrong", self.PW])
        req = {"verb": "enable-docker", "password": "share secret"}
        r.helper(req)
        self.assertEqual(json.loads(self.read("got")), req)
        r.helper(req)
        self.assertEqual(self.asked, 1)
        self.assertEqual(self.wrongs, ["Type your password.", "That password isn't right."])
        self.assertEqual(self.read("wrong"), "x\n")     # only the one typed wrong
        everything = "\n".join(self.said) + self.read("args")
        for secret in (self.PW.strip(), "share secret"):
            self.assertNotIn(secret, everything)
        self.assertIn("helped", self.said)
        self.assertNotIn("No authentication agent", everything)

    def test_cancelled(self):
        with self.assertRaisesRegex(core.SetupError, "Permission wasn't given"):
            self.runner([None]).helper({"verb": "enable-docker"})
        self.assertEqual(self.read("got"), "")

    def test_not_asked_when_the_system_can(self):
        self.script("pkexec", '[ "$1" = --disable-internal-agent ] && shift; exec "$@"')
        self.runner([]).helper({"verb": "enable-docker"})
        self.assertEqual((self.asked, self.read("args")), (0, ""))
        self.script("pkexec", "exit 126")             # the system's own box, cancelled: not asked again here
        with self.assertRaisesRegex(core.SetupError, "Permission wasn't given"):
            self.runner([]).helper({"verb": "enable-docker"})
        self.assertEqual(self.asked, 0)

    def test_account_without_sudo(self):
        self.script("sudo", 'echo "Sorry, user me may not run sudo on here."; exit 1')
        self.assertIn("isn't allowed to use sudo", core.check_password("x"))


class PlexFolder(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.base = os.path.join(self.d, "config", "Library", "Application Support")
        os.makedirs(os.path.join(self.base, "Plex Media Server"))

    def find(self, places=(), service=None, containers=()):
        with mock.patch.object(core, "PLEX_PLACES", list(places)), \
                mock.patch.object(core, "_plex_service_folder", lambda: service), \
                mock.patch.object(core, "_plex_containers", lambda: list(containers)):
            return core.find_plex_data()

    def test_found(self):
        self.assertEqual(self.find(places=["/nope", self.base]), self.base)
        self.assertEqual(self.find(service=self.base), self.base)
        self.assertEqual(self.find(containers=[self.base]), self.base)
        self.assertIsNone(self.find(places=["/nope"]))

    def test_containers(self):
        said = json.dumps([
            {"Config": {"Image": "lscr.io/linuxserver/plex:latest"},
             "Mounts": [{"Destination": "/config", "Source": self.d + "/config"}, {"Destination": "/tv", "Source": "/tv"}]},
            {"Config": {"Image": "nginx"}, "Mounts": [{"Destination": "/config", "Source": "/x"}]}])
        with mock.patch.object(core.shutil, "which", lambda n: n), mock.patch.object(
                core, "run", lambda cmd, **kw: subprocess.CompletedProcess(cmd, 0, "a b" if "ps" in cmd else said)):
            self.assertEqual(core._plex_containers(), [self.base])

    def test_any_of_the_three(self):
        for p in (self.base, self.base + "/", self.base + "/Plex Media Server", os.path.join(self.d, "config")):
            self.assertEqual(core.plex_data_folder(p), self.base)
        self.assertEqual(core.plex_data_folder("/nope"), "/nope")

    def test_wrong_folder_said(self):
        s = core.default_settings()
        s["folders"]["plexdata"].update(enabled=True, host=self.d)
        self.assertIn("Plex Media Server", core.check_there(s)["folders.plexdata.host"])
        s["folders"]["plexdata"]["host"] = self.base
        self.assertEqual(core.check_there(s), {})

    def test_forgotten_install_folder(self):
        p = os.path.join(self.d, "pointer")
        with open(p, "w") as f:
            f.write("/not/there\n")
        with mock.patch.object(core, "POINTER", p):
            self.assertEqual(core.load_settings()[0]["installFolder"], core.DEFAULT_INSTALL)


class AptBusy(unittest.TestCase):
    """The helper waits for whatever else is installing packages, and names it if it doesn't finish."""

    def setUp(self):
        self.h = load_helper()
        self.lock = os.path.join(tempfile.mkdtemp(), "lock")
        open(self.lock, "w").close()
        self.h.APT_LOCKS = (self.lock,)
        self.ran, self.said = [], []
        self.h.run = lambda cmd, **kw: self.ran.append(cmd)
        self.h.say = self.said.append

    def hold(self, seconds):
        p = subprocess.Popen([sys.executable, "-c", "import fcntl,sys,time; f=open(sys.argv[1],'w'); "
                              "fcntl.lockf(f, fcntl.LOCK_EX); print(1, flush=True); time.sleep(float(sys.argv[2]))",
                              self.lock, str(seconds)], stdout=subprocess.PIPE)
        self.addCleanup(lambda: (p.kill(), p.wait(), p.stdout.close()))
        p.stdout.readline()
        return p.pid

    def test_free(self):
        self.h.apt("update")
        self.assertEqual((len(self.ran), self.said), (1, []))

    def test_waits(self):
        pid = self.hold(1.5)
        self.h.apt("install", "-y", "x", wait=20)
        self.assertEqual(self.ran[0][-3:], ["install", "-y", "x"])
        self.assertEqual(len(self.said), 1)
        self.assertIn(str(pid), self.said[0])

    def test_gives_up(self):
        pid = self.hold(30)
        with self.assertRaisesRegex(self.h.Refused, "process %d" % pid):
            self.h.apt("update", wait=1)
        self.assertEqual(self.ran, [])


class Helper(unittest.TestCase):
    """The root helper's mount units, written into a scratch folder instead of /etc."""

    def setUp(self):
        self.h = load_helper()
        self.d = tempfile.mkdtemp()
        self.h.UNIT_DIR = os.path.join(self.d, "units")
        self.h.CRED_DIR = os.path.join(self.d, "creds")
        self.h.DROPIN = os.path.join(self.d, "docker.service.d", "stormamp-mounts.conf")
        os.makedirs(self.h.UNIT_DIR)
        self.calls = []
        real_run = subprocess.run

        def fake_run(cmd, *a, **kw):
            self.calls.append(cmd)
            if cmd[0] == "systemd-escape":
                return real_run(cmd, *a, **kw) if shutil.which("systemd-escape") else \
                    subprocess.CompletedProcess(cmd, 0, "mnt-stormamp-music.mount\n", "")
            return subprocess.CompletedProcess(cmd, 0, "", "")
        self.p = [mock.patch.object(self.h.subprocess, "run", fake_run),
                  mock.patch.object(self.h.os, "chown", lambda *a: None)]
        for p in self.p:
            p.start()
        self.mp = os.path.join(self.d, "mnt", "stormamp", "music")

    def tearDown(self):
        for p in self.p:
            p.stop()
        shutil.rmtree(self.d)

    def req(self, **kw):
        r = {"verb": "mount-share", "kind": "smb", "server": "nas.local", "port": "", "path": "Music 100%",
             "mountPoint": self.mp, "username": "me", "domain": "HOME", "password": "s3cret pass",
             "readOnly": False, "uid": 1000, "gid": 1000, "label": "Music"}
        r.update(kw)
        return r

    def unit(self):
        units = [n for n in os.listdir(self.h.UNIT_DIR) if n.endswith(".mount")]
        self.assertEqual(len(units), 1)
        with open(os.path.join(self.h.UNIT_DIR, units[0])) as f:
            return units[0], f.read()

    def test_smb_unit_and_secret(self):
        out = io.StringIO()
        with mock.patch("sys.stdout", out):
            self.h.mount_share(self.req())
        name, body = self.unit()
        self.assertTrue(body.startswith(self.h.MARK))
        self.assertIn("What=//nas.local/Music 100%%", body)
        self.assertIn("Type=cifs", body)
        self.assertIn("uid=1000", body)
        self.assertNotIn("s3cret", body)
        self.assertNotIn("s3cret", out.getvalue())
        cred = self.h.cred_path(self.mp)
        self.assertIn("credentials=" + cred, body)
        self.assertEqual(os.stat(cred).st_mode & 0o777, 0o600)
        with open(cred) as f:
            self.assertEqual(f.read(), "username=me\npassword=s3cret pass\ndomain=HOME\n")
        with open(self.h.DROPIN) as f:
            self.assertIn("After=" + name, f.read())
        self.assertIn(["systemctl", "start", name], self.calls)
        for c in self.calls:
            self.assertNotIn("s3cret pass", " ".join(c))

    def test_keeps_password_when_none_given(self):
        with mock.patch("sys.stdout", io.StringIO()):
            self.h.mount_share(self.req())
            r = self.req(username="other")
            del r["password"]
            self.h.mount_share(r)
        with open(self.h.cred_path(self.mp)) as f:
            self.assertEqual(f.read(), "username=other\npassword=s3cret pass\ndomain=HOME\n")

    def test_nfs_and_unmount(self):
        with mock.patch("sys.stdout", io.StringIO()):
            self.h.mount_share(self.req(kind="nfs", path="/volume1/music", username="", password=None,
                                        readOnly=True, port="2049"))
            name, body = self.unit()
            self.assertIn("What=nas.local:/volume1/music", body)
            self.assertIn("ro", body.split("Options=")[1].split("\n")[0].split(","))
            self.assertIn("port=2049", body)
            self.h.unmount_share({"mountPoint": self.mp})
        self.assertEqual([n for n in os.listdir(self.h.UNIT_DIR) if n.endswith(".mount")], [])
        self.assertFalse(os.path.exists(self.h.DROPIN))

    def test_refuses_bad_input(self):
        for bad in (dict(server="nas;rm -rf /"), dict(mountPoint="relative"), dict(mountPoint="/etc"),
                    dict(mountPoint="/opt"), dict(mountPoint="/mnt/a\\b"), dict(username="a\nb"), dict(password="a\nb"), dict(port="99999"), dict(uid=-1)):
            with self.assertRaises(self.h.Refused, msg=bad), mock.patch("sys.stdout", io.StringIO()):
                self.h.mount_share(self.req(**bad))

    def test_wont_touch_others_units(self):
        name = "mnt-stormamp-music.mount"
        if shutil.which("systemd-escape"):
            name = subprocess.run(["systemd-escape", "--path", "--suffix=mount", self.mp],
                                  capture_output=True, text=True).stdout.strip()
        with open(os.path.join(self.h.UNIT_DIR, name), "w") as f:
            f.write("[Mount]\nWhat=mine\n")
        with self.assertRaises(self.h.Refused), mock.patch("sys.stdout", io.StringIO()):
            self.h.mount_share(self.req())

    def test_wont_hide_files_or_take_others(self):
        os.makedirs(self.mp)
        open(os.path.join(self.mp, "song.flac"), "w").close()
        with self.assertRaises(self.h.Refused), mock.patch("sys.stdout", io.StringIO()):
            self.h.mount_share(self.req())
        with self.assertRaises(self.h.Refused), mock.patch("sys.stdout", io.StringIO()):
            self.h.prepare_folder({"path": self.mp, "uid": os.getuid() + 1, "gid": 5})

    def test_compose_allowlist(self):
        with self.assertRaises(self.h.Refused), mock.patch("sys.stdout", io.StringIO()):
            self.h.compose({"folder": self.d, "args": ["run", "--rm", "x", "sh"]})


class Updates(unittest.TestCase):
    """The daily look and the swap back, with a stand-in for GitHub and for docker."""

    def setUp(self):
        from stormamp_setup import updates
        self.u = updates
        self.d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.d)
        self.s = settings(installFolder=self.d, updates="auto")
        src = os.path.join(self.d, "src")
        git = ["git", "-C", src, "-c", "user.name=t", "-c", "user.email=t@example.com"]
        subprocess.run(["git", "init", "-q", src], check=True)
        env = dict(os.environ, GIT_COMMITTER_DATE="2026-12-20T00:00:00Z")
        subprocess.run(git + ["commit", "-q", "--allow-empty", "-m", "x"], check=True, env=env)
        self.head = subprocess.run(git + ["rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
        self.feed("v1.0.9", "f" * 40, "2026-12-24T00:00:00Z")

    def feed(self, tag, sha, date, setup=""):
        answers = {"/releases/latest": {"tag_name": tag},
            "/commits/" + tag: {"sha": sha, "commit": {"committer": {"date": date}}}}
        for p in (mock.patch.object(self.u, "_get", side_effect=lambda path: answers[path]),
                  mock.patch.object(self.u, "newer_setup", return_value=setup)):
            p.start()
            self.addCleanup(p.stop)

    def test_newer_or_not(self):
        st = self.u.check(self.s)
        self.assertEqual((st["newer"], st["latest"], st["setup"], st["error"]), (True, "1.0.9", "", ""))
        self.assertIn("1.0.9", self.u.describe(self.s, st))
        self.feed("v1.0.9", "f" * 40, "2026-12-19T00:00:00Z")            # the source here is later than the release
        self.assertFalse(self.u.check(self.s)["newer"])
        self.feed("v1.0.9", self.head, "2027-01-01T00:00:00Z")
        self.assertFalse(self.u.check(self.s)["newer"])
        self.feed("v1.0.9", self.head, "2026-12-19T00:00:00Z", setup="9.10.0")
        self.assertEqual(self.u.check(self.s)["setup"], "9.10.0")

    def test_no_network_keeps_what_was_known(self):
        self.u.check(self.s)
        with mock.patch.object(self.u, "_get", side_effect=OSError("no route")):
            st = self.u.check(self.s)
        self.assertIn("no route", st["error"])
        self.assertTrue(st["newer"])

    def go(self, answers, fail_build=False):
        """An update with a pretend Docker. Returns (what docker was asked, the error or None)."""
        asked, images = [], {"now": "old"}
        r = mock.Mock(docker_direct=True)
        r.docker.side_effect = lambda s, a: asked.append(" ".join(a))

        def build(s, pull=False):
            asked.append("build")
            if fail_build:
                raise core.SetupError("no space")
            images["now"] = "new"
        r.build.side_effect = build

        def run(cmd, **kw):
            if cmd[:2] == ["docker", "tag"]:
                asked.append(" ".join(cmd[1:]))
            return mock.Mock(returncode=0, stdout=images["now"] + "\n")
        with mock.patch.object(core, "run", run), mock.patch.object(core, "fetch_source"), \
                mock.patch.object(self.u, "_answers", side_effect=answers):
            try:
                self.u.update(r, self.s)
            except core.SetupError as e:
                return asked, str(e)
        return asked, None

    def test_update_works(self):
        self.u.check(self.s)
        asked, err = self.go([None])
        self.assertIsNone(err)
        self.assertEqual(asked, ["tag old stormamp-previous", "build", "up -d --remove-orphans"])
        st = self.u.load_state(self.s)
        self.assertFalse(st["newer"])

    def test_one_that_does_not_start_is_swapped_back_once(self):
        self.u.check(self.s)
        asked, err = self.go(["it didn't answer.", None])
        self.assertIn("running again", err)
        self.assertEqual(asked[-2:], ["tag stormamp-previous stormamp-local", "up -d --force-recreate"])
        self.feed("v1.0.9", self.head, "2026-12-24T00:00:00Z")           # (its source is here now)
        st = self.u.check(self.s)
        self.assertTrue(st["newer"])
        self.assertIn("put back", self.u.describe(self.s, st))
        with mock.patch.object(self.u, "update") as up, mock.patch.object(core, "status", return_value="running"):
            self.u.scheduled(mock.Mock(), self.s)                        # not tried again by itself
            up.assert_not_called()
            self.feed("v1.1.0", "e" * 40, "2026-12-29T00:00:00Z")        # the next release is
            self.u.scheduled(mock.Mock(), self.s)
            up.assert_called_once()

    def test_failed_build_is_remembered(self):
        self.u.check(self.s)
        _asked, err = self.go([], fail_build=True)
        self.assertIn("no space", err)
        self.assertIn("no space", self.u.describe(self.s, self.u.load_state(self.s)))

    def test_scheduled_leaves_a_stopped_one_and_tells_once(self):
        with mock.patch.object(self.u, "update") as up, mock.patch.object(core, "status", return_value="stopped"):
            self.u.scheduled(mock.Mock(), self.s)
            up.assert_not_called()
        self.s["updates"] = "tell"
        with mock.patch.object(self.u, "tell", return_value=True) as tell:
            self.u.scheduled(mock.Mock(), self.s)
            self.u.scheduled(mock.Mock(), self.s)
            self.assertEqual(tell.call_count, 1)

    def test_one_at_a_time(self):
        with self.u.only_one(self.s), self.assertRaises(core.SetupError):
            with self.u.only_one(self.s):
                pass


class Background(unittest.TestCase):
    def setUp(self):
        self.h = load_helper()
        self.d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.d)
        self.h.UNIT_DIR = os.path.join(self.d, "units")
        self.f = os.path.join(self.d, "My 100% StormAmp")
        os.makedirs(self.h.UNIT_DIR)
        os.makedirs(self.f)
        open(os.path.join(self.f, "compose.yaml"), "w").close()
        self.calls = []
        self.h.systemctl = lambda *a: self.calls.append(a)
        for p in (mock.patch.object(self.h.grp, "getgrnam"), mock.patch.object(self.h.pwd, "getpwnam"),
                  mock.patch.object(self.h.os.path, "isdir", return_value=True),
                  mock.patch.object(core, "UNIT_DIR", self.h.UNIT_DIR), mock.patch("sys.stdout", io.StringIO())):
            p.start()
            self.addCleanup(p.stop)

    def ask(self, **kw):
        self.h.background(dict({"folder": self.f, "user": "me", "service": True, "updates": True, "hour": 4}, **kw))

    def text(self, name):
        with open(os.path.join(self.h.UNIT_DIR, name)) as f:
            return f.read()

    def test_made_and_removed(self):
        self.ask()
        t = self.text(self.h.SERVICE)
        self.assertIn("User=me\nSupplementaryGroups=docker\n", t)
        self.assertIn("WorkingDirectory=%s\n" % self.f.replace("%", "%%"), t)
        self.assertIn('--install-folder "%s" check-updates --scheduled' % self.f.replace("%", "%%"), self.text(self.h.LOOK))
        self.assertIn("OnCalendar=*-*-* 04:00:00", self.text(self.h.TIMER))
        self.assertEqual(core.background_state(), {"service": self.f, "updates": self.f, "hour": 4})
        r = mock.Mock()
        core.set_background(r, settings(installFolder=self.f, service=True, updates="tell"))
        r.helper.assert_not_called()                                    # nothing to change: no password asked for
        self.ask(service=False, updates=False)
        self.assertEqual(os.listdir(self.h.UNIT_DIR), [])

    def test_refusals(self):
        self.ask()
        other = os.path.join(self.d, "other")
        os.makedirs(other)
        open(os.path.join(other, "compose.yaml"), "w").close()
        for bad in (dict(folder=other), dict(hour=24), dict(user="a b"), dict(folder="/etc"), dict(folder="x")):
            with self.assertRaises(self.h.Refused, msg=bad):
                self.ask(**bad)
        self.ask(folder=other, service=False, updates=False)            # another StormAmp's are left alone
        self.assertEqual(core.background_state()["service"], self.f)
        self.ask(folder=other, replaces=self.f)                         # moved there
        self.assertEqual(core.background_state()["service"], other)
        with open(os.path.join(self.h.UNIT_DIR, self.h.SERVICE), "w") as f:
            f.write("[Service]\nExecStart=/mine\n")
        with self.assertRaises(self.h.Refused):
            self.ask()


GET_SH = """#!/bin/sh
VERSION=%s
DEB_SHA=%s
ARCH_SHA=%s
TAG=v1.0.2                      # the release the packages are on
BASE=${X:-https://example.com/$TAG}
"""


class SetupItself(unittest.TestCase):
    """The helper updating Setup, with a stand-in for GitHub and for the package managers."""

    def setUp(self):
        self.h, self.d = load_helper(), tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.d)
        self.h.OWN = os.path.join(self.d, "__init__.py")
        self.own("1.0.5")
        self.pkg, self.ran, self.works = b"a package", [], True
        self.web = {self.h.NEWEST: self.sh("1.0.10")}
        self.put("stormamp-server-setup_1.0.10_all.deb")
        self.put("stormamp-server-setup-1.0.10-1-any.pkg.tar.zst")

        def run(cmd, **kw):
            path = cmd[-1]
            with open(path, "rb") as f:
                self.assertEqual(f.read(), self.pkg)
            self.ran.append(cmd)
            if self.works:
                self.own("1.0.10")
        for p in (mock.patch.object(self.h, "run", run), mock.patch.object(self.h, "say"),
                  mock.patch.object(self.h, "download", lambda url: self.web[url]),
                  mock.patch.object(self.h, "apt", lambda *a: None if a[0] == "update" else run(["apt"] + list(a)))):
            p.start()
            self.addCleanup(p.stop)

    def own(self, v):
        with open(self.h.OWN, "w") as f:
            f.write('APP_ID = "x"\nVERSION = "%s"\n' % v)

    def put(self, name):
        self.web[self.h.PACKAGES % ("v1.0.2", name)] = self.pkg

    def sh(self, version, sha=None):
        sha = sha or self.h.hashlib.sha256(self.pkg).hexdigest()
        return (GET_SH % (version, sha, sha)).encode()

    def go(self, family="debian"):
        with mock.patch.object(self.h.shutil, "which", lambda n: n == ("dpkg" if family == "debian" else "pacman")), \
                mock.patch.object(self.h, "installed", return_value=True), \
                mock.patch.object(self.h.subprocess, "run", return_value=mock.Mock(returncode=0)):
            self.h.update_setup({"verb": "update-setup", "url": "https://example.com/evil", "path": "/tmp/evil.deb"})

    def test_installs_a_newer_one(self):
        self.go()
        self.assertEqual(self.ran[0][:4], ["apt", "install", "-y", "--no-remove"])
        self.assertFalse(os.path.exists(self.ran[0][-1]))               # nothing left behind
        self.own("1.0.5")
        self.go("arch")
        self.assertEqual(self.ran[1][:2], ["pacman", "-U"])

    def test_never_the_same_or_older(self):
        for v in ("1.0.5", "1.0.4", "0.9"):
            self.web[self.h.NEWEST] = self.sh(v)
            self.go()
        self.assertEqual(self.ran, [])

    def test_refuses_what_it_cannot_trust(self):
        good = self.sh("1.0.10")
        for bad in (self.sh("1.0.10", "0" * 64), good.replace(b"1.0.10", b"1.0.10;reboot"), b"<html>Not found</html>",
                    good.replace(b"TAG=v1.0.2", b"TAG=../../evil")):
            self.web[self.h.NEWEST] = bad
            with self.assertRaises(self.h.Refused, msg=bad):
                self.go()
        self.assertEqual(self.ran, [])
        self.web[self.h.NEWEST], self.works = good, False               # "installed", but nothing changed
        with self.assertRaises(self.h.Refused):
            self.go()

    def test_this_get_sh_is_understood(self):
        from stormamp_setup import updates
        with open(os.path.join(os.path.dirname(HERE), "get.sh"), "rb") as f:
            text = f.read()
        self.web[self.h.NEWEST] = text
        self.assertRegex(self.h.newest()["TAG"], r"^v\d")
        for mine, want in (("0.1", self.h.newest()["VERSION"]), ("99.0", "")):
            with mock.patch.object(updates, "VERSION", mine), \
                    mock.patch.object(updates.urllib.request, "urlopen", return_value=io.BytesIO(text)):
                self.assertEqual(updates.newer_setup(), want)

    def test_automatic_or_not(self):
        from stormamp_setup import updates
        self.h.UNIT_DIR = os.path.join(self.d, "units")
        os.makedirs(self.h.UNIT_DIR)
        real = os.path.isdir
        asked = []
        for p in (mock.patch.object(self.h, "systemctl", lambda *a: asked.append(a[0])),
                  mock.patch.object(core, "UNIT_DIR", self.h.UNIT_DIR), mock.patch.object(core, "has_systemd", lambda: True),
                  mock.patch.object(updates, "SETUP_CHOICE", os.path.join(self.d, "c", "choice")),
                  mock.patch.object(os.path, "isdir", lambda d: d == "/run/systemd/system" or real(d))):
            p.start()
            self.addCleanup(p.stop)
        r = mock.Mock()
        r.helper.side_effect = lambda req: self.h.VERBS[req["verb"]](req)
        self.assertEqual(updates.setup_mode(), "tell")
        updates.set_setup_mode(r, "off")
        self.assertEqual((updates.setup_mode(), r.helper.call_count), ("off", 0))       # no password for that
        updates.set_setup_mode(r, "auto")
        self.assertEqual(updates.setup_mode(), "auto")
        with open(os.path.join(self.h.UNIT_DIR, self.h.SELF)) as f:
            self.assertIn("setup-helper --self-update\n", f.read())
        updates.set_setup_mode(r, "tell")
        self.assertEqual((updates.setup_mode(), os.listdir(self.h.UNIT_DIR)), ("tell", []))
        with open(os.path.join(self.h.UNIT_DIR, self.h.SELF), "w") as f:
            f.write("[Service]\nExecStart=/mine\n")
        with self.assertRaises(self.h.Refused):
            updates.set_setup_mode(r, "auto")


if __name__ == "__main__":
    unittest.main()
