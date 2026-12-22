# ytmclient - YouTube Music uploads from the person's own computer

Uploading to YouTube Music needs a signed-in YouTube *web* session. Google won't let an app make
one (a sign-in page inside an app is answered "This browser or app may not be secure"), and a
server that uploads on your behalf has to hold your sign-in in the clear while it does. Nobody
can make that untrue.

So StormAmp offers three ways, and this is the third: **the sign-in never leaves the person's own
computer.** A front end on their PC signs them in, keeps the cookies there, uploads to Google
itself, and tells StormAmp's server only which upload turned out to be which song. The server
never holds the credential and never uploads for them.

What it costs them: uploads happen while that app is running. Either way somebody presses
Upload (nothing uploads by itself), but the server's way does it with nothing of theirs open.

## What's in here, and what isn't

Everything that isn't a window. No UI code, and the project is `net8.0`, **not**
`net8.0-windows`, on purpose: the Windows app (`windows/StormAmpPlayer`) references it, and a
Linux front end later uses the same code unchanged. Nothing about uploads should live in a front
end.

| File | What it does |
| --- | --- |
| `Cookies.cs` | A sign-in as a cookie header: reading it, merging in what Google hands back, throwing away everything that isn't the sign-in. The same rules as the server's `ytmusic.py`. |
| `Session.cs` | One signed-in session: the `SAPISIDHASH` header each request needs, and keeping it from lapsing. Also `Endpoints`, so a test can point all this at a stand-in. |
| `BrowserSignIn.cs` | The sign-in itself: a real browser, in two steps (below). |
| `Uploads.cs` | The two calls that send a file to YouTube Music. |
| `Finding.cs` | Asking YouTube Music what's been uploaded, so a song just sent can be found again once it's processed. |
| `StormAmpServer.cs` | The three things asked of StormAmp: what to upload, the file for one song, and taking the result. |
| `YtmUploader.cs` | The whole thing tied together: sign in, sign out, renew, a run of uploads, and the relay loop. This is what a front end drives. |
| `Relay.cs` | Syncing through this computer: making the server's YouTube Music calls with the session kept here, and refusing any call a sync doesn't make. |
| `Secrets/` | Where the sign-in is kept. The only per-OS piece. |
| `selftest/` | Offline checks (below). |

## Signing in, in two steps

Google refuses a sign-in inside an app's own web view, and also refuses one in a browser that is
being remote-controlled. So:

1. A **plain** browser window opens on a profile of this app's own (never the person's everyday
   one), at Google's sign-in page. They sign in there and close it.
2. Only then is the same browser started again on that same profile - hidden, loading no page,
   with its debugging port open - purely to read the cookies the sign-in left.

The cookies are read over the browser's own DevTools protocol (a WebSocket; `Storage.getCookies`,
or `Network.getAllCookies` for a browser that only has that). Reading the browser's cookie
database directly would not travel: it's encrypted differently on every OS and browser.

