#!/usr/bin/env bash
# start.sh / stop.sh lifecycle on spare ports (a running dev stack is left alone):
# start.sh returns when piped, the recorded PIDs own the ports, stop.sh frees them.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
export AGENT_PORT="${AGENT_PORT:-8772}" WEB_PORT="${WEB_PORT:-5182}" OPEN_BROWSER=0
# A stub stands in for llama-server, with its own model folder and run folder.
TMP="$(mktemp -d -t start-stop-llama.XXXXXX)"
mkdir -p "$TMP/models"
printf 'GGUF' > "$TMP/models/tiny.gguf"
export DIAGRAM_ENGINE=builtin LLAMA_PORT="${LLAMA_PORT:-8792}"
# Settings come from a stand-in .env, so a real one is neither read nor touched.
export ENV_FILE="$TMP/env"
printf 'MODEL_DIR="%s"\nDIAGRAM_MODEL=from-dotenv\nLLAMA_CTX=4096\n' "$TMP/models" > "$ENV_FILE"
unset MODEL_DIR DIAGRAM_MODEL LLAMA_CTX
export LLAMA_RUN_DIR="$TMP/pids" LLAMA_SERVER="$ROOT/diagram_agent/engine/tests/stub_llama_server.py"

FAILED=0
LOG="$(mktemp -t start-stop.XXXXXX)"
pass() { echo "  ok   $*"; }
fail() { echo "  FAIL $*"; FAILED=1; }
listener() { lsof -nP -tiTCP:"$1" -sTCP:LISTEN || true; }

for p in "$AGENT_PORT" "$WEB_PORT" "$LLAMA_PORT"; do
  [ -z "$(listener "$p")" ] || { echo "port :$p is busy; pick others" >&2; exit 2; }
done
cleanup() {
  local pids; pids="$(listener "$AGENT_PORT") $(listener "$WEB_PORT") $(listener "$LLAMA_PORT")"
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

# 2b. Settings written in .env reach the model server and the bridge.
if grep -q '^c = 4096$' "$LLAMA_RUN_DIR/models.ini"; then pass "LLAMA_CTX read from .env"
else fail "LLAMA_CTX in .env ignored"; fi
if curl -fsS "http://127.0.0.1:$AGENT_PORT/api/health" | grep -q from-dotenv; then pass "DIAGRAM_MODEL read from .env"
else fail "DIAGRAM_MODEL in .env ignored"; fi

# 3. The model server is up, and another instance's stop.sh leaves it alone.
if [ -n "$(listener "$LLAMA_PORT")" ]; then pass "model server holds :$LLAMA_PORT"
else fail "no model server on :$LLAMA_PORT"; fi
AGENT_PORT=8773 WEB_PORT=5183 scripts/stop.sh
if [ -n "$(listener "$LLAMA_PORT")" ]; then pass "another instance's stop left it running"
else fail "another instance's stop killed the model server"; fi

# 4. stop.sh frees every port.
scripts/stop.sh
for p in "$AGENT_PORT" "$WEB_PORT" "$LLAMA_PORT"; do
  if [ -z "$(listener "$p")" ]; then pass ":$p free after stop"
  else fail ":$p still held after stop"; fi
done

# 5. Another program on the model port: the bridge says so and does not use it.
python3 -m http.server "$LLAMA_PORT" --bind 127.0.0.1 --directory "$TMP" >/dev/null 2>&1 &
squatter=$!
for _ in $(seq 1 20); do [ -n "$(listener "$LLAMA_PORT")" ] && break; sleep 0.2; done
scripts/start.sh >"$LOG" 2>&1
if curl -fsS "http://127.0.0.1:$AGENT_PORT/api/health" | grep -q 'already in use'; then pass "bridge reports the busy port"
else fail "bridge does not report the busy port"; fi
scripts/stop.sh >/dev/null
if kill -0 "$squatter" 2>/dev/null; then pass "the other program was left running"; kill "$squatter"
else fail "the other program was stopped"; fi

[ "$FAILED" = 0 ] && echo PASS || { echo "FAILED (start log: $LOG)"; exit 1; }
