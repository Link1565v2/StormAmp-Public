"""Test fixtures: Home Assistant's own test harness (pytest-homeassistant-custom-component), and a throwaway
StormAmp (the real server code, temporary settings, no Plex: stormamp_test_server.py) to point it at."""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
STORMAMP = os.environ.get("STORMAMP_DIR") or os.path.dirname(os.path.dirname(HERE))
# (StormAmp's own Python, which has its packages; this one is Home Assistant's)
STORMAMP_PYTHON = os.environ.get("STORMAMP_PYTHON") or "python"
PORT = 8776

if sys.platform == "win32":
    # Home Assistant's harness turns sockets off for each test, but on Windows asyncio's own event loop needs one
    # to start; these tests only ever talk to 127.0.0.1 (the throwaway StormAmp), so they're left on here.
    import pytest_socket
    pytest_socket.disable_socket = lambda *a, **k: None
    pytest_socket.socket_allow_hosts = lambda *a, **k: None


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    yield


@pytest.fixture
def stormamp():
    """A fresh StormAmp for each test: {"url", "control", "read", "session", "cookie"}."""
    d = tempfile.mkdtemp()
    keys = os.path.join(d, "keys.json")
    p = subprocess.Popen([STORMAMP_PYTHON, "-I", os.path.join(HERE, "stormamp_test_server.py"), STORMAMP, str(PORT), keys],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f"http://127.0.0.1:{PORT}"
    try:
        for _ in range(100):
            if os.path.exists(keys) and os.path.getsize(keys):
                try:
                    urllib.request.urlopen(url + "/api/find", timeout=1).read()
                    break
                except OSError:
                    pass
            time.sleep(0.1)
        else:
            raise RuntimeError("The test StormAmp didn't start")
        yield {"url": url, **json.load(open(keys))}
    finally:
        p.kill()
        p.wait()


def player_call(sa, path, body=None):
    """As one of the person's StormAmp players would (their sign-in, not a key)."""
    h = {"X-PPE": "1", "Cookie": f"{sa['cookie']}={sa['session']}"}
    data = None
    if body is not None:
        data, h["Content-Type"] = json.dumps(body).encode(), "application/json"
    req = urllib.request.Request(sa["url"] + path, data=data, headers=h, method="POST" if body is not None else "GET")
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read() or b"null")
