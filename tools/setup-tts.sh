#!/usr/bin/env bash
# Installs the interim build-time TTS (Piper, CPU) and the two narrator voices. Idempotent.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v uv >/dev/null || { echo "uv is required: https://docs.astral.sh/uv/" >&2; exit 1; }
[ -x tools/.venv/bin/python ] || uv venv -q -p 3.12 tools/.venv
VIRTUAL_ENV=tools/.venv uv pip install -q "piper-tts==1.8.0"
mkdir -p tools/voices
tools/.venv/bin/python -m piper.download_voices en_US-joe-medium es_MX-ald-medium --data-dir tools/voices
echo "TTS ready."
