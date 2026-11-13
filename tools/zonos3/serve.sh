#!/usr/bin/env bash
# Starts the local ZONOS3 server for `npm run build:audio`, loopback only, behind a random per-session token.
# Why a token: zonos3-server answers CORS "*" (src/server/http.cpp), so without it any web page open in this machine's
# browser could drive the GPU through 127.0.0.1. The token file is 0600 and never committed.
# usage: tools/zonos3/serve.sh start|stop|status
set -euo pipefail
# Folder of this script, resolved once before any cd, so a relative "$0" (tools/zonos3/serve.sh) still works.
HERE="$(dirname -- "$(readlink -f -- "$0")")"
ZDIR="${ZONOS3_DIR:?set ZONOS3_DIR to the folder with src/ (ZONOS3 checkout) and weights/ (see tools/zonos3/README.md)}"
BIN="$ZDIR/src/servers/ggml/build-cuda/zonos3-server"
MODEL="$ZDIR/weights/gguf/backbone-ptq.gguf"
RUN="${XDG_RUNTIME_DIR:-/tmp}/deadair-zonos3"
mkdir -p "$RUN"; chmod 700 "$RUN"
case "${1:-status}" in
  start)
    [ -x "$BIN" ] || { echo "missing $BIN (see tools/zonos3/README.md)" >&2; exit 1; }
    if [ -f "$RUN/pid" ] && kill -0 "$(cat "$RUN/pid")" 2>/dev/null; then echo "already running (pid $(cat "$RUN/pid"))"; exit 0; fi
    # Model integrity: refuse to serve weights that differ from the pinned hashes.
    [ -f "$HERE/MODELS.sha256" ] || { echo "missing MODELS.sha256: refusing to start" >&2; exit 1; }
    (cd "$ZDIR/weights/gguf" && sha256sum --quiet -c "$HERE/MODELS.sha256") || { echo "model hash mismatch: refusing to start" >&2; exit 1; }
    umask 077; head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$RUN/token"
    ZONOS3_ACCESS_TOKEN="$(cat "$RUN/token")" setsid nohup "$BIN" "$MODEL" --gpu --host 127.0.0.1 --port 1919 > "$RUN/server.log" 2>&1 < /dev/null &
    echo $! > "$RUN/pid"
    for _ in $(seq 1 60); do grep -q "listening on" "$RUN/server.log" 2>/dev/null && break; sleep 1; done
    grep -q "listening on" "$RUN/server.log" && echo "zonos3-server up (pid $(cat "$RUN/pid"), token in $RUN/token)" || { echo "did not start; see $RUN/server.log" >&2; exit 1; }
    ;;
  stop)
    [ -f "$RUN/pid" ] && kill "$(cat "$RUN/pid")" 2>/dev/null && echo stopped || echo "not running"
    rm -f "$RUN/pid" "$RUN/token"
    ;;
  status)
    [ -f "$RUN/pid" ] && kill -0 "$(cat "$RUN/pid")" 2>/dev/null && echo "running (pid $(cat "$RUN/pid"))" || echo "not running"
    ;;
esac
