r"""The Home Assistant integration's own tests (homeassistant\tests, 10 tests: Home Assistant's test harness against a
throwaway StormAmp; audit 2026-11-27, M24: only ever run by hand). Only with `python tests\run_all.py --ha` (or
named: `run_all.py homeassistant`).

They need Home Assistant's test harness (pip install pytest-homeassistant-custom-component), best in a Python of
its own: STORMAMP_HA_PYTHON names that Python (else homeassistant\.venv's, else this one). With no harness there it
fails and says how to get one, unless STORMAMP_ALLOW_NO_HA=1.
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HA = os.path.join(os.path.dirname(HERE), "homeassistant")

cands = [os.environ.get("STORMAMP_HA_PYTHON") or "",
         os.path.join(HA, ".venv", "Scripts", "python.exe"), os.path.join(HA, ".venv", "bin", "python"), sys.executable]
py = next((c for c in cands if c and os.path.exists(c)), sys.executable)
has = subprocess.run([py, "-c", "import pytest_homeassistant_custom_component, pytest"], capture_output=True, timeout=120).returncode == 0
if not has:
    why = (f"no Home Assistant test harness in {py} (make one: python -m venv homeassistant\\.venv, then "
           "homeassistant\\.venv\\Scripts\\pip install pytest-homeassistant-custom-component)")
    if os.environ.get("STORMAMP_ALLOW_NO_HA") == "1":
        print(f"SKIP  {why} (STORMAMP_ALLOW_NO_HA=1)")
        sys.exit(0)
    print(f"FAIL  {why}; or set STORMAMP_ALLOW_NO_HA=1 to skip it")
    sys.exit(1)

# (the throwaway StormAmp the tests start runs on this Python, the server's own: STORMAMP_PYTHON, homeassistant\README.md)
env = dict(os.environ, STORMAMP_PYTHON=os.environ.get("STORMAMP_PYTHON") or sys.executable)
if os.name == "nt":
    # (Home Assistant is Linux-only: stand-in fcntl and resource modules, just enough for its harness to import)
    env["PYTHONPATH"] = os.pathsep.join([os.path.join(HA, "tests", "winstubs")] + ([env["PYTHONPATH"]] if env.get("PYTHONPATH") else []))
r = subprocess.run([py, "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests"], cwd=HA, env=env, capture_output=True, text=True,
                   encoding="utf-8", errors="replace", timeout=900)
out = (r.stdout or "") + (r.stderr or "")
print(out[-4000:])
if r.returncode:
    print("FAIL  the Home Assistant integration's tests")
    sys.exit(1)
print("PASS  the Home Assistant integration's tests")
