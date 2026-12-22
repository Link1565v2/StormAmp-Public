# StormAmp's transcriber

This makes audiobooks' read-along text: the words with their times, which StormAmp shows in Now
Playing's Lyrics tab. It runs [faster-whisper](https://github.com/SYSTRAN/faster-whisper)
with the `large-v3-turbo` model on an NVIDIA graphics card. StormAmp (`readalong.py`) sends it
one audio file at a time; see `server.py` for the API. Nothing else uses it.

It runs on a Linux machine with an NVIDIA card (e.g. Debian, RTX 3090) in `/opt/stormamp-transcribe`, as a user
service on port 9300. On a 3090 it runs at about 60 times real time and uses about 2 GB of the
card's memory while working. The model is let go after 10 minutes idle, so Ollama gets the
memory back.

## Setting it up (on the GPU computer)

You need an NVIDIA driver (`nvidia-smi` works) and Python 3.10 or later. CUDA's libraries come
as pip packages, so no CUDA install is needed.

```sh
mkdir -p /opt/stormamp-transcribe && cd /opt/stormamp-transcribe
# copy server.py, run.sh and stormamp-transcribe.service here
python3 -m venv venv
venv/bin/pip install faster-whisper nvidia-cublas-cu12 nvidia-cudnn-cu12 nvidia-cuda-nvrtc-cu12
chmod +x run.sh
python3 -c "import secrets; print(secrets.token_urlsafe(32))" > key && chmod 600 key
mkdir -p ~/.config/systemd/user
ln -s "$PWD/stormamp-transcribe.service" ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now stormamp-transcribe
loginctl enable-linger "$USER"      # (so it runs without anyone signed in; needs sudo if not allowed)
```

The model (about 1.6 GB) downloads into `models/` the first time a book is made.

Then, in StormAmp, open a book's page and choose **Set up read-along text…**. Give the address
(`http://<the computer's address>:9300`) and paste the key (`cat /opt/stormamp-transcribe/key`).

## Looking after it

- Logs: `journalctl --user -u stormamp-transcribe -f`
- Restart: `systemctl --user restart stormamp-transcribe`
- A new key: write a new `key` file, then enter it again in StormAmp. The server reads the file
  on every request, so no restart is needed.
- Jobs are kept in memory only. If it restarts mid-book, StormAmp sends that file again. If
  StormAmp restarts instead, it carries on with the job it had here (it keeps the job's number).
- A file is worked through in 30-minute pieces as it's read (`PIECE`), so a long book starts on
  the GPU straight away and its progress moves from the start. Each piece runs 5 s into the next
  (`OVERLAP`), so a word cut at the join is taken whole from one of them.
