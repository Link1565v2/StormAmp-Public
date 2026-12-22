"""StormAmp's transcriber: audiobooks' read-along text, made on a GPU (faster-whisper).

Runs on a machine with an NVIDIA card (e.g. in /opt/stormamp-transcribe, as a user
service; see README.md beside this). StormAmp (readalong.py) sends it one audio file at a
time and asks how it's going; it hands back the words with their times. Nothing else uses it.

Every request needs the key (the file "key" beside this, made at setup): Authorization: Bearer <key>.
  POST   /jobs?name=<label>     body: the audio file (Content-Length)  -> {"id"}
  GET    /jobs/<id>             {"state": queued|running|done|failed, "done": s, "duration": s, "error"}
  GET    /jobs/<id>/result      {"language", "duration", "segments": [{"start", "end", "text"}]}
  DELETE /jobs/<id>             stopped (if running) and forgotten, its file deleted
  GET    /health                {"ok", "model", "loaded", "queue"}
One file is transcribed at a time, in the order sent, in pieces of PIECE seconds as it's read (so a
long book starts on the GPU at once, and "done" moves from the start, rather than the whole
file being decoded and searched for speech on the CPU first). The model is loaded for the first job and
let go after IDLE seconds without one, so the card's memory is free for other things (Ollama).
Jobs are kept in memory only (a restart forgets them; StormAmp sends the file again. StormAmp
restarting instead carries on with its job here: it keeps the job's number).
"""
import argparse
import hmac
import json
import os
import re
import shutil
import threading
import time
import traceback
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, "work")
IDLE = 600                    # seconds without a job before the model's let go
MAX_BYTES = 4 * 1024 ** 3     # the biggest file taken (4 GB)
KEEP = 3600                   # seconds a finished job's result is kept for StormAmp to fetch
PIECE = 1800                  # seconds of audio transcribed at a time
OVERLAP = 5                   # seconds each piece runs on into the next (a word cut at the join is taken whole)
RATE = 16000                  # Whisper's samples a second

jobs = {}                     # id -> job
order = []                    # ids waiting, oldest first
cv = threading.Condition()
model = None
model_used = 0.0


def key():
    with open(os.path.join(HERE, "key"), encoding="utf-8") as f:
        return f.read().strip()


def _av_compat():
    """faster-whisper 1.2 opens files with av.open(..., metadata_errors=...), which PyAV 15+
    no longer takes (and there's no older PyAV built for this Python): dropped here."""
    import av
    if getattr(av.open, "_stormamp", False):
        return
    real = av.open

    def open_(*a, **k):
        k.pop("metadata_errors", None)
        return real(*a, **k)
    open_._stormamp = True
    av.open = open_


def load_model(name):
    global model
    if model is None:
        _av_compat()
        from faster_whisper import WhisperModel
        model = WhisperModel(name, device="cuda", compute_type="float16", download_root=os.path.join(HERE, "models"))
    return model


def unload():
    global model
    model = None
    try:
        import gc
        gc.collect()
    except Exception:
        pass


def pieces(path, cancelled):
    """The file's audio, read through once: (start s, 16 kHz mono float32 samples, last?) for
    each piece of PIECE seconds (plus OVERLAP of the next, but the last). As faster-whisper's own
    decode_audio, a piece at a time."""
    import av
    import numpy as np
    whole, more = PIECE * RATE, (PIECE + OVERLAP) * RATE
    buf, have, start = [], 0, 0
    with av.open(path) as c:
        res = av.AudioResampler(format="s16", layout="mono", rate=RATE)
        def frames():
            try:
                for f in c.decode(audio=0):
                    yield from res.resample(f)
            except av.error.InvalidDataError:          # (a damaged end: what was read is used)
                pass
            yield from res.resample(None)
        for f in frames():
            a = f.to_ndarray().reshape(-1)
            buf.append(a); have += len(a)
            while have >= more:
                if cancelled():
                    raise InterruptedError("Cancelled")
                cat = np.concatenate(buf)
                yield start, cat[:more].astype(np.float32) / 32768.0, False
                buf, have, start = [cat[whole:]], len(cat) - whole, start + PIECE
    cat = np.concatenate(buf) if buf else np.zeros(0, dtype=np.int16)
    yield start, cat.astype(np.float32) / 32768.0, True


def file_seconds(path):
    """How long the file says it is (0 if it doesn't)."""
    import av
    try:
        with av.open(path) as c:
            return round(c.duration / 1e6, 2) if c.duration else 0
    except Exception:
        return 0


def run(job, name):
    global model_used
    m = load_model(name)
    job["duration"] = file_seconds(job["path"]) or None
    lines, lang, last_end = Lines(), None, 0.0
    for start, audio, last in pieces(job["path"], lambda: job["cancel"]):
        upto = float("inf") if last else start + PIECE          # (beyond it: the next piece's)
        if len(audio) >= RATE // 10:
            segs, info = m.transcribe(audio, beam_size=5, vad_filter=True, condition_on_previous_text=False,
                                      word_timestamps=True, language=lang)
            lang = lang or info.language                            # (the first piece's, for every piece after)
            for s in segs:
                if job["cancel"]:
                    raise InterruptedError("Cancelled")
                for w in s.words or []:
                    a, b = start + w.start, start + w.end
                    # a word from the last piece's overlap (or the rest of one cut at the join) is
                    # had already; one starting in this piece's overlap is the next piece's
                    if (a + b) / 2 < last_end or a >= upto:
                        continue
                    lines.add(w.word, a, b)
                    last_end = b
                job["done"] = round(min(start + s.end, upto), 2)
                model_used = time.time()
        if last:
            end = start + len(audio) / RATE
            job["duration"] = job["duration"] or round(end, 2)
        job["done"] = round(min(upto, start + len(audio) / RATE), 2)
        model_used = time.time()
    job["result"] = {"language": lang, "duration": job["duration"], "segments": lines.done()}


