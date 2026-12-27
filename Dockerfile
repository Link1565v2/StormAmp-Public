# StormAmp's server for Linux, in Docker (23 Dec 2026). See docker/README.md.
#   docker build -t stormamp .
# What goes in is listed in .dockerignore (everything else is left out: private/, audit notes, test kits...).
# apk/, pcapp/ and linuxapp/ (the phone, watch, Windows and Linux apps the server hands out) go in when they're in the folder
# being built from; without them the server runs, it just can't offer those downloads.
FROM python:3.13-slim

# ffmpeg: the visualiser's sound, Apple Lossless for iPhones, Atmos to stereo, year videos, Identify Song.
# tini: passes Docker's stop on to the server and tidies up the programs it starts (yt-dlp, ffmpeg).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg tini ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements-linux.txt .
RUN pip install --no-cache-dir --no-compile --require-hashes -r requirements-linux.txt

COPY . .
# (source kept in a folder only its owner may read comes in that way: let the account below read it)
RUN find . ! -perm -o=r -exec chmod a+rX {} +

# STORMAMP_DATA: settings, people, sign-ins, caches, logs and the secret key (keyfile.py) - a volume.
# STORMAMP_DOCKER, STORMAMP_IMAGE: how Settings › Server Updates says to update ("published": pull the image;
# otherwise it was built from the source, so build it again).
# STORMAMP_SUPERVISED: Docker starts the server again when it stops (Settings › Restart just stops it).
ARG STORMAMP_IMAGE=built
ENV STORMAMP_DATA=/data \
    STORMAMP_DOCKER=1 \
    STORMAMP_IMAGE=$STORMAMP_IMAGE \
    STORMAMP_SUPERVISED=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

RUN useradd --uid 1000 --create-home stormamp \
 && mkdir -p /data \
 && chown stormamp:stormamp /data
USER stormamp
VOLUME /data
EXPOSE 8765

HEALTHCHECK --interval=60s --timeout=10s --start-period=60s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8765/', timeout=8)" || exit 1

ENTRYPOINT ["tini", "--"]
CMD ["python", "app.py"]
