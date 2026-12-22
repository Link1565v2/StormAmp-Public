# StormAmp's Libation helper: Libation's own image, with Python and helper.py.
# It runs helper.py instead of the image's scan-and-download loop (helper.py does that, and
# signs people in). Build and run with compose.yaml beside this; see README.md.
ARG LIBATION=rmcrackan/libation:latest
FROM ${LIBATION}
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
COPY helper.py /helper/helper.py
ARG USER_UID=1001
ARG USER_GID=1001
USER ${USER_UID}:${USER_GID}
ENV LIBATION_FILES=/config HELPER_KEY_FILE=/helper-key/key HELPER_PORT=9310 CHECK_EVERY=1800 PYTHONUNBUFFERED=1
EXPOSE 9310
ENTRYPOINT ["python3", "/helper/helper.py"]
