"""Puts a passphrase on the release-signing key (audit 2026-11-27: it had none), for you to run yourself:

    python -I installer\\protect_release_key.py [<private key .pem>]

The key is private\\release-signing\\stormamp-release-key.pem by default. You type the passphrase twice (it isn't
shown or kept anywhere); the key is written back encrypted with it, after checking the encrypted copy opens with that
passphrase and is the same key. From then on installer\\sign_release.py (release.ps1, dev-release.ps1) asks for it.

Keep the passphrase somewhere safe, like your password manager: without it the key can't sign, and every StormAmp
server only takes releases signed with this key. Nothing is printed of the key or the passphrase."""
import getpass
import os
import sys

from cryptography.hazmat.primitives import serialization

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def raw_public(key):
    return key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "private", "release-signing", "stormamp-release-key.pem")
    with open(path, "rb") as f:
        pem = f.read()
    try:
        key = serialization.load_pem_private_key(pem, password=None)
    except TypeError:
        sys.exit("This key has a passphrase already: nothing was changed")
    phrase = getpass.getpass("A passphrase for the release key: ")
    if len(phrase) < 12:
        sys.exit("At least 12 characters, please: nothing was changed")
    if getpass.getpass("The same again: ") != phrase:
        sys.exit("Those weren't the same: nothing was changed")
    out = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.BestAvailableEncryption(phrase.encode("utf-8")))
    # (the encrypted copy opens with that passphrase and is the same key, before it replaces the old file)
    if raw_public(serialization.load_pem_private_key(out, password=phrase.encode("utf-8"))) != raw_public(key):
        sys.exit("The encrypted copy didn't check out: nothing was changed")
    tmp = path + ".new"
    with open(tmp, "wb") as f:
        f.write(out)
    os.replace(tmp, path)
    print("The release key has a passphrase now. sign_release.py will ask for it.")


if __name__ == "__main__":
    main()
