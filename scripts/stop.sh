#!/usr/bin/env bash
# Stop the diagram-agent bridge and web frontend started by scripts/start.sh.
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
exit "$FAILED"
