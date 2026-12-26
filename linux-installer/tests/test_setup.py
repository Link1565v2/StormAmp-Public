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


if __name__ == "__main__":
    unittest.main()
