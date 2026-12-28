"""The AI helper (26 Dec 2026, the user's): an AI the owner links to the server, for jobs a picture needs a look
at. First use: suggesting Thunderstorm's strike points for a Custom picture (stormpics.py AI_PROMPT). Other uses
can come later, each with its own switch; it's the owner's only, set up in Settings › Services › AI Helper.

Providers: OpenAI (ChatGPT), Anthropic (Claude), Google Gemini, with the owner's API key; or Ollama, an AI on a PC
of their own (its address; no key). The key is kept locked (dpapi.protect: Windows DPAPI, or the server's key
file on Linux) in <data>/aihelper.json and never sent to a browser: the page only hears that one is saved.
Calls go out with urllib, nothing added to the server. A picture sent to OpenAI, Anthropic or Google leaves the
server for that company; with Ollama it stays on the home network.

Models come and go, so each service is asked for its list (27 Dec 2026, the user's): for the Model drop-down, and once
a day (watch) for whether the one in use is still there. OpenAI and Anthropic give a retirement date ahead of time;
Google and Ollama don't, so theirs is only known once it's off the list. The owner is told (Activity, a message), or
with Switch For Me it moves to the newest of the same kind, once that one has read a test picture.
"""
import base64
import json
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import dpapi
import jsonstore

# "model": the usual one, used when none is picked. Services retire them: gpt-5-mini went on 11 Dec 2026 and
# gemini-2.5-flash on 1 Dec 2026 (27 Dec 2026). A new one must take pictures, on the addresses in URLS below.
PROVIDERS = {
    "openai": {"name": "OpenAI (ChatGPT)", "model": "gpt-6-luna", "key": True},
    "anthropic": {"name": "Anthropic (Claude)", "model": "claude-sonnet-5-6", "key": True},
    "gemini": {"name": "Google Gemini", "model": "gemini-3.5-flash-lite", "key": True},
    "ollama": {"name": "Ollama (on your own PC)", "model": "qwen2.5vl", "key": False},
}
OLLAMA_PORT = 11434
TIMEOUT = 90
# where each sends (tests point these at a stand-in)
URLS = {
    "openai": "https://api.openai.com/v1/chat/completions",
    "anthropic": "https://api.anthropic.com/v1/messages",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
}
LISTS = {
    "openai": "https://api.openai.com/v1/models?limit=1000",
    "anthropic": "https://api.anthropic.com/v1/models?limit=1000",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
}
CHECK_EVERY = 24 * 3600             # the model in use looked for on the service's list
RETRY = 6 * 3600                    # ...after a look that didn't work
SWITCH_DAYS = 7                     # Switch For Me: this long before a retirement date
# a plain red square: what a model is tested with, as it has to see pictures
RED = base64.b64decode(
    "/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYzLjI0LjEwMAD/2wBDAAgQEBMQExYWFhYWFhoYGhsbGxoaGhobGxsdHR0iIiId"
    "HR0bGx0dICAiIiUmJSMjIiMmJigoKDAwLi44ODpFRVP/xABNAAEBAAAAAAAAAAAAAAAAAAAABgEBAQEAAAAAAAAAAAAAAAAAAAYH"
    "EAEAAAAAAAAAAAAAAAAAAAAAEQEAAAAAAAAAAAAAAAAAAAAA/8AAEQgAYABgAwEiAAIRAAMRAP/aAAwDAQACEQMRAD8AiwEm38AA"
    "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB/9k=")
# what's on OpenAI's and Google's lists but isn't for reading a picture (their lists don't say)
NOT_CHAT = re.compile(r"audio|realtime|live|tts|speech|transcri|whisper|image|imagen|veo|lyria|sora|search|instruct|embed|moderation|"
                      r"codex|robotics|computer|deep-research|aqa|gpt-3|gpt-4(?!o|\.|-turbo)")


def family(mid):
    """What kind of model it is, without its version: "gemini-3.5-flash-lite" and "gemini-4-flash-lite" are the same."""
    return tuple(t for t in re.split(r"[-:]", mid.lower()) if t and not re.fullmatch(r"v?[\d.]+", t))


def version(mid):
    """Its version, to put the newest first (a date in the name only settles a tie)."""
    dates = re.compile(r"\d{4}-\d\d-\d\d|\d\d-\d{4}|\d{4,}")
    return tuple(int(n) for n in re.findall(r"\d+", dates.sub("", mid))), "".join(dates.findall(mid))


