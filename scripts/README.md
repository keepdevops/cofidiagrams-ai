# scripts/

Start, stop, and check the PlantUML editor stack **for local host-process dev**.

```
llama-server (:8790, local models)  ←  diagram-agent bridge (:8770)  ←  web (:5180)
```

> **Deploying (air-gapped) or running in containers?** Use the Docker wrappers
> below (or Compose directly — see [`../DEPLOY.md`](../DEPLOY.md)). The `start/stop`
> scripts here are the lightweight run-on-the-host path for development.

## Docker wrappers

Thin wrappers over Docker Compose so you don't memorize the `--profile` / `-f` flags.
`MODE` is `server` (external render container) or `bridge` (jar inside the bridge,
no external image). `--llm` adds the matrix-safe backend for Fix/Generate; `--lean`
adds the Lean checker for Check with Lean.

| Script | What it does |
|---|---|
| `scripts/docker-build.sh [server\|bridge\|both] [--lean]` | Build the images (server mode also pulls the render image). |
| `scripts/docker-up.sh [server\|bridge] [--llm] [--lean]` | Launch the stack and wait until it serves on `WEB_PORT`. `--lean` also publishes the checker on `127.0.0.1:8780` so the host editor (`:5180`) can Check with Lean. |
| `scripts/docker-down.sh [server\|bridge] [-v]` | Stop/remove the stack (`-v` also drops volumes). |
| `scripts/test-renderers.sh [server\|bridge\|both]` | Renderer conformance matrix (build + assert contract). |
| `scripts/airgap-bundle.sh [server\|bridge] [--llm] [--lean] [--build]` | Pack images + compose (egress-locked) + run.sh into one portable `dist/*.tar.gz` for an offline host. |
| `scripts/lean-smoke.py` | End-to-end Lean check against a running stack (ESP32 ✅, broken machine ❌). |
| `scripts/airgap-dev.sh` | Run the **host** dev stack (`:5180`) air-gapped: starts the local PlantUML renderer container, then restarts the stack against it. |

```bash
scripts/docker-up.sh bridge          # build + run, open http://localhost:8088/
scripts/docker-up.sh server --llm    # external render + LLM
scripts/docker-down.sh bridge        # shut down
scripts/airgap-bundle.sh bridge --build   # one portable offline tarball (see ../DEPLOY.md)
```

> **Egress lockdown:** add `-f docker-compose.airgap.yml` to any compose command to
> put the backend services on an `internal: true` network (no internet at runtime).
> `airgap-bundle.sh` bakes this in. See [`../DEPLOY.md`](../DEPLOY.md).

| Script | What it does |
|---|---|
| `scripts/start.sh` | Starts the model server, bridge and web frontend (reusing any already up), checks the local renderer, opens the browser. |
| `scripts/stop.sh` | Stops what `start.sh` launched for `AGENT_PORT` / `WEB_PORT`, the model server included if that start launched it. |
| `scripts/test-start-stop.sh` | Start/stop lifecycle test on spare ports. |
| `scripts/status.sh` | Prints UP/DOWN for the model server, bridge, and web. |

## Usage

```bash
scripts/start.sh        # bring it up + open http://localhost:5180/
scripts/status.sh       # check what's running
scripts/stop.sh         # shut the model server, bridge and web down
```

**Models:** put `.gguf` files in a folder and set `MODEL_DIR` to it (in your shell or
in `.env`); subfolders are searched. Without it the editor and live preview work,
but **Fix ✦ / Generate ✦** do not. Restart (`stop.sh`, `start.sh`) after adding models.
`start.sh` and `status.sh` also read `DIAGRAM_MODEL`, `DIAGRAM_ENGINE`, `LLAMA_PORT`,
`LLAMA_SERVER` and `LLAMA_CTX` from `.env`; your shell wins over the file.
`DIAGRAM_ENGINE=matrix-safe` uses a separately started matrix-safe on `:8765` instead.
Live preview renders on the local PlantUML server (`scripts/airgap-dev.sh` starts one).
Nothing is ever sent to a public PlantUML server.

## Config (env overrides)

| Var | Default | Notes |
|---|---|---|
| `MATRIX_SAFE_URL` | `http://127.0.0.1:8765` | LLM backend the bridge calls |
| `AGENT_PORT` | `8770` | diagram-agent bridge port |
| `WEB_PORT` | `5180` | frontend port (5173 is often matrix-safe's own UI) |
| `DIAGRAM_AGENT` | `local-coder-14b.json` | matrix-safe agent used for Fix/Generate |
| `PLANTUML_SERVER` | `http://127.0.0.1:8079` | bridge render/validate server |
| `PLANTUML_PROXY` | `$PLANTUML_SERVER` | where Vite sends preview requests |
| `OPEN_BROWSER` | `1` | set `0` to skip auto-opening the browser |

Example: `WEB_PORT=5200 DIAGRAM_AGENT=refactor.json scripts/start.sh`

Logs: `scripts/logs/{agent,web}.log` · PIDs: `scripts/.pids/`
