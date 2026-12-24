"""Encrypt small secrets with Windows DPAPI: only this Windows account, on this PC, can
read them back. Used for the Plex access of people who sign in with Plex (users.json).

Elsewhere (Linux, the Docker image, 23 Dec 2026) there's no DPAPI: protect/unprotect come from
keyfile.py instead (AES-GCM with a key file of this server's own). Windows is unchanged."""
import base64
import os

if os.name != "nt":
    from keyfile import protect, unprotect, use_folder   # noqa: F401  (Linux: keyfile.py)
else:
    import ctypes
    from ctypes import wintypes

    class _Blob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    _crypt32 = ctypes.windll.crypt32
    _kernel32 = ctypes.windll.kernel32
    _ENTROPY = b"Playlists app: Plex access"  # ties the data to this app as well
    _UI_FORBIDDEN = 0x1

    def _blob(data):
        buf = ctypes.create_string_buffer(data, len(data))
        return _Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), buf

    def _call(fn, data):
        inp, _a = _blob(data)
        ent, _b = _blob(_ENTROPY)
        out = _Blob()
        if not fn(ctypes.byref(inp), None, ctypes.byref(ent), None, None, _UI_FORBIDDEN, ctypes.byref(out)):
            raise OSError(ctypes.get_last_error() or "DPAPI call failed")
        try:
            return ctypes.string_at(out.pbData, out.cbData)
        finally:
            _kernel32.LocalFree(out.pbData)

    def protect(text):
        return base64.b64encode(_call(_crypt32.CryptProtectData, text.encode("utf-8"))).decode("ascii")

    def unprotect(stored):
        return _call(_crypt32.CryptUnprotectData, base64.b64decode(stored)).decode("utf-8")

    def use_folder(folder):
        """(Windows: nothing to do - DPAPI's key is the Windows account's.)"""
