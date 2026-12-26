"""Sign in with Plex (plex.tv's PIN sign-in, as used by Plexamp and other Plex apps).

1. new_pin(): plex.tv gives a PIN; the browser goes to auth_url() and signs in on Plex's
   own page (the app never sees the password), then Plex sends it back to the app.
2. pin_token(): once signed in, plex.tv hands the PIN's account token to this server.
3. account() and server_access(): who it is, and their access to this Plex server (a
   token that only works on this server, or nothing if it isn't shared with them).
   owned_servers(): when setting the app up, the servers the account owns.
The account token is used only for those calls and then dropped; only the server access
is kept (encrypted, see auth.Users). Except an account in a Plex Home (home_users), whose
token the device keeps (encrypted, auth.Homes) to switch between its users, as Plex does.
"""
import json
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

PRODUCT = "StormAmp"


class PlexAuthError(Exception):
    pass


def _call(method, url, client_id, token=None):
    headers = {"Accept": "application/json", "X-Plex-Product": PRODUCT, "X-Plex-Version": "1.0",
               "X-Plex-Client-Identifier": client_id, "X-Plex-Device-Name": "StormAmp server",
               "X-Plex-Platform": "Web"}
    if token:
        headers["X-Plex-Token"] = token
    req = urllib.request.Request(url, method=method, headers=headers, data=b"" if method == "POST" else None)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        raise PlexAuthError(f"plex.tv: HTTP {e.code}") from None
    except (urllib.error.URLError, OSError) as e:
        raise PlexAuthError(f"Can't reach plex.tv ({getattr(e, 'reason', e)})") from None