class Lines:
    """Words regrouped into sentences (Whisper's own pieces break mid-sentence): a line ends at
    . ? ! or … (and a closing quote after it), or at a comma or semicolon once it's long, or at
    a pause of 2 s or more, or at 45 words regardless."""
    LONG, MOST, GAP = 25, 45, 2.0

    def __init__(self):
        self.out, self.words, self.start, self.end = [], [], None, None

    def add(self, word, start, end):
        if self.words and start - self.end >= self.GAP:
            self.flush()
        if not self.words:
            self.start = start
        self.words.append(word)
        self.end = end
        w = word.strip().rstrip("\"'”’)]")
        n = len(self.words)
        if w.endswith((".", "?", "!", "…")) or n >= self.MOST or (n >= self.LONG and w.endswith((",", ";", ":", "—"))):
            self.flush()

    def flush(self):
        text = "".join(self.words).strip()
        if text:
            self.out.append({"start": round(self.start, 2), "end": round(self.end, 2), "text": text})
        self.words = []

    def done(self):
        self.flush()
        return self.out


def worker(name):
    global model_used
    while True:
        with cv:
            while not order:
                if model is not None and time.time() - model_used > IDLE:
                    unload()
                cv.wait(30)
                prune()
            jid = order.pop(0)
            job = jobs.get(jid)
            if not job or job["cancel"]:
                continue
            job["state"] = "running"
        try:
            run(job, name)
            job["state"] = "done"
        except InterruptedError:
            job["state"] = "failed"; job["error"] = "Cancelled"
        except Exception as e:
            traceback.print_exc()
            job["state"] = "failed"; job["error"] = str(e)[:300] or e.__class__.__name__
        finally:
            job["finished"] = time.time()
            model_used = time.time()
            try:
                os.remove(job["path"])
            except OSError:
                pass


def prune():
    now = time.time()
    for jid in [j for j, v in jobs.items() if v.get("finished") and now - v["finished"] > KEEP]:
        jobs.pop(jid, None)


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        if self.command != "GET":
            print("%s %s %s" % (self.client_address[0], self.command, self.path), flush=True)

    def send(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def authed(self):
        got = self.headers.get("Authorization", "")
        return got.startswith("Bearer ") and hmac.compare_digest(got[7:].encode(), key().encode())

    def handle_any(self):
        path = self.path.split("?", 1)[0]
        if not self.authed():
            # (a body sent with a refused request: read it off, so the answer arrives)
            self.close_connection = True            # (and any body sent with it isn't read)
            return self.send(401, {"error": "Wrong key"})
        if path == "/health" and self.command == "GET":
            return self.send(200, {"ok": True, "model": self.server.model_name, "loaded": model is not None, "queue": len(order)})
        if path == "/jobs" and self.command == "POST":
            n = int(self.headers.get("Content-Length") or 0)
            if n <= 0 or n > MAX_BYTES:
                return self.send(400, {"error": "Send the audio file, with its length (at most 4 GB)"})
            jid = uuid.uuid4().hex
            os.makedirs(WORK, exist_ok=True)
            fp = os.path.join(WORK, jid)
            left = n
            with open(fp, "wb") as f:
                while left > 0:
                    chunk = self.rfile.read(min(left, 1 << 20))
                    if not chunk:
                        break
                    f.write(chunk); left -= len(chunk)
            if left:
                os.remove(fp)
                return self.send(400, {"error": "The file didn't all arrive"})
            name = re.sub(r"[^\w .,'()-]", "", (self.path.split("name=", 1) + [""])[1])[:120]
            with cv:
                jobs[jid] = {"id": jid, "name": name, "path": fp, "state": "queued", "done": 0, "duration": None,
                             "error": None, "cancel": False, "result": None, "finished": None}
                order.append(jid)
                cv.notify_all()
            return self.send(200, {"id": jid})
        m = re.fullmatch(r"/jobs/([0-9a-f]{32})(/result)?", path)
        if m:
            job = jobs.get(m.group(1))
            if not job:
                return self.send(404, {"error": "No such job (finished long ago, or the transcriber restarted)"})
            if self.command == "DELETE":
                with cv:
                    job["cancel"] = True
                    if m.group(1) in order:
                        order.remove(m.group(1))
                        try:
                            os.remove(job["path"])
                        except OSError:
                            pass
                    jobs.pop(m.group(1), None)
                return self.send(200, {"ok": True})
            if m.group(2):
                if job["state"] != "done":
                    return self.send(409, {"error": "Not done yet"})
                return self.send(200, job["result"])
            return self.send(200, {k: job[k] for k in ("state", "done", "duration", "error")})
        return self.send(404, {"error": "Not here"})

    do_GET = do_POST = do_DELETE = handle_any


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="0.0.0.0")
    ap.add_argument("--port", type=int, default=9300)
    ap.add_argument("--model", default="large-v3-turbo")
    a = ap.parse_args()
    shutil.rmtree(WORK, ignore_errors=True)          # (files from before a restart: their jobs are gone)
    threading.Thread(target=worker, args=(a.model,), daemon=True).start()
    srv = ThreadingHTTPServer((a.host, a.port), H)
    srv.model_name = a.model
    print(f"StormAmp transcriber on {a.host}:{a.port}, model {a.model}", flush=True)
    srv.serve_forever()


if __name__ == "__main__":
    main()
