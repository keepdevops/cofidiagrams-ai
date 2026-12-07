# Shared helpers for the docker-*.sh wrappers. Source this; do not run directly.
# Centralizes the compose flags so callers don't memorize --profile / -f combos.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_PORT="${WEB_PORT:-8088}"

log()  { printf '\033[36m[docker]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[docker]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[31m[docker]\033[0m %s\n' "$*" >&2; exit 1; }

# compose_args MODE -> echoes the compose -f/--profile flags for that render mode.
#   server  external plantuml-server / kroki container
#   bridge  committed plantuml.jar via -picoweb inside the bridge container
compose_args() {
  case "${1:-}" in
    server) printf -- '-f docker-compose.yml --profile render-server' ;;
    bridge) printf -- '-f docker-compose.yml -f docker-compose.bridge.yml' ;;
    *) die "unknown render mode '${1:-}' (use: server | bridge)" ;;
  esac
}

# wait_http URL [retries] — poll until the URL answers (fail loudly on timeout).
wait_http() {
  local url="$1" n="${2:-40}"
  local i=0
  while [ "$i" -lt "$n" ]; do
    curl -fsS -o /dev/null "$url" 2>/dev/null && return 0
    i=$((i + 1)); sleep 1
  done
  return 1
}

# --lean-mathlib: the Lean checker with Mathlib (docker/lean.Dockerfile target
# `mathlib`; ~7 GB image, ~6 GB RAM per check). Exported so compose picks it up.
lean_mathlib_env() {
  export LEAN_TARGET=mathlib
  export LEAN_IMAGE="${LEAN_MATHLIB_IMAGE:-plantuml-editor-lean-mathlib:local}"
  export LEAN_MEM="${LEAN_MEM:-8g}"
  export LEAN_MAX_JOBS="${LEAN_MAX_JOBS:-1}"
  export LEAN_TIMEOUT="${LEAN_TIMEOUT:-300}"
}
