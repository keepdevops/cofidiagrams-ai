#!/usr/bin/env bash
# Start the PlantUML editor stack and connect it to matrix-safe:
#   matrix-safe (:8765, LLM)  <--  diagram-agent bridge (:8770)  <--  web (:5180)
# PlantUML renders on a LOCAL server (:8079), never a public one.
# Reuses anything already running. Override any setting via env vars.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# --- config (override via env) -------------------------------------------
MATRIX_SAFE_URL="${MATRIX_SAFE_URL:-http://127.0.0.1:8765}"
AGENT_PORT="${AGENT_PORT:-8770}"
WEB_PORT="${WEB_PORT:-5180}"          # 5173 is often taken by the matrix-safe frontend
DIAGRAM_AGENT="${DIAGRAM_AGENT:-local-coder-14b.json}"
PLANTUML_SERVER="${PLANTUML_SERVER:-http://127.0.0.1:8079}"   # bridge validation
PLANTUML_PROXY="${PLANTUML_PROXY:-$PLANTUML_SERVER}"          # browser preview
PY="${PYTHON:-python3}"
OPEN_BROWSER="${OPEN_BROWSER:-1}"

PID_DIR="$ROOT/scripts/.pids"
LOG_DIR="$ROOT/scripts/logs"
mkdir -p "$PID_DIR" "$LOG_DIR"

log()  { printf '\033[36m[start]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[start]\033[0m %s\n' "$*"; }

up() { curl -fsS --max-time "${2:-3}" "$1" >/dev/null 2>&1; }

# --- 1. matrix-safe (LLM backend) ----------------------------------------
log "Checking matrix-safe at $MATRIX_SAFE_URL ..."
if up "$MATRIX_SAFE_URL/api/health"; then
  log "matrix-safe is up."
else
  warn "matrix-safe NOT reachable at $MATRIX_SAFE_URL."
  warn "Start it in the matrix-safe project first — Fix/Generate need it."
  warn "(The editor still loads; live preview does not need it.)"
fi

# --- 1b. local PlantUML renderer -----------------------------------------
if up "$PLANTUML_SERVER/svg/SyfFKj2rKt3CoKnELR1Io4ZDoSa70000" 5; then
  log "PlantUML renderer is up at $PLANTUML_SERVER."
else
  warn "PlantUML renderer NOT reachable at $PLANTUML_SERVER — preview and Fix will fail."
  warn "Start it with: scripts/airgap-dev.sh"
fi

# --- 2. diagram-agent bridge (:AGENT_PORT) -------------------------------
if up "http://127.0.0.1:$AGENT_PORT/api/health" 2; then
  log "Bridge already running on :$AGENT_PORT — reusing."
else
  log "Starting diagram-agent bridge on :$AGENT_PORT (agent=$DIAGRAM_AGENT) ..."
  PORT="$AGENT_PORT" MATRIX_SAFE_URL="$MATRIX_SAFE_URL" DIAGRAM_AGENT="$DIAGRAM_AGENT" \
    PLANTUML_SERVER="$PLANTUML_SERVER" \
    nohup "$PY" -m diagram_agent.server >"$LOG_DIR/agent.log" 2>&1 &
  echo $! > "$PID_DIR/agent-$AGENT_PORT.pid"
  sleep 2
  up "http://127.0.0.1:$AGENT_PORT/api/health" 5 \
    && log "Bridge healthy." \
    || warn "Bridge did not come up — see scripts/logs/agent.log"
fi

# --- 2b. Lean checker (Check with Lean) -----------------------------------
if up "http://127.0.0.1:8780/health" 5; then
  log "Lean checker is up on :8780."
else
  warn "Lean checker NOT reachable on 127.0.0.1:8780 — Check with Lean will answer 502."
  warn "Start it with: scripts/docker-up.sh --lean   (publishes it on 127.0.0.1 for this editor)"
fi

# --- 3. web frontend (:WEB_PORT, proxies /api -> bridge) -----------------
# Note: Vite binds to `localhost` (IPv6 ::1), not 127.0.0.1 — check accordingly.
if up "http://localhost:$WEB_PORT/" 2; then
  log "Web server already running on :$WEB_PORT — reusing."
else
  log "Starting web frontend on :$WEB_PORT (proxy /api -> :$AGENT_PORT) ..."
  [[ -x "$ROOT/web-react/node_modules/.bin/vite" ]] \
    || { warn "vite is not installed — run: (cd web-react && npm ci)"; exit 1; }
  # exec, so $! is Vite itself and no wrapper shell holds the caller's pipe.
  ( cd "$ROOT/web-react" \
    && AGENT_URL="http://127.0.0.1:$AGENT_PORT" PLANTUML_PROXY="$PLANTUML_PROXY" \
       exec nohup ./node_modules/.bin/vite --port "$WEB_PORT" --strictPort
  ) >"$LOG_DIR/web.log" 2>&1 </dev/null &
  echo $! > "$PID_DIR/web-$WEB_PORT.pid"
  sleep 3
  up "http://localhost:$WEB_PORT/" 5 \
    || warn "Web server did not come up — see scripts/logs/web.log"
fi

URL="http://localhost:$WEB_PORT/"
echo
log "Editor:  $URL"
log "Bridge:  http://127.0.0.1:$AGENT_PORT/api/health"
log "Logs:    scripts/logs/{agent,web}.log   ·   Stop: AGENT_PORT=$AGENT_PORT WEB_PORT=$WEB_PORT scripts/stop.sh"

if [[ "$OPEN_BROWSER" == "1" ]] && command -v open >/dev/null 2>&1; then
  open "$URL"
fi
