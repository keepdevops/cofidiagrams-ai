#!/usr/bin/env bash
# Show whether each piece of the stack is up.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=_dotenv.sh
. "$ROOT/scripts/_dotenv.sh"
load_dotenv "${ENV_FILE:-$ROOT/.env}"
MATRIX_SAFE_URL="${MATRIX_SAFE_URL:-http://127.0.0.1:8765}"
AGENT_PORT="${AGENT_PORT:-8770}"
WEB_PORT="${WEB_PORT:-5180}"
LLAMA_PORT="${LLAMA_PORT:-8790}"
DIAGRAM_ENGINE="${DIAGRAM_ENGINE:-builtin}"

check() {
  if curl -fsS --max-time 3 "$1" >/dev/null 2>&1; then
    printf '  \033[34m● UP  \033[0m %-12s %s\n' "$2" "$1"
  else
    printf '  \033[33m✗ DOWN\033[0m %-12s %s\n' "$2" "$1"
  fi
}

echo "PlantUML editor stack:"
if [[ "$DIAGRAM_ENGINE" == builtin ]]; then
  check "http://127.0.0.1:$LLAMA_PORT/health"     "model server"
else
  check "$MATRIX_SAFE_URL/api/health"             "matrix-safe"
fi
check "http://127.0.0.1:$AGENT_PORT/api/health" "bridge"
check "http://localhost:$WEB_PORT/"             "web"   # Vite binds localhost/::1
