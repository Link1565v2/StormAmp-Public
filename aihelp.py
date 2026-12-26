"""The AI helper (26 Dec 2026, the user's): an AI the owner links to the server, for jobs a picture needs a look
at. First use: suggesting Thunderstorm's strike points for a Custom picture (stormpics.py AI_PROMPT). Other uses
can come later, each with its own switch; it's the owner's only, set up in Settings › Server › AI Helper.

Providers: OpenAI (ChatGPT), Anthropic (Claude), Google Gemini, with the owner's API key; or Ollama, an AI on a PC
of their own (its address; no key). The key is kept locked (dpapi.protect: Windows DPAPI, or the server's key
file on Linux) in <data>/aihelper.json and never sent to a browser: the page only hears that one is saved.
Calls go out with urllib, nothing added to the server. A picture sent to OpenAI, Anthropic or Google leaves the
server for that company; with Ollama it stays on the home network.
"""
import base64
import json
import os
import threading
import urllib.error
import urllib.parse
import urllib.request

import dpapi
import jsonstore

PROVIDERS = {
    "openai": {"name": "OpenAI (ChatGPT)", "model": "gpt-5-mini", "key": True},
    "anthropic": {"name": "Anthropic (Claude)", "model": "claude-sonnet-5-6", "key": True},
    "gemini": {"name": "Google Gemini", "model": "gemini-2.5-flash", "key": True},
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
                "strikes": c.get("strikes", True) is not False, "ready": self.ready(),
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
        cfg = dict(self.cfg)
        cfg.update({"provider": pv, "model": model, "strikes": body.get("strikes", True) is not False})
        key = str(body.get("key") or "").strip()
        if key:
            if len(key) > 400 or any(c.isspace() for c in key):
                raise AiError(400, "That doesn't look like an API key")
            cfg["key"] = dpapi.protect(key)
        if pv == "ollama":
            scheme = "https" if body.get("scheme") == "https" else "http"
            host = str(body.get("host") or "").strip()
            if not host or len(host) > 200 or not all(c.isalnum() or c in "-._[]:" for c in host):
                raise AiError(400, "Enter the name or address of the PC running Ollama")
            port = str(body.get("port") or "").strip()
            if port and not (port.isdigit() and 0 < int(port) < 65536):
                raise AiError(400, "The port is a number from 1 to 65535 (or leave it empty)")
            cfg.update({"scheme": scheme, "host": host, "port": port})
        with self.lock:
            self.cfg = cfg
            jsonstore.save(self.path, cfg, indent=1)
        return self.status()

    def forget(self):
        with self.lock:
            self.cfg = {}
            jsonstore.save(self.path, {}, indent=1)
        return self.status()

    # ---- asking
    def _post(self, url, body, headers):
        req = urllib.request.Request(url, data=json.dumps(body).encode("utf-8"), method="POST",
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
            raise AiError(502, f"{self._name()} said: {str(msg or e.reason)[:300]}") from None
        except (urllib.error.URLError, OSError, TimeoutError) as e:
            raise AiError(502, f"{self._name()} couldn't be reached: {getattr(e, 'reason', e)}") from None
        except ValueError:
            raise AiError(502, f"{self._name()}'s answer wasn't readable") from None

    def _name(self):
        return PROVIDERS.get(self.cfg.get("provider"), {}).get("name", "The AI")

    def ask(self, prompt, jpeg=None, as_json=True):
        """The AI's answer (text) to prompt, about the JPEG picture if given."""
        c = self.cfg
        pv = c.get("provider")
        if not self.ready():
            raise AiError(400, "The AI helper isn't set up: Settings › Server › AI Helper")
        model = c.get("model") or PROVIDERS[pv]["model"]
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
                d = self._post(URLS["anthropic"], {"model": model, "max_tokens": 1500, "messages": [{"role": "user", "content": parts}]},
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
                host = c["host"]
                if ":" in host and not host.startswith("["):
                    host = f"[{host}]"                       # (an IPv6 address)
                url = f"{c.get('scheme') or 'http'}://{host}" + (f":{c['port']}" if c.get("port") else f":{OLLAMA_PORT}") + "/api/chat"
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

    def test(self):
        text = self.ask('Answer with this JSON and nothing else: {"ok": true}', as_json=True)
        return {"ok": True, "said": text[:200]}
