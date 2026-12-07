#!/usr/bin/env bash
# Stop the bridge, web frontend and model server started by scripts/start.sh.
# Same AGENT_PORT / WEB_PORT as the start. Only stops what start.sh launched.
# (Does NOT touch matrix-safe — that's a separate project.)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PID_DIR="$ROOT/scripts/.pids"
FAILED=0

stop() {  # name port expected-command-substring
  local svc="$1" port="$2" want="$3" f="$PID_DIR/$1-$2.pid" pid cmd
  if [[ ! -f "$f" ]]; then
    echo "[stop] no pid file for $svc on :$port"
    return
  fi
  pid="$(cat "$f")"
  cmd="$(ps -o command= -p "$pid" || true)"
  if [[ "$cmd" != *"$want"* ]]; then
    echo "[stop] $svc not running (stale pid $pid)"
    rm -f "$f"
    return
  fi
  kill "$pid"
  for _ in $(seq 1 50); do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "[stop] stopped $svc on :$port (pid $pid)"
      rm -f "$f"
      return
    fi
    sleep 0.1
  done
  echo "[stop] ERROR: $svc (pid $pid) is still running after 5s" >&2
  FAILED=1
}

stop web "${WEB_PORT:-5180}" vite
stop agent "${AGENT_PORT:-8770}" diagram_agent.server

# The model server, only if this instance's start.sh was the one that launched it.
owner="$PID_DIR/llama-owner-${AGENT_PORT:-8770}"
if [[ -f "$owner" ]]; then
  read -r llama_port llama_run_dir < "$owner"
  if (cd "$ROOT" && LLAMA_PORT="$llama_port" LLAMA_RUN_DIR="$llama_run_dir" \
        "${PYTHON:-python3}" -m diagram_agent.engine.ui stop); then
    rm -f "$owner"
  else
    FAILED=1
  fi
fi
exit "$FAILED"
