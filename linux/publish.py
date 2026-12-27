"""Publishes the Linux app (linux/StormAmpPlayer) to the server's linuxapp/ folder, as windows/publish.ps1 does the
Windows app to pcapp/ (27 Dec 2026).

    python -I linux/publish.py [--dist linux/StormAmpPlayer/dist] [--key <private key .pem>] [--out <folder>]

Takes the packages `npm run dist` left in dist/ (StormAmpPlayer-<version>-<arch>.AppImage / .deb / .pacman, for x64
and arm64, whatever each calls them), copies each to linuxapp/StormAmpPlayer-<arch>.<AppImage|deb|pkg.tar.xz>, and writes
linuxapp/StormAmpPlayer-linux.json: {version, packages: {"appimage-x64": {size, sha256, signature}, ...}}, which
app.py's linux_release reads and /api/app/linux hands to the app's updater. Each package's signature is ECDSA P-256
(SHA-256, DER, base64) over

    StormAmpPlayerLinux|<kind>-<arch>|<version>|<size>|<sha256 in lower case>

checked by updater.js with the public key built into the app (PUBLIC_KEY), so a copy changed on the way or on the
server isn't taken, and an arm64 package can't be passed off as an x64 one. Only the packages built this time are
published: any other kind or arch left in linuxapp/ from before is taken away, so the folder is one version.

    python -I linux/publish.py --new-key     makes the key (once), and prints the public half for updater.js
    python -I linux/publish.py --public      prints the public half again

The key is private/release-signing/linux-app-key.pem by default: never in git, never shared.
"""
import base64
import hashlib
import json
import os
import re
import shutil
import sys

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY = os.path.join(ROOT, "private", "release-signing", "linux-app-key.pem")
DIST = os.path.join(ROOT, "linux", "StormAmpPlayer", "dist")
OUT = os.path.join(ROOT, "linuxapp")
# what npm run dist names each kind (package.json's artifactName) -> its kind, and its name in linuxapp/ (app.py LINUX_PACKAGES)
KINDS = {".AppImage": ("appimage", ".AppImage"), ".deb": ("deb", ".deb"), ".pacman": ("pacman", ".pkg.tar.xz")}
NAME = re.compile(r"StormAmpPlayer-(\d+(?:\.\d+){1,3})-(x64|x86_64|amd64|arm64|aarch64)(\.AppImage|\.deb|\.pacman)")
# (electron-builder names the arch each kind's own way: x86_64 for an AppImage, amd64 for a .deb; Node's names here)
ARCH = {"x64": "x64", "x86_64": "x64", "amd64": "x64", "arm64": "arm64", "aarch64": "arm64"}


def message(pkg, version, size, sha256):
    return f"StormAmpPlayerLinux|{pkg}|{version}|{int(size)}|{sha256.lower()}".encode("ascii")


def public_b64(key):
    return base64.b64encode(key.public_key().public_bytes(serialization.Encoding.DER,
                                                          serialization.PublicFormat.SubjectPublicKeyInfo)).decode("ascii")


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def main(argv):
    if argv[:1] == ["--new-key"]:
        if os.path.exists(KEY):
            sys.exit(f"There's a key at {KEY} already: not replaced (installed apps check updates with its public half)")
        os.makedirs(os.path.dirname(KEY), exist_ok=True)
        key = ec.generate_private_key(ec.SECP256R1())
        with open(KEY, "wb") as f:
            f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
        print(f"Made {KEY}. Put this in linux/StormAmpPlayer/src/updater.js as PUBLIC_KEY:\n{public_b64(key)}")
        return
    if argv[:1] == ["--public"]:          # (the public half again, for updater.js: the key itself never printed)
        with open(argv[1] if len(argv) > 1 else KEY, "rb") as f:
            print(public_b64(serialization.load_pem_private_key(f.read(), None)))
        return
    dist, key_path, out = DIST, KEY, OUT
    i = 0
    while i < len(argv):
        if argv[i] == "--dist" and i + 1 < len(argv):
            dist, i = argv[i + 1], i + 2
        elif argv[i] == "--out" and i + 1 < len(argv):        # (the checks: somewhere other than the server's linuxapp/)
            out, i = argv[i + 1], i + 2
        elif argv[i] == "--key" and i + 1 < len(argv):
            key_path, i = argv[i + 1], i + 2
        else:
            sys.exit(__doc__)
    if not os.path.isfile(key_path):
        sys.exit(f"No signing key at {key_path} (installed apps take only signed updates): python -I linux/publish.py --new-key")
    with open(key_path, "rb") as f:
        key = serialization.load_pem_private_key(f.read(), None)
    found = {}
    for n in sorted(os.listdir(dist)) if os.path.isdir(dist) else ():
        m = NAME.fullmatch(n)
        if m:
            found.setdefault(m.group(1), []).append((ARCH[m.group(2)], m.group(3), os.path.join(dist, n)))
    if not found:
        sys.exit(f"No packages in {dist}: npm run dist in linux/StormAmpPlayer first")
    version = max(found, key=lambda v: [int(x) for x in v.split(".")])
    with open(os.path.join(ROOT, "linux", "StormAmpPlayer", "package.json"), encoding="utf-8") as f:
        want = json.load(f)["version"]
    if version != want:
        sys.exit(f"dist/ has {version}, but package.json says {want}: npm run dist again")
    os.makedirs(out, exist_ok=True)
    packages, keep = {}, set()
    for arch, ext, src in found[version]:
        kind, out_ext = KINDS[ext]
        name = f"StormAmpPlayer-{arch}{out_ext}"
        dest = os.path.join(out, name)
        shutil.copyfile(src, dest + ".part")
        os.replace(dest + ".part", dest)
        size, sha = os.path.getsize(dest), sha256_of(dest)
        pkg = f"{kind}-{arch}"
        sig = key.sign(message(pkg, version, size, sha), ec.ECDSA(hashes.SHA256()))
        key.public_key().verify(sig, message(pkg, version, size, sha), ec.ECDSA(hashes.SHA256()))
        packages[pkg] = {"size": size, "sha256": sha, "signature": base64.b64encode(sig).decode("ascii")}
        keep.add(name)
        print(f"  {pkg}: {name}, {size / 1048576:.1f} MB")
    for n in os.listdir(out):            # (another version's packages: the folder is this one's)
        if NAME.fullmatch(n.replace("StormAmpPlayer-", f"StormAmpPlayer-{version}-").replace(".pkg.tar.xz", ".pacman")) and n not in keep:
            os.remove(os.path.join(out, n))
    tmp = os.path.join(out, "StormAmpPlayer-linux.json.part")
    with open(tmp, "w", encoding="ascii") as f:
        json.dump({"version": version, "packages": packages}, f, indent=2)
    os.replace(tmp, os.path.join(out, "StormAmpPlayer-linux.json"))
    print(f"Published StormAmp Player for Linux {version} to {out} (public key {public_b64(key)[:24]}...)")


if __name__ == "__main__":
    main(sys.argv[1:])
