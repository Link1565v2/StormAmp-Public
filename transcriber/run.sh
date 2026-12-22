#!/bin/sh
# Starts StormAmp's transcriber (server.py) with the GPU libraries that came with it (pip's nvidia-*).
cd "$(dirname "$0")"
SP=$(echo venv/lib/python3*/site-packages)
export LD_LIBRARY_PATH="$PWD/$SP/nvidia/cublas/lib:$PWD/$SP/nvidia/cudnn/lib:$PWD/$SP/nvidia/cuda_nvrtc/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export HF_HOME="$PWD/hf"
exec venv/bin/python -u server.py "$@"