def _xml(url, client_id, token):
    """plex.tv's older calls answer in XML rather than JSON."""
    headers = {"Accept": "application/xml", "X-Plex-Product": PRODUCT, "X-Plex-Version": "1.0",
               "X-Plex-Client-Identifier": client_id, "X-Plex-Device-Name": "StormAmp server",
               "X-Plex-Platform": "Web", "X-Plex-Token": token}
    req = urllib.request.Request(url, method="GET", headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            body = r.read()
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise PlexAuthError("Plex wouldn't say who your server is shared with: it didn't accept "
                                "this server's token. Signing in to Plex again (Settings > Plex Server) "
                                "gives StormAmp a fresh one.") from None
        raise PlexAuthError(f"plex.tv: HTTP {e.code}") from None
    except (urllib.error.URLError, OSError) as e:
        raise PlexAuthError(f"Can't reach plex.tv ({getattr(e, 'reason', e)})") from None
    try:
        return ET.fromstring(body)
    except ET.ParseError:
        raise PlexAuthError("plex.tv sent something this doesn't understand") from None


def shared_people(client_id, token, machine_id):
    """Everyone this Plex server is shared with, whether or not they have ever opened StormAmp:
    [{"id", "name", "username", "email", "thumb", "home"}].

    plex.tv's own list of the account's users, kept to the ones who have this server. Their "id"
    is the Plex account id, which is what someone signs in here as (account()), so the owner can
    allow things before a first sign-in and it takes hold the moment they do.
    """
    out = []
    for u in _xml("https://plex.tv/api/users", client_id, token):
        if u.tag != "User":
            continue
        mine = [s for s in u if s.tag == "Server" and s.attrib.get("machineIdentifier") == machine_id]
        if machine_id and not mine:
            continue                                 # (shared with the account, but not this server)
        uid = str(u.attrib.get("id") or "")
        if not uid:
            continue
        out.append({"id": uid,
                    "name": u.attrib.get("title") or u.attrib.get("username") or "Plex user",
                    "username": u.attrib.get("username") or "",
                    "email": u.attrib.get("email") or "",
                    "thumb": u.attrib.get("thumb") or "",
                    "home": u.attrib.get("home") in ("1", "true")})
    return out


# Plex Home (26 Dec 2026): an account in a Plex Home can be any of its users, managed ones (no sign-in of their own)
# included, as in Plex's own "Select User". plex.tv's older calls, as python-plexapi makes them: the Home's users,
# and switching to one (with their Home PIN, if they have one) for that user's own account token.
class HomeError(PlexAuthError):
    def __init__(self, msg, status=None):
        super().__init__(msg)
        self.status = status


def _home(method, url, client_id, token):
    headers = {"Accept": "application/xml", "X-Plex-Product": PRODUCT, "X-Plex-Version": "1.0",
               "X-Plex-Client-Identifier": client_id, "X-Plex-Device-Name": "StormAmp server",
               "X-Plex-Platform": "Web", "X-Plex-Token": token}
    req = urllib.request.Request(url, method=method, headers=headers, data=b"" if method == "POST" else None)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            body = r.read()
    except urllib.error.HTTPError as e:
        raise HomeError(f"plex.tv: HTTP {e.code}", e.code) from None
    except (urllib.error.URLError, OSError) as e:
        raise HomeError(f"Can't reach plex.tv ({getattr(e, 'reason', e)})") from None
    try:
        return ET.fromstring(body)
    except ET.ParseError:
        raise HomeError("plex.tv sent something this doesn't understand") from None


def _yes(v):
    return str(v or "").lower() in ("1", "true")


def home_users(client_id, token):
    """The Plex Home this account is in: [{"id", "uuid", "name", "thumb", "admin", "protected", "restricted",
    "guest"}] ("protected": they have a Home PIN). [] for an account that isn't in a Home."""
    out = []
    for u in _home("GET", "https://plex.tv/api/home/users", client_id, token):
        uid = str(u.attrib.get("id") or "")
        if u.tag != "User" or not uid.isdigit():
            continue
        out.append({"id": uid, "uuid": u.attrib.get("uuid") or "",
                    "name": u.attrib.get("title") or u.attrib.get("username") or "Plex user",
                    "thumb": u.attrib.get("thumb") or "", "admin": _yes(u.attrib.get("admin")),
                    "protected": _yes(u.attrib.get("protected")), "restricted": _yes(u.attrib.get("restricted")),
                    "guest": _yes(u.attrib.get("guest"))})
    return out


def switch_home_user(client_id, token, user_id, pin=None):
    """That Home user's own account token. A wrong or missing Home PIN: HomeError with status 401 or 403."""
    q = "?" + urllib.parse.urlencode({"pin": pin}) if pin else ""
    r = _home("POST", f"https://plex.tv/api/home/users/{int(user_id)}/switch{q}", client_id, token)
    tok = r.attrib.get("authenticationToken") or r.attrib.get("authToken")
    if not tok:
        raise HomeError("plex.tv didn't switch to them")
    return tok


def new_pin(client_id, strong=True):
    """{"id", "code"} for a new sign-in. strong=False: a short code to type in at
    plex.tv/link (for a TV, where Plex's sign-in page can't be shown)."""
    p = _call("POST", f"https://plex.tv/api/v2/pins?strong={'true' if strong else 'false'}", client_id)
    return {"id": int(p["id"]), "code": str(p["code"])}


def auth_url(client_id, code, forward_url):
    q = urllib.parse.urlencode({"clientID": client_id, "code": code, "forwardUrl": forward_url,
                                "context[device][product]": PRODUCT})
    return f"https://app.plex.tv/auth#?{q}"


def pin_token(client_id, pin_id):
    """The account token once the person has signed in on Plex's page, else None."""
    return _call("GET", f"https://plex.tv/api/v2/pins/{int(pin_id)}", client_id).get("authToken") or None


def account(client_id, token):
    """{"id", "name", "username", "email", "thumb"} of the signed-in Plex account ("name" is what
    Plex shows, which may be a display name; "username" is the account's own, if it has one).
    The e-mail is only used to recognise someone the owner allowed things to before they ever
    signed in (app.take_waiting_grants); it isn't kept."""
    u = _call("GET", "https://plex.tv/api/v2/user", client_id, token)
    return {"id": str(u["id"]), "name": u.get("title") or u.get("username") or "Plex user",
            "username": u.get("username") or "", "email": u.get("email") or "", "thumb": u.get("thumb")}


def server_access(client_id, token, machine_id):
    """{"owned": bool, "token": access token for this server} or None if the account has
    no access to the Plex server with this machine id."""
    for r in _call("GET", "https://clients.plex.tv/api/v2/resources?includeHttps=1", client_id, token) or []:
        if r.get("clientIdentifier") == machine_id and "server" in (r.get("provides") or ""):
            return {"owned": bool(r.get("owned")), "token": r.get("accessToken")}
    return None


def owned_servers(client_id, token):
    """The Plex servers this account owns: [{"id", "name", "token", "connections"}], each
    connection {"uri", "protocol", "address", "port", "local", "relay"}."""
    out = []
    for r in _call("GET", "https://clients.plex.tv/api/v2/resources?includeHttps=1", client_id, token) or []:
        if not r.get("owned") or "server" not in (r.get("provides") or "") or not r.get("accessToken"):
            continue
        conns = [{"uri": c.get("uri"), "protocol": c.get("protocol"), "address": c.get("address"),
                  "port": c.get("port"), "local": bool(c.get("local")), "relay": bool(c.get("relay"))}
                 for c in r.get("connections") or [] if c.get("uri")]
        out.append({"id": r["clientIdentifier"], "name": r.get("name") or "Plex server",
                    "token": r["accessToken"], "connections": conns})
    return out
