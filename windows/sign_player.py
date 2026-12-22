"""Signs a published StormAmp Player (windows\\publish.ps1 runs this, audit 2026-11-17).

    python -I windows\\sign_player.py <version> <size> <sha256> [<private key .pem>]

Prints the signature (base64, DER ECDSA P-256 over SHA-256) of the line

    StormAmpPlayer|<version>|<size>|<sha256 in lower case>

which publish.ps1 puts in pcapp\\StormAmpPlayer.json as "signature". The app's updater (Updater.cs) checks it with
the public key built into the app (Updater.PublicKey) before it offers or installs an update, so a copy changed on
the way (plain http at home) or on the server isn't taken. The key is
private\\release-signing\\windows-app-key.pem by default: never in git, never shared.

    python -I windows\\sign_player.py --new-key     makes that key (once), and prints the public half for Updater.cs
"""
import base64
import os
import sys

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEY = os.path.join(ROOT, "private", "release-signing", "windows-app-key.pem")


def message(version, size, sha256):
    return f"StormAmpPlayer|{version}|{int(size)}|{sha256.lower()}".encode("ascii")


def public_b64(key):
    return base64.b64encode(key.public_key().public_bytes(serialization.Encoding.DER,
                                                          serialization.PublicFormat.SubjectPublicKeyInfo)).decode("ascii")


def main():
    if sys.argv[1:2] == ["--new-key"]:
        if os.path.exists(KEY):
            sys.exit(f"There's a key at {KEY} already: not replaced (installed apps check updates with its public half)")
        key = ec.generate_private_key(ec.SECP256R1())
        os.makedirs(os.path.dirname(KEY), exist_ok=True)
        with open(KEY, "xb") as f:
            f.write(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                      serialization.NoEncryption()))
        print(public_b64(key))
        return
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    version, size, sha = sys.argv[1:4]
    with open(sys.argv[4] if len(sys.argv) > 4 else KEY, "rb") as f:
        key = serialization.load_pem_private_key(f.read(), password=None)
    data = message(version, size, sha)
    sig = key.sign(data, ec.ECDSA(hashes.SHA256()))
    try:
        key.public_key().verify(sig, data, ec.ECDSA(hashes.SHA256()))
    except InvalidSignature:
        sys.exit("The signature didn't check out")
    print(base64.b64encode(sig).decode("ascii"))


if __name__ == "__main__":
    main()
