"""Signs a release's stormamp-release.json with the project's private key (installer\\release.ps1 runs this):
writes stormamp-release.json.sig (base64 Ed25519), then checks it with the public key the servers have (updates.py).

    python -I installer\\sign_release.py <stormamp-release.json> [<private key .pem>]

The key is private\\release-signing\\stormamp-release-key.pem by default: never in git, never shared.
A key with a passphrase (installer\\protect_release_key.py adds one; audit 2026-11-27) asks for it here, or takes it
from STORMAMP_RELEASE_KEY_PASSPHRASE. One without still works."""
import base64
import getpass
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import updates  # noqa: E402

from cryptography.hazmat.primitives import serialization  # noqa: E402


def load_key(pem):
    """The private key; its passphrase asked for (or STORMAMP_RELEASE_KEY_PASSPHRASE) only if it has one."""
    try:
        return serialization.load_pem_private_key(pem, password=None)
    except TypeError:                                # ("Password was not given but private key is encrypted")
        pass
    said = os.environ.get("STORMAMP_RELEASE_KEY_PASSPHRASE")
    phrase = said if said is not None else getpass.getpass("The release key's passphrase: ")
    try:
        return serialization.load_pem_private_key(pem, password=phrase.encode("utf-8"))
    except ValueError:
        sys.exit("That isn't the release key's passphrase: nothing was signed")


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    man = sys.argv[1]
    key_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "private", "release-signing", "stormamp-release-key.pem")
    with open(key_path, "rb") as f:
        key = load_key(f.read())
    with open(man, "rb") as f:
        data = f.read()
    sig = base64.b64encode(key.sign(data)).decode("ascii")
    with open(man + ".sig", "w", encoding="ascii", newline="\n") as f:
        f.write(sig + "\n")
    if not updates.verify(data, sig):
        os.remove(man + ".sig")
        sys.exit("The signature doesn't check out with updates.PUBLIC_KEY: is this the project's key?")
    print("Signed", man)


if __name__ == "__main__":
    main()
