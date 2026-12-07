#!/usr/bin/env bash
# Launch the editor containers for a render mode and wait until it serves.
#
#   scripts/docker-up.sh               # server mode (default)
#   scripts/docker-up.sh bridge        # bridge mode (no external render image)
#   scripts/docker-up.sh server --llm  # also start the matrix-safe LLM (Fix/Generate)
#   scripts/docker-up.sh --lean        # also start the Lean checker (Check with Lean)
#
# Env: WEB_PORT (default 8088). Reads .env for engine/LLM settings.
set -euo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_docker-common.sh"
cd "$ROOT"

MODE="server"
LLM=""
LEAN=""
for a in "$@"; do
  case "$a" in
    server|bridge) MODE="$a" ;;
    --llm) LLM="--profile llm" ;;
    --lean) LEAN="--profile lean" ;;
    --lean-mathlib) LEAN="--profile lean"; lean_mathlib_env ;;
    *) die "unexpected arg '$a' (use: [server|bridge] [--llm] [--lean|--lean-mathlib])" ;;
  esac
done

ARGS="$(compose_args "$MODE") $LLM $LEAN"
# --lean: also publish the checker on 127.0.0.1:8780 for the host dev editor (:5180).
[ -n "$LEAN" ] && ARGS="$ARGS -f docker-compose.lean-host.yml"
log "Starting ($MODE${LLM:+ + llm}${LEAN:+ + lean}) ..."
# shellcheck disable=SC2086
docker compose $ARGS up -d --build

URL="http://localhost:${WEB_PORT}/"
log "Waiting for the editor at $URL ..."
if wait_http "$URL" 60; then
  log "Editor is up:  $URL"
  log "Health:        ${URL%/}/api/health"
  [ -n "$LLM" ] || log "(Fix/Generate need the LLM — re-run with --llm once matrix-safe is set up.)"
  [ -n "$LEAN" ] || log "(Check with Lean needs the Lean checker — re-run with --lean.)"
else
  warn "Editor did not respond in time. Check: docker compose $ARGS logs"
  exit 1
fi
log "Stop with: scripts/docker-down.sh $MODE"
