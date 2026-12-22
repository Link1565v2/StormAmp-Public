"""Offline: who the Plex server is shared with (plexauth.shared_people). A stand-in plex.tv
answers in XML, as the real one does; no Plex account and no token of anyone's is involved.
What matters here is that only this server's people come back, that their id is the account id
someone signs in as, and that a refusal says something the owner can act on."""
import http.server
import os
import sys
import threading

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
import plexauth  # noqa: E402

bad = []


def is_(what, got, want):
    if got != want:
        bad.append(f"{what}: {got!r} - wanted {want!r}")


USERS = b"""<?xml version="1.0" encoding="UTF-8"?>
<MediaContainer friendlyName="myPlex" size="5">
  <User id="111" title="Guest" username="guest" email="guest@example.com" thumb="https://example.com/b.png" home="0">
    <Server id="9" serverId="1" machineIdentifier="MINE" name="Storm" owned="0"/>
  </User>
  <User id="222" title="Sam" username="sam" email="sam@example.com" thumb="" home="0">
    <Server id="10" serverId="2" machineIdentifier="SOMEONE-ELSES" name="Other" owned="0"/>
  </User>
  <User id="333" title="Kid" username="" email="" thumb="" home="1" restricted="1">
    <Server id="11" serverId="1" machineIdentifier="MINE" name="Storm" owned="0"/>
  </User>
  <User email="nobody@example.com"/>              <!-- no id at all: not someone we can allow anything -->
  <Device id="555" name="not a user"/>
</MediaContainer>
"""


class Fake(http.server.BaseHTTPRequestHandler):
    """Plays plex.tv: the account's users, or a refusal."""
    mode = "ok"
    seen = {}

    def do_GET(self):
        Fake.seen = {k.lower(): v for k, v in self.headers.items()}
        if Fake.mode == "no":
            self.send_response(401)
            self.end_headers()
            return
        if Fake.mode == "rubbish":
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b"<html>not xml at all")
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/xml")
        self.end_headers()
        self.wfile.write(USERS)

    def log_message(self, *a):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Fake)
threading.Thread(target=srv.serve_forever, daemon=True).start()
WHERE = f"http://127.0.0.1:{srv.server_address[1]}/api/users"

real_xml = plexauth._xml


def xml(url, client_id, token):                      # (the call itself, at the stand-in)
    return real_xml(WHERE, client_id, token)


plexauth._xml = xml

# ---------------------------------------------------------------- only this server's people
got = plexauth.shared_people("cid", "token", "MINE")
is_("only the ones with this server", [p["id"] for p in got], ["111", "333"])
is_("their name", got[0]["name"], "Guest")
is_("their account id, which is what they sign in as", got[0]["id"], "111")
is_("what Plex knows of them", [got[0]["username"], got[0]["email"]], ["guest", "guest@example.com"])
is_("a managed one in the home is marked", [p["home"] for p in got], [False, True])
is_("one with no name of its own still gets one", got[1]["name"], "Kid")

# ---------------------------------------------------------------- the awkward ones
is_("no machine id: everybody", len(plexauth.shared_people("cid", "token", "")), 3)
is_("one with no id at all is left out", [p["id"] for p in plexauth.shared_people("cid", "token", "")], ["111", "222", "333"])

# ---------------------------------------------------------------- what the owner is told
Fake.mode = "no"
try:
    plexauth.shared_people("cid", "token", "MINE")
    bad.append("plex.tv refusing: should have raised")
except plexauth.PlexAuthError as e:
    is_("a refusal says what to do about it", "signing in to plex again" in str(e).lower(), True)

Fake.mode = "rubbish"
try:
    plexauth.shared_people("cid", "token", "MINE")
    bad.append("plex.tv talking nonsense: should have raised")
except plexauth.PlexAuthError as e:
    is_("nonsense from plex.tv is caught", "understand" in str(e), True)

# ---------------------------------------------------------------- it asks as this app
Fake.mode = "ok"
plexauth.shared_people("cid", "tok", "MINE")
is_("it says who it is", Fake.seen.get("x-plex-client-identifier"), "cid")
is_("and shows the token", Fake.seen.get("x-plex-token"), "tok")

plexauth._xml = real_xml
srv.shutdown()
print("plexpeople ok" if not bad else "FAILED:\n" + "\n".join(bad))
sys.exit(1 if bad else 0)
