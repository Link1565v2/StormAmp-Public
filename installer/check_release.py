r"""Looks at a published StormAmp release the way a server will (2026-12-23), and says if one would take it.

    python -I installer\check_release.py [--tag v1.0.2] [--repo Link1565v2/StormAmp-Public] [--from 1.0.1] [--full]

It reads the repository's release list (no sign-in), then, for the release asked for (the newest by default):
  - it isn't a draft, its tag is a plain version, and it has stormamp-release.json and its .sig at https addresses;
  - the signature verifies with the public key the servers have (updates.py PUBLIC_KEY);
  - the signed list's version is the tag's, its installer is one of the release's files, and the size matches;
  - the installer's SHA-256 is the one GitHub holds for that file (--full downloads the whole installer instead
    and works it out here: about 170 MB, to a temporary folder that is removed);
  - it is newer than --from, so a server on that version would be offered it.
Missing extras (the phone, watch and Windows app files) are only a warning: servers don't use them.
Exit code 0 if a server would take it, 1 if not. Nothing is written but the temporary download of --full.
installer\\publish-release.ps1 runs it last; the "Check release" GitHub Action runs it when a release is published."""
import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import updates  # noqa: E402

REPO = "Link1565v2/StormAmp-Public"
EXTRAS = (r"StormAmp-Android-.*\.apk", r"StormAmp-Watch-.*\.apk", r"(StormAmpPlayerSetup|StormAmp-Windows-App-Setup)-.*\.exe")


def get(url, limit, accept="application/octet-stream"):
    req = urllib.request.Request(url, headers={"User-Agent": "StormAmp-check-release", "Accept": accept})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise ValueError("more than expected: " + url)
    return data


def check(repo, tag, floor, full):
    """-> (problems, warnings, summary)"""
    bad, warn = [], []
    lst = json.loads(get(f"https://api.github.com/repos/{repo}/releases", 4 << 20, "application/json"))
    rels = [r for r in lst if isinstance(r, dict) and not r.get("draft") and updates.vtuple(r.get("tag_name"))]
    if tag:
        rels = [r for r in rels if r["tag_name"] == tag]
        if not rels:
            return [f"There's no published release with the tag {tag} in {repo}"], warn, ""
    elif not rels:
        return [f"{repo} has no published releases"], warn, ""
    r = max(rels, key=lambda x: updates.vtuple(x["tag_name"]))
    ver = ".".join(map(str, updates.vtuple(r["tag_name"])))
    assets = {a.get("name"): a for a in r.get("assets") or [] if isinstance(a, dict)}
    for n in (updates.MANIFEST, updates.SIGNATURE):
        if n not in assets:
            bad.append(f"{r['tag_name']} has no {n}")
    if bad:
        return bad, warn, ""
    for n, a in assets.items():
        if not str(a.get("browser_download_url", "")).startswith("https://"):
            bad.append(f"{n} isn't at an https address")
    man = get(assets[updates.MANIFEST]["browser_download_url"], 64 << 10)
    sig = get(assets[updates.SIGNATURE]["browser_download_url"], 4 << 10).decode("ascii", "replace")
    if not updates.verify(man, sig):
        return bad + [f"{updates.MANIFEST} isn't signed with the key the servers have: they will refuse it"], warn, ""
    m = json.loads(man)
    if m.get("version") != ver:
        bad.append(f"The signed list says version {m.get('version')}, the tag says {ver}")
    inst = assets.get(m.get("installer"))
    if not inst:
        return bad + [f"The signed list's installer, {m.get('installer')}, isn't one of the release's files"], warn, ""
    if inst.get("size") != m.get("size"):
        bad.append(f"The installer on GitHub is {inst.get('size')} bytes; the signed list says {m.get('size')}")
    want = str(m.get("sha256", ""))
    if not re.fullmatch(r"[0-9a-f]{64}", want):
        bad.append("The signed list's SHA-256 isn't one")
    elif full:
        h, tmp = hashlib.sha256(), tempfile.mkdtemp(prefix="stormamp-check-")
        try:
            req = urllib.request.Request(inst["browser_download_url"], headers={"User-Agent": "StormAmp-check-release"})
            with urllib.request.urlopen(req, timeout=60) as resp:
                while True:
                    b = resp.read(1 << 20)
                    if not b:
                        break
                    h.update(b)
        finally:
            os.rmdir(tmp)
        if h.hexdigest() != want:
            bad.append("The installer downloaded isn't the one the signed list names (SHA-256 differs)")
    else:
        held = str(inst.get("digest") or "")
        if held.startswith("sha256:"):
            if held[7:] != want:
                bad.append("GitHub's SHA-256 for the installer isn't the one in the signed list")
        else:
            warn.append("GitHub gave no SHA-256 for the installer, so it wasn't compared (run with --full)")
    if floor and updates.vtuple(ver) <= updates.vtuple(floor):
        bad.append(f"{ver} isn't newer than {floor}: a server on {floor} won't be offered it")
    for pat in EXTRAS:
        if not any(re.fullmatch(pat, n) for n in assets):
            warn.append(f"No file like {pat.replace('.*', '*').replace(chr(92), '')} on the release (servers don't use it; people downloading by hand do)")
    if updates.vtuple(ver) > (1, 0, 1) and not any(re.fullmatch(r"ffmpeg-.*-source\.zip", n) for n in assets):
        warn.append("No ffmpeg-*-source.zip on the release: FFmpeg's licence (the GPL) wants its source beside the installer it's in")
    if m.get("beta") is True and not r.get("prerelease"):
        warn.append("The signed list calls it a beta but the release isn't marked a pre-release (servers on Stable still hold it back)")
    return bad, warn, f"{r['tag_name']}: {m.get('notes', '')[:80]}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag")
    ap.add_argument("--repo", default=REPO)
    ap.add_argument("--from", dest="floor", help="the version a server would be on")
    ap.add_argument("--full", action="store_true")
    a = ap.parse_args()
    try:
        bad, warn, summary = check(a.repo, a.tag, a.floor, a.full)
    except Exception as e:      # (a release that can't be read is one a server can't read)
        bad, warn, summary = [f"Couldn't read the release: {e}"], [], ""
    for w in warn:
        print("warning:", w)
    for b in bad:
        print("PROBLEM:", b)
    if bad:
        print("A server would NOT take this release.")
        return 1
    print(f"OK: a server would take {summary}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
