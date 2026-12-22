"""Offline: the release-signing key with a passphrase (audit 2026-11-27), with throwaway keys made here - never the
project's, which this never opens. installer\\protect_release_key.py puts one on; installer\\sign_release.py then
asks for it (or takes STORMAMP_RELEASE_KEY_PASSPHRASE), and still signs with a key that has none.

    python -I tests\\check_release_key.py
"""
import base64
import getpass
import os
import shutil
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "installer"))
import updates  # noqa: E402
import sign_release  # noqa: E402
import protect_release_key  # noqa: E402
from cryptography.hazmat.primitives import serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey  # noqa: E402

fails = 0


def check(name, cond, extra=""):
    global fails
    fails += 0 if cond else 1
    print(f"{'PASS' if cond else 'FAIL'}  {name} {extra if not cond else ''}")


def run(mod, *args):
    """mod.main() with these arguments: None, or what it exited with."""
    was = sys.argv
    sys.argv = ["x", *args]
    try:
        mod.main()
        return None
    except SystemExit as e:
        return str(e.code)
    finally:
        sys.argv = was


def typed(*answers):
    """getpass answering these in turn."""
    it = iter(answers)
    getpass.getpass = lambda prompt="": next(it)
    sign_release.getpass.getpass = getpass.getpass
    protect_release_key.getpass.getpass = getpass.getpass


d = tempfile.mkdtemp(prefix="stormamp-relkey-")
try:
    key = Ed25519PrivateKey.generate()
    pub = key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    updates.PUBLIC_KEY = base64.b64encode(pub).decode()
    pem = os.path.join(d, "key.pem")
    with open(pem, "wb") as f:
        f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    man = os.path.join(d, "stormamp-release.json")
    with open(man, "w") as f:
        f.write('{"version": "1.2.3"}')
    os.environ.pop("STORMAMP_RELEASE_KEY_PASSPHRASE", None)

    check("a key with no passphrase still signs, asking nothing", run(sign_release, man, pem) is None and os.path.exists(man + ".sig"))
    os.remove(man + ".sig")

    typed("short")
    check("putting one on: too short is refused", "12 characters" in (run(protect_release_key, pem) or ""))
    typed("a good long passphrase", "a different one entirely")
    check("...typed differently twice, refused", "weren't the same" in (run(protect_release_key, pem) or ""))
    typed("a good long passphrase", "a good long passphrase")
    check("...typed the same twice: done", run(protect_release_key, pem) is None)
    raw = open(pem, "rb").read()
    try:
        serialization.load_pem_private_key(raw, password=None)
        locked = False
    except TypeError:
        locked = True
    check("the key file is encrypted now", locked and b"ENCRYPTED" in raw)
    again = serialization.load_pem_private_key(raw, password=b"a good long passphrase")
    check("...and it's the same key", again.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw) == pub)
    check("...nothing left beside it", sorted(os.listdir(d)) == ["key.pem", "stormamp-release.json"], os.listdir(d))
    check("putting one on a second time: refused, unchanged", "already" in (run(protect_release_key, pem) or "") and open(pem, "rb").read() == raw)

    typed("a good long passphrase")
    check("signing asks for it, and signs", run(sign_release, man, pem) is None and updates.verify(open(man, "rb").read(), open(man + ".sig").read()))
    os.remove(man + ".sig")
    typed("not it")
    check("the wrong one: nothing signed", "isn't the release key's passphrase" in (run(sign_release, man, pem) or "") and not os.path.exists(man + ".sig"))
    os.environ["STORMAMP_RELEASE_KEY_PASSPHRASE"] = "a good long passphrase"
    typed()                                           # (asking would fail: it mustn't ask)
    check("...or from STORMAMP_RELEASE_KEY_PASSPHRASE, without asking", run(sign_release, man, pem) is None and os.path.exists(man + ".sig"))
    os.environ.pop("STORMAMP_RELEASE_KEY_PASSPHRASE", None)
finally:
    shutil.rmtree(d, ignore_errors=True)

print(f"\n{'all ok' if not fails else f'{fails} failed'}")
sys.exit(1 if fails else 0)