def _day(v):
    m = re.match(r"\d{4}-\d\d-\d\d", str(v or ""))
    return m[0] if m else ""


def _days_to(day):
    try:
        return (time.mktime(time.strptime(day, "%Y-%m-%d")) - time.time()) / 86400
    except (ValueError, OverflowError):
        return None


def _said_day(day):
    t = time.strptime(day, "%Y-%m-%d")
    return f"{t.tm_mday} {time.strftime('%B %Y', t)}"


class AiError(Exception):
    def __init__(self, status, msg):
        super().__init__(msg)
        self.status = status


class AiHelper:
    def __init__(self, data_dir):
        self.path = os.path.join(data_dir, "aihelper.json")
        self.lock = threading.Lock()
        got = jsonstore.load(self.path, {})
        self.cfg = got if isinstance(got, dict) else {}

    def _key(self):
        k = self.cfg.get("key")
        if not k:
            return ""
        try:
            return dpapi.unprotect(k)
        except OSError as e:
            raise AiError(400, f"The saved API key can't be read on this server ({e}): enter it again") from None

    def status(self):
        c = self.cfg
        pv = c.get("provider") if c.get("provider") in PROVIDERS else ""
        return {"provider": pv, "model": c.get("model") or "", "hasKey": bool(c.get("key")),
                "scheme": c.get("scheme") or "http", "host": c.get("host") or "", "port": c.get("port") or "",
                "strikes": c.get("strikes", True) is not False, "ready": self.ready(), "auto": bool(c.get("auto")), "watch": self.watched(),
                "providers": [{"id": k, "name": v["name"], "model": v["model"], "key": v["key"]} for k, v in PROVIDERS.items()],
                "ollamaPort": OLLAMA_PORT}

    def ready(self):
        c = self.cfg
        pv = c.get("provider")
        if pv not in PROVIDERS:
            return False
        return bool(c.get("host")) if pv == "ollama" else bool(c.get("key"))

    def save(self, body):
        """Settings from the page. An empty key keeps the saved one (the page never has it to send back)."""
        pv = str(body.get("provider") or "")
        if pv and pv not in PROVIDERS:
            raise AiError(400, "Pick an AI provider")
        model = str(body.get("model") or "").strip()[:100]
        if model and not all(c.isalnum() or c in "-_.:/" for c in model):
            raise AiError(400, "That model name has characters a model name can't have")
        if pv and model == PROVIDERS[pv]["model"]:
            model = ""                                       # (the usual one: not kept by name, so a retired one's replaced with an update)
        cfg = dict(self.cfg)
        cfg.update({"provider": pv, "model": model, "strikes": body.get("strikes", True) is not False})
        if "auto" in body:
            cfg["auto"] = body["auto"] is True
        if pv != self.cfg.get("provider"):
            cfg.pop("key", None)                             # (one service's key is never sent to another)
        if pv != self.cfg.get("provider") or model != (self.cfg.get("model") or ""):
            cfg.pop("watch", None)                           # (what was known of the model before)
        key = str(body.get("key") or "").strip()
        if key:
            if len(key) > 400 or any(c.isspace() for c in key):
                raise AiError(400, "That doesn't look like an API key")
            cfg["key"] = dpapi.protect(key)
        if pv == "ollama":
            cfg.update(self._address(body))
        with self.lock:
            self.cfg = cfg
            jsonstore.save(self.path, cfg, indent=1)
        return self.status()

    @staticmethod
    def _address(body):
        """Ollama's address from the page, checked."""
        scheme = "https" if body.get("scheme") == "https" else "http"
        host = str(body.get("host") or "").strip()
        if not host or len(host) > 200 or not all(c.isalnum() or c in "-._[]:" for c in host):
            raise AiError(400, "Enter the name or address of the PC running Ollama")
        port = str(body.get("port") or "").strip()
        if port and not (port.isdigit() and 0 < int(port) < 65536):
            raise AiError(400, "The port is a number from 1 to 65535 (or leave it empty)")
        return {"scheme": scheme, "host": host, "port": port}

    @staticmethod
    def _ollama(c, path):
        host = c["host"]
        if ":" in host and not host.startswith("["):
            host = f"[{host}]"                               # (an IPv6 address)
        return f"{c.get('scheme') or 'http'}://{host}:{c.get('port') or OLLAMA_PORT}{path}"

    # ---- the service's models
    def models(self, body=None):
        """What the service offers this key, newest first: [{id, name, retires ("" or a day)}], only those that may read
        pictures. body: the page's form (a key typed but not saved yet, say); none: as it's set up."""
        return [{"id": m["id"], "name": m["name"], "retires": m["retires"]} for m in self._list(body) if m["ok"]]

    def _list(self, body=None):
        c = self.cfg
        pv = str((body or {}).get("provider") or "") if body else c.get("provider")
        if pv not in PROVIDERS:
            raise AiError(400, "Pick an AI provider")
        key = ""
        if PROVIDERS[pv]["key"]:
            key = str((body or {}).get("key") or "").strip()
            if len(key) > 400 or any(x.isspace() for x in key):
                raise AiError(400, "That doesn't look like an API key")
            key = key or (self._key() if pv == c.get("provider") else "")   # (the saved one only to its own service)
            if not key:
                raise AiError(400, "Enter the API key first")
        name, out = PROVIDERS[pv]["name"], []
        try:
            if pv == "ollama":
                d = self._call(self._ollama(self._address(body) if body else c, "/api/tags"), None, {}, name)
                for m in d["models"]:
                    out.append({"id": m["name"], "name": m["name"], "retires": "", "ok": "embed" not in m["name"]})
            elif pv == "openai":
                d = self._call(LISTS[pv], None, {"Authorization": "Bearer " + key}, name)
                ids = {m["id"] for m in d["data"]}
                for m in d["data"]:
                    i = m["id"]
                    dated = re.sub(r"-\d{4}-\d\d-\d\d$", "", i)      # (the same model under a fixed date: left out)
                    out.append({"id": i, "name": i, "retires": _day(m.get("shutdown_date")),
                                "ok": bool(re.match(r"gpt-|o\d", i)) and not NOT_CHAT.search(i) and (dated == i or dated not in ids)})
            elif pv == "anthropic":
                d = self._call(LISTS[pv], None, {"x-api-key": key, "anthropic-version": "2023-06-01"}, name)
                for m in d["data"]:
                    sees = ((m.get("capabilities") or {}).get("image_input") or {}).get("supported")
                    out.append({"id": m["id"], "name": m.get("display_name") or m["id"], "retires": _day(m.get("retires_at")) if m.get("lifecycle", "deprecated") == "deprecated" else "",
                                "ok": sees is not False})
            else:
                d = self._call(LISTS[pv], None, {"x-goog-api-key": key}, name)
                for m in d["models"]:
                    i = str(m["name"]).split("/")[-1]
                    out.append({"id": i, "name": m.get("displayName") or i, "retires": "",
                                "ok": "generateContent" in (m.get("supportedGenerationMethods") or ["generateContent"]) and i.startswith("gemini") and not NOT_CHAT.search(i)})
        except (KeyError, TypeError, AttributeError):
            raise AiError(502, f"{name}'s list of models wasn't in the shape expected") from None
        out.sort(key=lambda m: version(m["id"]), reverse=True)
        return out

    def _best(self, model, lst):
        """The newest of the same kind (so about the same price), else the service's usual one; "" if neither's there."""
        good = [m for m in lst if m["ok"] and (_days_to(m["retires"]) or 999) > 60]
        same = [m["id"] for m in good if family(m["id"]) == family(model)]
        usual = PROVIDERS[self.cfg["provider"]]["model"]
        return same[0] if same else usual if any(m["id"] == usual for m in good) else ""

    # ---- is the one in use still there
    def check(self):
        """Look for the model in use on the service's list, and keep what was found (status()'s "watch")."""
        c = dict(self.cfg)
        if not self.ready():
            raise AiError(400, "The AI helper isn't set up: Settings › Services › AI Helper")
        pv, now = c["provider"], int(time.time())
        model = c.get("model") or PROVIDERS[pv]["model"]
        old = c.get("watch") or {}
        try:
            lst = self._list()
            if not lst:
                raise AiError(502, f"{PROVIDERS[pv]['name']} listed no models")   # (never taken as "yours has gone")
        except AiError as e:                                # (not reached: nothing's known, so nobody's told anything)
            self._keep(c, {**old, "tried": now, "error": str(e)})
            return self.status()
        me = next((m for m in lst if m["id"] in (model, model + ":latest")), None)
        if not me and pv == "openai" and any(m["id"].startswith(model + "-20") for m in lst):
            me = {"retires": ""}
        best = self._best(model, lst)
        w = {"at": now, "tried": now, "model": model, "error": "", "retires": me["retires"] if me else "", "to": best if best != model else "",
             "state": "gone" if not me else "soon" if me["retires"] else "ok"}
        if w["state"] == "ok" and pv == "ollama":
            w["to"] = ""                                    # (what's installed there is their own choice)
        w["told"] = f"{model}|{w['state']}|{w['retires']}"
        w["since"] = old["since"] if old.get("told") == w["told"] and old.get("since") else now
        w["seen"] = old.get("seen")
        if old.get("moved"):
            w["moved"] = old["moved"]
            if w["state"] == "ok":                          # (the switch, told of once)
                w["told"], w["since"] = old.get("told"), old.get("since")
        self._keep(c, w)
        left = _days_to(w["retires"]) if w["retires"] else None
        if c.get("auto") and w["to"] and (w["state"] == "gone" or (w["state"] == "soon" and left is not None and left <= SWITCH_DAYS)):
            try:
                self.switch(w["to"], model)
            except AiError as e:                            # (the new one didn't pass its test: left, and said)
                self._keep(self.cfg, {**w, "error": f"Couldn't switch to {w['to']}: {e}"})
        return self.status()

    def _keep(self, was, watch):
        """watch saved, unless the set-up was changed while the service was being asked."""
        with self.lock:
            if any(self.cfg.get(k) != was.get(k) for k in ("provider", "model", "key", "host", "port")):
                return
            self.cfg = {**self.cfg, "watch": watch}
            jsonstore.save(self.path, self.cfg, indent=1)

    def switch(self, to, auto_from=""):
        """Use another model, once it has read the test picture."""
        to = str(to or "").strip()
        if not to or len(to) > 100 or not all(x.isalnum() or x in "-_.:/" for x in to):
            raise AiError(400, "Pick a model to switch to")
        was = dict(self.cfg)
        self.test(to)
        with self.lock:
            if any(self.cfg.get(k) != was.get(k) for k in ("provider", "model", "key")):
                raise AiError(409, "AI Helper's settings were changed meanwhile: try again")
            now = int(time.time())
            w = {"at": now, "tried": now, "model": to, "state": "ok", "retires": "", "to": "", "error": ""}
            if auto_from:
                w.update({"moved": {"from": auto_from, "to": to}, "told": f"{to}|moved|{auto_from}", "since": now})
            self.cfg = {**self.cfg, "model": "" if to == PROVIDERS[self.cfg["provider"]]["model"] else to, "watch": w}
            jsonstore.save(self.path, self.cfg, indent=1)
        return self.status()

    def watched(self):
        """What the last look found, for the page: {state, text, to, retires, at, error}; None before the first."""
        w = self.cfg.get("watch")
        if not w:
            return None
        name, model, to = self._name(), w.get("model") or "", w.get("to") or ""
        st, text = w.get("state") or "", ""
        if st == "gone":
            text = f"{model} isn't on that Ollama any more" if self.cfg.get("provider") == "ollama" else f"{model} isn't on the list of models {name} offers"
        elif st == "soon":
            left = _days_to(w["retires"])
            text = f"{name} {'retires' if left is None or left > -1 else 'was to retire'} {model} on {_said_day(w['retires'])}"
        elif w.get("moved"):
            text = f"AI Helper switched from {w['moved']['from']} to {w['moved']['to']}, as {name} is retiring the old one"
        return {"state": st, "text": text, "to": to, "retires": w.get("retires") or "", "at": w.get("at"), "error": w.get("error") or "", "moved": bool(w.get("moved"))}

    def note(self):
        """What the owner's to be told of, until it's cleared or put right: {id, text, at, new}; None: nothing."""
        w = self.cfg.get("watch") or {}
        if not w.get("told") or (w.get("state") == "ok" and not w.get("moved")) or w.get("seen") == w["told"]:
            return None
        v = self.watched()
        return {"id": w["told"], "at": w.get("since") or w.get("at") or 0, "text": v["text"], "moved": v["moved"] and v["state"] == "ok"}

    def seen(self):
        with self.lock:
            w = self.cfg.get("watch")
            if w and w.get("told"):
                self.cfg = {**self.cfg, "watch": {**w, "seen": w["told"]}}
                jsonstore.save(self.path, self.cfg, indent=1)
        return {"note": self.note()}

    def due(self):
        w = self.cfg.get("watch") or {}
        return self.ready() and time.time() - (w.get("tried") or 0) >= (RETRY if w.get("error") else CHECK_EVERY)

    def watch(self):
        time.sleep(90)
        while True:
            try:
                if self.due():
                    self.check()
            except Exception as e:
                print(f"AI Helper: couldn't check its model ({e})", flush=True)
            time.sleep(1800)

    def forget(self):
        with self.lock:
            self.cfg = {}
            jsonstore.save(self.path, {}, indent=1)
        return self.status()

    # ---- asking
    def _post(self, url, body, headers):
        return self._call(url, body, headers, self._name())

    def _call(self, url, body, headers, name):
        req = urllib.request.Request(url, data=None if body is None else json.dumps(body).encode("utf-8"), method="GET" if body is None else "POST",
                                     headers={"Content-Type": "application/json", **headers})
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            try:
                d = json.loads(e.read().decode("utf-8", "replace"))
                msg = (d.get("error") or {}).get("message") if isinstance(d.get("error"), dict) else d.get("error") or d.get("message")
            except (ValueError, AttributeError):
                msg = None
            raise AiError(502, f"{name} said: {str(msg or e.reason)[:300]}") from None
        except (urllib.error.URLError, OSError, TimeoutError) as e:
            raise AiError(502, f"{name} couldn't be reached: {getattr(e, 'reason', e)}") from None
        except ValueError:
            raise AiError(502, f"{name}'s answer wasn't readable") from None

    def _name(self):
        return PROVIDERS.get(self.cfg.get("provider"), {}).get("name", "The AI")

    def ask(self, prompt, jpeg=None, as_json=True, model=""):
        """The AI's answer (text) to prompt, about the JPEG picture if given."""
        c = self.cfg
        pv = c.get("provider")
        if not self.ready():
            raise AiError(400, "The AI helper isn't set up: Settings › Services › AI Helper")
        model = model or c.get("model") or PROVIDERS[pv]["model"]
        b64 = base64.b64encode(jpeg).decode("ascii") if jpeg else None
        try:
            if pv == "openai":
                parts = [{"type": "text", "text": prompt}]
                if b64:
                    parts.append({"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + b64}})
                body = {"model": model, "messages": [{"role": "user", "content": parts}]}
                if as_json:
                    body["response_format"] = {"type": "json_object"}
                d = self._post(URLS["openai"], body, {"Authorization": "Bearer " + self._key()})
                return d["choices"][0]["message"]["content"] or ""
            if pv == "anthropic":
                parts = ([{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": b64}}] if b64 else []) + \
                        [{"type": "text", "text": prompt}]
                d = self._post(URLS["anthropic"], {"model": model, "max_tokens": 8000, "messages": [{"role": "user", "content": parts}]},
                               {"x-api-key": self._key(), "anthropic-version": "2023-06-01"})
                return "".join(b.get("text", "") for b in d.get("content", []) if b.get("type") == "text")
            if pv == "gemini":
                parts = ([{"inline_data": {"mime_type": "image/jpeg", "data": b64}}] if b64 else []) + [{"text": prompt}]
                body = {"contents": [{"parts": parts}]}
                if as_json:
                    body["generationConfig"] = {"responseMimeType": "application/json"}
                d = self._post(URLS["gemini"].format(model=urllib.parse.quote(model, safe="")), body, {"x-goog-api-key": self._key()})
                return "".join(p.get("text", "") for p in d["candidates"][0]["content"]["parts"])
            if pv == "ollama":
                url = self._ollama(c, "/api/chat")
                msg = {"role": "user", "content": prompt}
                if b64:
                    msg["images"] = [b64]
                body = {"model": model, "messages": [msg], "stream": False}
                if as_json:
                    body["format"] = "json"
                d = self._post(url, body, {})
                return d["message"]["content"] or ""
        except (KeyError, IndexError, TypeError):
            raise AiError(502, f"{self._name()}'s answer wasn't in the shape expected") from None
        raise AiError(400, "Pick an AI provider")

    def test(self, model=""):
        """Asked what colour a red square is: a model that answers but can't see it is no use here."""
        text = self.ask('What colour is this picture? Answer with JSON only, in this shape: {"colour": "..."}', RED, True, model)
        if not re.search(r"\b(red|scarlet|crimson)\b", text.lower()):
            raise AiError(502, f"{self._name()} answered, but {model or self.cfg.get('model') or PROVIDERS[self.cfg['provider']]['model']} "
                               "didn't see the test picture. Pick a model that can look at pictures")
        return {"ok": True, "said": text[:200]}
