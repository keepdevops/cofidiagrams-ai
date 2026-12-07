#!/usr/bin/env bash
# start.sh / stop.sh lifecycle on spare ports (a running dev stack is left alone):
# start.sh returns when piped, the recorded PIDs own the ports, stop.sh frees them.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
export AGENT_PORT="${AGENT_PORT:-8772}" WEB_PORT="${WEB_PORT:-5182}" OPEN_BROWSER=0

FAILED=0
LOG="$(mktemp -t start-stop.XXXXXX)"
pass() { echo "  ok   $*"; }
fail() { echo "  FAIL $*"; FAILED=1; }
listener() { lsof -nP -tiTCP:"$1" -sTCP:LISTEN || true; }

for p in "$AGENT_PORT" "$WEB_PORT"; do
  [ -z "$(listener "$p")" ] || { echo "port :$p is busy; pick others" >&2; exit 2; }
done
cleanup() {
  local pids; pids="$(listener "$AGENT_PORT") $(listener "$WEB_PORT")"
  # shellcheck disable=SC2086
  [ -z "${pids// }" ] || kill $pids
}
trap cleanup EXIT

# 1. Piped start returns (a leftover wrapper shell would hold the pipe open).
( scripts/start.sh 2>&1 | cat >"$LOG" ) & starter=$!
for _ in $(seq 1 40); do kill -0 "$starter" 2>/dev/null || break; sleep 0.5; done
if kill -0 "$starter" 2>/dev/null; then fail "piped start.sh still running after 20s"
else pass "piped start.sh returned"; fi

# 2. The recorded PIDs are the processes holding the ports.
for pair in "agent:$AGENT_PORT" "web:$WEB_PORT"; do
  svc="${pair%:*}" port="${pair#*:}"
  rec="$(cat "scripts/.pids/$svc-$port.pid" 2>/dev/null || echo none)"
  got="$(listener "$port")"
  if [ "$rec" = "$got" ]; then pass "$svc pid file matches listener"
  else fail "$svc pid file=$rec listener=${got:-none}"; fi
done

# 3. stop.sh frees both ports.
scripts/stop.sh
for p in "$AGENT_PORT" "$WEB_PORT"; do
  if [ -z "$(listener "$p")" ]; then pass ":$p free after stop"
  else fail ":$p still held after stop"; fi
done

[ "$FAILED" = 0 ] && echo PASS || { echo "FAILED (start log: $LOG)"; exit 1; }
