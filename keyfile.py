"""dpapi.py's protect/unprotect where there's no Windows DPAPI (Linux, the Docker image; 23 Dec 2026).

AES-GCM with a key of this server's own: `secret.key` in the data folder (made the first time, readable
only by the account the server runs as), or the file STORMAMP_SECRET_KEY_FILE names (a Docker secret, say,
so the key isn't kept beside what it locks). As with DPAPI, losing the key means signing in again, and a
secret stored by a Windows server can't be read here (nor this one's there)."""
import base64
import os
import threading

_MAGIC = b"SAK1"                    # marks this kind (and version) of stored secret
_AAD = b"StormAmp: stored secret"   # ties the data to this app, as DPAPI's entropy does
_where = {"folder": None}
_key = []
_lock = threading.Lock()


def use_folder(folder):
    """The data folder, where secret.key is kept (app.py says, as it starts)."""
    _where["folder"] = folder


def _key_path():
    named = os.environ.get("STORMAMP_SECRET_KEY_FILE")
    if named:
        return named, False
    folder = _where["folder"] or os.environ.get("STORMAMP_DATA")
    if not folder:
        raise OSError("no data folder to keep secret.key in")
    return os.path.join(folder, "secret.key"), True


def _load():
    with _lock:
        if _key:
            return _key[0]
        path, may_make = _key_path()
        try:
            with open(path, "rb") as f:
                raw = f.read().strip()
        except FileNotFoundError:
            if not may_make:
                raise OSError(f"the secret key file {path} isn't there") from None
            raw = base64.b64encode(os.urandom(32))
            # (only the owner may read it, and never written over one that appeared meanwhile)
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as f:
                f.write(raw + b"\n")
        try:
            key = base64.b64decode(raw, validate=True)
        except ValueError:
            raise OSError(f"the secret key in {path} isn't readable") from None
        if len(key) != 32:
            raise OSError(f"the secret key in {path} isn't 32 bytes")
        _key.append(key)
        return key


def protect(text):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    nonce = os.urandom(12)
    sealed = AESGCM(_load()).encrypt(nonce, text.encode("utf-8"), _AAD)
    return base64.b64encode(_MAGIC + nonce + sealed).decode("ascii")


def unprotect(stored):
    from cryptography.exceptions import InvalidTag
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    data = base64.b64decode(stored)
    if not data.startswith(_MAGIC) or len(data) < len(_MAGIC) + 12 + 16:
        raise OSError("not a secret this server stored (a Windows server's, or damaged)")
    nonce, sealed = data[len(_MAGIC):len(_MAGIC) + 12], data[len(_MAGIC) + 12:]
    try:
        return AESGCM(_load()).decrypt(nonce, sealed, _AAD).decode("utf-8")
    except InvalidTag:
        raise OSError("this secret was locked with a different key") from None
