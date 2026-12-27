# tvsign: the Samsung TV app, signed and installed from the StormAmp Player app

Each person signs the StormAmp launcher for Samsung TVs (`tizen/`) with their own Samsung certificates and installs
it on their own TVs, from the StormAmp Player app on their own computer (Windows app, Linux app). Their certificates
stay where they are (only the folder is named) and the two passwords are kept in the app's secret store
(ytmclient's `Secrets/`: DPAPI for this Windows account; a 0600 file in `~/.local/share/stormamp` on Linux), never
in the plain settings file and never sent to the server. A port of the server's `samsungtv.py`.

What the server is asked (the "tvapp" grant, per person): the launcher's files (`GET /api/tvapp/launcher`), and,
for the relay, whether an API key ("tvapps") asked for an update or a check (`GET /api/tvapp/relay/next`, held
open), with how things stand here and how each job went (`POST /api/tvapp/relay/state`). See `tvrelay.py`.

| File | What's in it |
|---|---|
| `SamsungTv.cs` | Settings (`<data>/tvsign.json`), TVs (add, find, check, update, remove), the job and its state, the page's actions (`Call`) |
| `Tizen.cs` | Samsung's tools found (chosen folder, own copy, home folders, drive roots), Get Tizen CLI (pinned size and SHA-256), running them |
| `Certs.cs` | Certificate folders found, passwords checked against the .p12's own MAC, profiles saved and forgotten |
| `Signing.cs` | Signing as `samsungtv.py`'s `_sign`: temporary profile, `.tizen-cli-config` swapped and put back byte for byte, `.pwd` files (Windows) or a pseudo-terminal through `script` (Linux), unsigned packages refused, builds kept |
| `Server.cs` | The launcher's files (kept in `<data>/tvsign/`), automatic updates (every 30 minutes, never while a TV plays), the relay |

Used by `windows/StormAmpPlayer` (MainForm's `TvApps`, Bridge.cs `tvSign`/`tvState`/`tvCall`) and by the Linux app's
helper (`linux/helper/TvSign.cs`, the "tvsign" job; `linux/StormAmpPlayer/src/tvsign.js`). The page's calls:
`tvSign()`, `tvState()`, `tvCall(id, action, json)` answered by `ppeTvDone(id, result)`, and `ppeTv(state)` on
every change.

## Checks

```
dotnet build tvsign/selftest
tvsign/selftest/bin/Debug/net8.0/StormAmp.TvSign.SelfTest              # stand-in tizen/sdb and server, no TV
tvsign/selftest/bin/Debug/net8.0/StormAmp.TvSign.SelfTest real <tizen-studio> <certificates folder> <password>
```

The first uses this program again as the stand-in `tizen` and `sdb`, generated .p12s and a stand-in StormAmp server
on 127.0.0.1, and never looks in the computer's own home folders, Tizen or signing keys. `real` signs the launcher
with Samsung's real packager: use test certificates only. On Linux, publish it self-contained
(`dotnet publish tvsign/selftest -c Release -r linux-x64 --self-contained -p:PublishSingleFile=true`) and give
`--launcher <copy of tizen/>`. `selftest/helper-linux.py` drives the real Linux helper's tvsign job the same way
(stand-in server and sdb, Samsung's real packager).
