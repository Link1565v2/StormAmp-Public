# StormAmp's Libation helper

This lets people with **Books** in StormAmp link their own Audible account. Their Audible books
then download into the one shared audiobooks folder Audiobookshelf watches. It runs Libation's
command line (LibationCli) in Libation's own Docker image, in place of the image's own
scan-and-download loop. StormAmp (`audible.py`) talks to it. See `helper.py` for its API.

It's set up on a Docker host in `/opt/libation`, port 9310. It replaces the plain
`rmcrackan/libation` container that's there now, and keeps the same config, database and
books folder.

- **Signing in:** StormAmp shows Amazon's sign-in page. The person signs in there, then
  pastes back the address the page ends up on ("page not found" is normal there).
  LibationCli turns that into its own sign-in tokens, kept in `/config` as before. Neither
  StormAmp nor the helper sees or keeps an Audible password.
- **Downloads:** every 30 minutes (`CHECK_EVERY`), after someone links, and on **Check now**,
  it scans those Audible libraries, then downloads what isn't downloaded yet, one book at a
  time.
  - A book two accounts both own is one book in Libation, so it's downloaded once.
  - Books already in the folder (Libation's database says so) aren't downloaded again.
  - A book that fails 3 times waits for someone's Check now.
- **Audiobookshelf:** once a book's downloaded, StormAmp asks Audiobookshelf to scan, as the
  owner. Keep Libation's own Audiobookshelf upload turned off, or books arrive twice.

## Setting it up (on the Docker host, once)

Copy `helper.py` and `Dockerfile` into `/opt/libation/helper/`. Then:

```sh
cd /opt/libation
mkdir -p helper-key
python3 -c "import secrets; print(secrets.token_urlsafe(32))" > helper-key/key
chmod 600 helper-key/key && chown -R 1000:1000 helper-key
```

Edit `compose.yaml`. Change the existing `libation` service as in the `compose.yaml` beside
this file:

- `build: ./helper` in place of `image: rmcrackan/libation`.
- `ports: - "9310:9310"`.
- The `helper-key` volume.
- Remove `SLEEP_TIME`: the helper does the checking.
- Keep your own `/data` line.

Then:

```sh
docker compose up -d --build
docker logs -f libation       # "StormAmp's Libation helper on port 9310; LibationCli ..."
```

In StormAmp, open **Books › Audible** and choose **Set up**. Give `http://192.168.1.30:9310` and
paste the key (`cat /opt/libation/helper-key/key`).

## Looking after it

- **Logs:** `docker logs -f libation`.
- **Updating Libation:** `docker compose build --pull && docker compose up -d`.
- **A new key:** write a new `helper-key/key`, then enter it again in StormAmp. It's read on
  every request.
- **If the sign-in page doesn't work,** sign in by hand:
  `docker exec -it libation LibationCli login-external --libationFiles /config --locale au --account you@example.com`.
  Then **Link** in StormAmp with that account. The owner's StormAmp can link an account
  that's signed in already; others need the page.
- **Unlink** (StormAmp) removes that account from Libation's `AccountsSettings.json`. The
  file as it was is kept as `AccountsSettings.json.before-unlink`. Its books stay downloaded.
- **Testing without Audible:** `python tests\check_libation.py` runs the helper against a
  stand-in LibationCli (`tests/fake_libationcli.py`).

## No warranty

The Libation helper is provided **as is, with no warranty of any kind**, and you use it **at your own
risk**, as with all of StormAmp (see [No warranty](../README.md#no-warranty) in the main README). The StormAmp
authors aren't liable for any loss or damage from using it. The full terms are sections 15 and 16 of the
[AGPL-3.0](../LICENSE).
