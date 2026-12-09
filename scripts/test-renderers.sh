#!/usr/bin/env bash
# Renderer conformance matrix: bring up each air-gapped render mode, assert the
# preview + validation contract, then tear down. Run locally or in CI so no
# renderer path silently rots.
#
# No quiet breaks: if a stack is already running it is announced, stopped for the
# tests, and restored afterwards with the same compose files and profiles (also on
# failure or Ctrl-C). Build and test output is kept in a log and printed on failure.
#
#   scripts/test-renderers.sh            # both modes
#   scripts/test-renderers.sh server     # one mode (server|bridge)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

WEB="http://localhost:8088"
# Properly-encoded fixtures (see diagram_agent/plantuml.encode_plantuml):
ENC_VALID="SoWkIImgAStDuNBCoKnELT2rKt3AJrAmKiZ8v798pKi1oW00"          # Alice -> Bob : hi
ENC_BROKEN="SoWkIImgAStDuIh9o2nM0AAy_1A5iiISp1I5Wfp4F92KWeE30vT3QbuAa0q0"  # gibberish
PY="${PYTHON:-python3}"
LOG="$(mktemp -t test-renderers.XXXXXX)"

pass() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
fail() { printf '  \033[31m✗\033[0m %s\n' "$*"; FAILED=1; }

wait_for() {  # url retries
  local url="$1" n="${2:-30}"
  for _ in $(seq 1 "$n"); do
    curl -fsS -o /dev/null "$url" 2>/dev/null && return 0
    sleep 1
  done
  return 1
}

smoke() {  # mode-label
  local label="$1"
  echo "[$label] checks:"
  wait_for "$WEB/" 30 && pass "frontend serves" || { fail "frontend down"; return; }
  wait_for "$WEB/api/health" 30 && pass "bridge /api/health" || fail "bridge health down"

  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' "$WEB/plantuml/svg/$ENC_VALID")
  [ "$code" = "200" ] && pass "valid diagram -> 200" || fail "valid diagram -> $code"

  code=$(curl -s -o /dev/null -w '%{http_code}' "$WEB/plantuml/svg/$ENC_BROKEN")
  [ "$code" = "400" ] && pass "broken diagram -> 400" || fail "broken diagram -> $code"

  local out
  if out=$(RENDER_CONTRACT_SERVER="$WEB/plantuml" "$PY" -m unittest \
       diagram_agent.renderers.test_contract.ServerValidatorContractTest 2>&1); then
    pass "validator conformance test"
  else
    fail "validator conformance test:"
    echo "$out" | tail -15 | sed 's/^/    /'
  fi
}

compose_down() {  # "compose args..."; a failed teardown is reported, not swallowed
  # shellcheck disable=SC2086
  docker compose $* down >>"$LOG" 2>&1 || echo "  ! warning: 'docker compose $* down' failed (see $LOG)"
}

run_mode() {  # mode  "compose args..."
  local mode="$1"; shift
  echo "=== render mode: $mode ==="
  compose_down "$*"
  # shellcheck disable=SC2086
  if ! docker compose $* up -d --build >>"$LOG" 2>&1; then
    fail "docker compose $* up --build failed; last lines of $LOG:"
    tail -25 "$LOG" | sed 's/^/    /'
    compose_down "$*"
    return
  fi
  smoke "$mode"
  compose_down "$*"
  echo
}

# --- Remember a stack that is already running, so it can be put back. -------
ORIG_ARGS=""
detect_running_stack() {
  local cids cid files profiles=""
  cids="$(docker compose ps -q --status running 2>/dev/null)"
  [ -n "$cids" ] || return 0
  # Containers can be started with different files (lean-host.yml publishes only
  # the Lean port), so take every container's, each file once.
  for cid in $cids; do
    files="$(docker inspect "$cid" --format '{{index .Config.Labels "com.docker.compose.project.config_files"}}')"
    for f in ${files//,/ }; do
      case "$ORIG_ARGS " in *" -f $f "*) ;; *) ORIG_ARGS+=" -f $f" ;; esac
    done
  done
  local svcs; svcs="$(docker compose ps --status running --format '{{.Service}}' 2>/dev/null)"
  grep -qx render <<<"$svcs" && profiles+=" --profile render-server"
  grep -qx matrix-safe <<<"$svcs" && profiles+=" --profile matrix-safe"
  grep -qx llm <<<"$svcs" && profiles+=" --profile llm"
  grep -qx lean <<<"$svcs" && profiles+=" --profile lean"
  ORIG_ARGS+="$profiles"
  echo "NOTE: a stack is already running (services: $(echo $svcs))."
  echo "      It will be stopped for these tests and restored afterwards with:"
  echo "      docker compose$ORIG_ARGS up -d"
  echo
}

restore_stack() {
  [ -n "$ORIG_ARGS" ] || return 0
  echo "Restoring the stack that was running: docker compose$ORIG_ARGS up -d"
  # shellcheck disable=SC2086
  if docker compose $ORIG_ARGS up -d >>"$LOG" 2>&1; then
    echo "  restored."
  else
    echo "  ! RESTORE FAILED — start it again yourself: docker compose$ORIG_ARGS up -d"
    tail -15 "$LOG" | sed 's/^/    /'
    exit 1
  fi
}

FAILED=0
TARGET="${1:-both}"
case "$TARGET" in server|bridge|both) ;; *) echo "usage: $0 [server|bridge|both]" >&2; exit 2;; esac
detect_running_stack
trap restore_stack EXIT

if [ "$TARGET" = "server" ] || [ "$TARGET" = "both" ]; then
  run_mode server "--profile render-server"
fi
if [ "$TARGET" = "bridge" ] || [ "$TARGET" = "both" ]; then
  run_mode bridge "-f docker-compose.yml -f docker-compose.bridge.yml"
fi

echo "Full log: $LOG"
[ "$FAILED" = "0" ] && { echo "ALL RENDERER MODES PASSED"; exit 0; } \
                    || { echo "RENDERER MATRIX FAILED"; exit 1; }