Edge, Chrome, Brave and Chromium can be the sign-in window. **Firefox can't yet**: it speaks
WebDriver BiDi rather than Chromium's protocol, and that isn't written here (the server's
`ytmusic.BrowserSignIn` does have it, if it's wanted later). If Firefox is the only browser on
the machine, `BrowserSignIn.Pick` returns null and the front end says so, rather than opening a
window whose cookies can't be read.

## Staying signed in

Asking `music.youtube.com` for its page hands back the cookies Google rotates (`SIDCC`,
`__Secure-1PSIDCC`, `__Secure-3PSIDCC`), which is the whole of what a browser sitting on that page
renews - measured over two of the owner's hourly renewals. So no browser needs to stay open. A
page fetch that rotates **nothing** is how a lapsed sign-in looks: the page is served to anyone,
signed in or not, so what tells them apart is whether Google bothers.

## Uploading

Two calls, each with a `SAPISIDHASH` authorization header (SHA-1 of
`<unix seconds> <SAPISID> <origin>`, sent as `SAPISIDHASH <seconds>_<hex>`; the cookie used is
`__Secure-3PAPISID`):

1. `POST https://upload.youtube.com/upload/usermusic/http?authuser=0` with
   `X-Goog-Upload-Command: start`, `X-Goog-Upload-Protocol: resumable`,
   `X-Goog-Upload-Header-Content-Length: <size>` and the body `filename=<name>`. It answers with
   `X-Goog-Upload-URL`.
2. `POST` the bytes there with `X-Goog-Upload-Command: upload, finalize` and
   `X-Goog-Upload-Offset: 0`.

300 MB a file, and mp3/m4a/wma/flac/ogg only. Worked out from `ytmusicapi`'s
`UploadsMixin.upload_song`, which is what the server uses.

## Where the sign-in is kept

Behind one small interface, `ISecretStore`, because it's the only thing that has to differ per
operating system.

- **Windows** (`WindowsDpapiStore`): encrypted with DPAPI for the current user, so only that
  Windows account on that PC can read it back, and tied to this app by extra entropy. The same
  way the server keeps its own secrets (`dpapi.py`).
- **Linux** (`LinuxFileStore`): a 0600 file under `$XDG_DATA_HOME/stormamp`. Be clear about what
  that is: kept out of other users' reach by its permissions, and no better - anything running as
  that user can read it. The desktop keyring (libsecret / Secret Service) is the stronger thing
  and the intended next store; it goes beside this one as another `ISecretStore` and nothing
  above changes.

## How a run of uploads goes

`YtmUploader.RunAsync`:

1. Renew the sign-in (it's used, so it mustn't be stale).
2. Ask StormAmp what's waiting (`GET /api/ytm/client/pending`): songs in the playlists being
   copied that YouTube Music hasn't got.
3. For each: fetch the file from StormAmp (`GET /api/ytm/client/file/<ratingKey>` - StormAmp makes
   it ready, converting if it has to, and the answer's headers carry the tags it went up with),
   send it to YouTube Music, then delete the copy.
4. Then wait, looking every 20 seconds, for YouTube Music to finish processing each one. Once an
   upload that could be a song turns up, the shortlist goes to StormAmp
   (`POST /api/ytm/client/done`) and **StormAmp** decides which upload is which song, with the
   same matching it uses for its own uploads. After 20 minutes it stops waiting; a song left over
   isn't lost - Look again on it in StormAmp finds it.

Only the uploads whose titles could be the song are sent, not everything the person has uploaded:
the server has no business knowing about uploads it didn't ask for.

## Syncing through this computer

Since 29 August 2025 YouTube Music answers every request made with a Google sign-in from an app
like StormAmp with HTTP 400 (ytmusicapi issue 813, still open). So a YouTube *session* is the
only thing that syncs playlists - and for someone who chose this way, it's on their PC and must
stay there.

So the server runs the sync as it always does (`musicservices.py`, with ytmusicapi), but each
YouTube Music call is handed to this app instead (`ytmrelay.py` on the server):

1. The app asks "anything for me?" (`GET /api/ytm/relay/next`), and the server holds that
   question open for up to 25 seconds until there is. That's how a PC behind someone's home
   router can be reached at all, and while it keeps asking, the server counts the app as open.
2. It checks the call is one a sync makes (`Relay.Allowed`): POST to
   `music.youtube.com/youtubei/v1/` `browse`, `browse/edit_playlist`, `playlist/create`,
   `account/account_menu`, `player` or `search`, or GET of YouTube Music's own page (where the
   visitor id comes from). Anything else - `playlist/delete`, likes, another host or port,
   plain http - is answered "refused" and never sent. What's in a call is checked too:
   `playlist/create` only makes private playlists (and never copies another), and
   `browse/edit_playlist` only changes a name or description and adds, removes and moves songs
   (`Relay.EditActions`); making a playlist public or unlisted, collaboration links and the rest
   are refused. `browse` only reads what a sync reads (`Relay.Reads`, 27 Nov 2026): the library's
   playlists, the uploads, a playlist (`VL` and its id; never Liked Music), and the next page of
   one of those - not the history, albums, channels or anything else. And an edit is only made to
   a playlist this sync has read or made in the last two hours (`Relay.Playlists`): a sync always
   reads a playlist before changing it, so a call to change any other is refused.
   Making and editing a playlist also carry only the names a sync sends in them (27 Nov 2026:
   `title`, `description`, `privacyStatus`; `playlistId`, `actions`, and each action's own): one
   with anything else - the same thing spelt another way, say - is refused, and so is any call
   with the same name in it twice.
3. It signs the call itself: the cookie and a fresh `SAPISIDHASH` are added here, and whatever
   the server sent in those headers is dropped (the server's copy of ytmusicapi only ever has a
   stand-in with nothing in it). Cookies Google rotates in the answer are kept, and saved.
4. YouTube Music's answer goes back (`POST /api/ytm/relay/answer`), at most 15 MB.

It only asks while there's a sign-in here: asking is what tells the server it can sync through
this app. The server answers 409 to someone who doesn't sync this way, and the app rests and
asks again a minute later (or at once when the page looks).

What it can't stop: while the app is open, the server can make any of those allowed calls - it
could make a playlist, or read one of theirs and then add songs to it (this computer doesn't know
which playlists the person syncs, so it can't tell that from a sync). It can't delete a playlist,
can't reach anything but YouTube Music, and never has the session to take elsewhere.

## Running the checks

```
dotnet run --project ytmclient\selftest
```

Stand-in web servers on 127.0.0.1 play YouTube Music and StormAmp: no Google account, no sign-in,
no network. They check the cookie rules, the `SAPISIDHASH` header against digests computed
independently in Python, both upload calls and their headers, staying signed in (and a lapsed
session), reading YouTube Music's answers, the shortlist, the secret store, and StormAmp's own
calls, the relay (which calls it makes and which it refuses, the signing, kept cookies, and the
whole loop against a stand-in server) - and then a whole run end to end: a kept sign-in, StormAmp asked what's waiting, one
song's file fetched and sent, one refused here for its format (with StormAmp told why), the
upload found again once YouTube Music admits to having processed it, and the song paired up.

What they can't check: whether Google itself still takes these two calls, and whether a real
browser sign-in reads back as expected - that is the one part of the core they don't touch,
because it can't be done without a real Google account. Only a real upload tells you that.
