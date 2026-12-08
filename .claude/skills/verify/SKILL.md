---
name: verify
description: Run, start, launch, screenshot, test or verify cofidiagrams (the PlantUML editor) — bring up the stack and drive the real UI in headless Chrome with web-react/test/drive.mjs. Use to confirm a change works in the running app.
---

# Run and verify cofidiagrams

React/Vite SPA (:5180) → Python bridge `diagram_agent` (:8770) → `llama-server`
(:8790, started by `start.sh`). The AI path needs `MODEL_DIR`: `export
MODEL_DIR=/Users/Shared/llama/models` (or put it in `.env`). Drive it with `web-react/test/drive.mjs` (Playwright + installed Chrome).
Verified on macOS. Run commands from the repo root.

## Start

PlantUML always renders locally; no script or default points at a public server.
Pick **A or B, not both** (B uses its own ports but is a second full instance).

**A. The usual dev instance** (:5180). `airgap-dev.sh` starts the renderer
container (`plantuml-airgap`, :8079) and **restarts** the bridge and Vite:

```bash
OPEN_BROWSER=0 scripts/airgap-dev.sh
scripts/status.sh
```

With the renderer already up, `OPEN_BROWSER=0 scripts/start.sh` is enough. It
reuses healthy servers, **with whatever env they were started with**.

**B. Spare instance**, if :5180 must not be touched:

```bash
RENDER_PORT=8078 RENDER_NAME=plantuml-skill AGENT_PORT=8771 WEB_PORT=5181 LLAMA_PORT=8791 OPEN_BROWSER=0 scripts/airgap-dev.sh
AGENT_PORT=8771 WEB_PORT=5181 LLAMA_PORT=8791 scripts/status.sh
curl -s http://127.0.0.1:8771/api/health
```

## Drive

Commands go on stdin. The first failure exits 1 and saves `failure.png`. Set `T`
to your scratchpad (files and screenshots go there), and add
`URL=http://localhost:5181/` to drive the spare instance.

```bash
T=${T:-$(mktemp -d)}
printf '@startuml\nAlice -> Bob : first\n@enduml\n' > $T/a.puml
printf '@startuml\nCarol -> Dave : second\n@enduml\n' > $T/b.puml
SHOTS=$T/shots node web-react/test/drive.mjs <<EOF
seed $T/a.puml
preview first
type $T/b.puml
preview second
ss edited
tab Fix / Convert
ss convert
EOF
```

AI path (real local model, so raise `TIMEOUT`, in ms):

```bash
T=${T:-$(mktemp -d)}
printf '@startuml\nAlice -> Bob : hi\nthis is not valid ((\n@enduml\n' > $T/broken.puml
TIMEOUT=180000 SHOTS=$T/shots node web-react/test/drive.mjs <<EOF
seed $T/broken.puml
wait .editor-status[data-kind=error]
click Fix ✦
preview Alice
ss fixed
EOF
```

| Command | Does |
|---|---|
| `seed FILE` | put FILE in the Editor's saved document and reload |
| `type FILE [N]` | replace the Nth visible CodeMirror document (default 0) by typing |
| `tab NAME` / `click NAME` | press a button by exact name (tabs: Editor, Fix / Convert, Graph, Designer, Code, Matrix) |
| `preview [TEXT]` | assert status is `Rendered` and the PlantUML SVG contains TEXT |
| `wait SEL` / `text SEL` | wait for / print a Playwright selector |
| `eval JS` / `sleep MS` / `ss NAME` | run in page / pause / screenshot |

The driver also fails if the page requests any non-loopback host.
Open the screenshots. A passing script does not show the page looks right.

## Lean (Check with Lean)

The host editor needs the checker on :8780 (image `plantuml-editor-lean:local`):

```bash
docker compose -f docker-compose.yml -f docker-compose.lean-host.yml --profile lean up -d --wait lean
```

Drive both verdicts. Output is editor 1; CodeMirror only renders visible lines, so
wait on the status line, not on text far down the generated file.

```bash
T=${T:-$(mktemp -d)}
printf "@startuml\n' lean-goal: Broadcasting\n[*] --> Off\nOff --> Connecting : powerOn\nConnecting --> Broadcasting : wifiUp\nBroadcasting --> Connecting : wifiLost\n@enduml\n" > $T/state.puml
printf 'theorem good : 1 = 1 := rfl\ntheorem bad : 1 = 2 := rfl\n' > $T/bad.lean
SHOTS=$T/shots node web-react/test/drive.mjs <<EOF
seed $T/state.puml
preview Broadcasting
click Lean ✦
wait .convert .statusbar >> text=Converted to Lean 4
click Check with Lean
wait .lean-results .agent-log-row.ok >> text=recovers — proved
ss lean-ok
type $T/bad.lean 1
click Check with Lean
wait .lean-results .agent-log-row.err >> text=bad
ss lean-bad
EOF
```

The `lean preview failed` console trace for `bad.lean` is expected (not a state machine).

## Fix / Convert buttons

`npm run test:convert-buttons` (app up) covers the toolbar, the warning bar (Show,
Fix all, Ignore) and Export ▾, where Save .lean now lives.

## Code bar (under the Editor)

With the app and the Lean checker up, all five languages must end ✓ "Lean confirmed";
with the checker unreachable (`LEAN_URL=http://127.0.0.1:1` at start, then `LEAN=off`)
▲ "Lean did not confirm". Also checks the ready check and Fix, Save, View, Stop and
refusals. `npm run test:dock` covers the bar's pure parts.

```bash
(cd web-react && SMOKE_URL=http://localhost:5181/ SHOTS=$T node test/codeDock.mjs)
```

## Docker images and the air-gapped stack

| File in `docker/` | Builds |
|---|---|
| `frontend.Dockerfile` | SPA + nginx (`/api` → bridge, `/plantuml` → renderer) |
| `bridge.Dockerfile` | Python bridge; renderer is a separate plantuml-server (**server** mode) |
| `bridge-jar.Dockerfile` | bridge + `plantuml.jar` + Graphviz in one (**bridge** mode) |
| `lean.Dockerfile` | Lean checker; targets `core` (default) and `mathlib` |

Renderer contract for both modes, without the egress lockdown (uses :8088, and
stops then restores a running compose stack):

```bash
scripts/test-renderers.sh
```

Air-gapped (`docker-compose.airgap.yml`) plus Lean, in its own project and port.
Bridge mode shown; for server mode drop `-f docker-compose.bridge.yml` and add
`--profile render-server`. The `python -c` probe must print `blocked`:

```bash
export WEB_PORT=8098
AG="docker compose -p cari_ag -f docker-compose.yml -f docker-compose.bridge.yml -f docker-compose.airgap.yml --profile lean"
$AG up -d --build --wait
WEB_URL=http://localhost:8098 python3 scripts/lean-smoke.py
$AG exec -T bridge python -c 'import socket
try:
    socket.create_connection(("1.1.1.1", 443), 5); print("EGRESS OPEN")
except OSError as e:
    print("blocked:", e)'
$AG down
```

Air-gapped means at **run** time. Building needs the network (base images, apt,
npm, the Lean toolchain).

## Test

`smoke` needs the app on :5180 (or set `SMOKE_URL`).

```bash
(cd web-react && npm run -s smoke && npm run -s test:preview)
RENDER_CONTRACT_SERVER=http://127.0.0.1:8079 PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s diagram_agent -t .
```

The other `test:*` scripts are listed in `web-react/package.json`. pytest is not
installed. Under B the renderer is :8078.
After editing `start.sh` or `stop.sh`, run `scripts/test-start-stop.sh` (spare ports).
`scripts/compare-models.py` (stack up) scores every model on Fix and Generate; it takes minutes. Without `RENDER_CONTRACT_SERVER` one contract test fails on purpose.

## Stop

A:

```bash
scripts/stop.sh
docker compose -f docker-compose.yml -f docker-compose.lean-host.yml --profile lean rm -sf lean
```

B:

```bash
AGENT_PORT=8771 WEB_PORT=5181 scripts/stop.sh && docker rm -f plantuml-skill
```

## Gotchas

- `stop.sh` only stops what `start.sh` launched, for the `AGENT_PORT` / `WEB_PORT`
  you give it (the model server too, if that start launched it). A hand-started `npm run dev` is left running.
- `airgap-dev.sh` **kills** whatever listens on its bridge and web ports.
- A server URL saved in the editor's Settings overrides the local default.
- The host renderer container has normal network access. Remote `!include <url>` is
  refused by the stock security profile (plantuml-server and jar alike), so never
  set `PLANTUML_SECURITY_PROFILE=UNSECURE`. Only the air-gap overlay blocks egress.
- PlantUML syntax errors are drawn as an SVG that repeats the source. Finding text
  in the SVG proves nothing; check the status line (`preview` does).
- After `type`, give `preview` text that exists only in the new document, or the
  old render can satisfy it.
- `seed` logs `PlantUML fetch failed: Failed to fetch` because the reload cuts off a
  render in flight. It is noise if `preview` then passes.
- A new `MODEL_DIR` or new model files need `stop.sh` then `start.sh`: healthy
  servers are reused with their old settings.
- To prove matrix-safe is not involved, start with `MATRIX_SAFE_URL=http://127.0.0.1:1`.
- `agent HTTP 502` in the status line means the bridge is down (e.g. `stop.sh` ran).
  Start it again.
- `/usr/bin/java` is the macOS stub: no Java runtime, so `plantuml.jar` can't run.
- Fix / Convert stays mounted while hidden: add `:visible` to loose selectors.
- Scripts that `import 'playwright'` must live under `web-react/`.

## Notes carried over, not re-run when this skill was last updated

- Only for `DIAGRAM_ENGINE=matrix-safe` or the Matrix tab. Starting matrix-safe, if :8765 is down: `cd ~/matrix-safe &&
  PYTHON=$HOME/miniforge3/envs/mlx-env/bin/python3 BACKEND_PORT=8765 FRONTEND_PORT=5173
  ./scripts/matrix-2-launch.sh` (plain python3 lacks fastapi; `.venv` lacks
  mlx_lm, so `mlx` agents fail under it).
- Docker editor :8088 serves the last built image, not the working tree; useful as
  an "old build" baseline.
- Health also: `127.0.0.1:8780/health` (Lean), `:5173/api/agents` (matrix-safe).
- Fix / Convert's own status line is `.convert .statusbar`.
- Matrix tab: `frameLocator('iframe.matrix-frame')`; pick `local-coder-14b.json`
  (developer.json needs a missing llama-server) and a small `#max`.
- Code tab starts with a Python sample: clear it before pasting.
- Downloads (Export PNG/SVG): `newPage({ acceptDownloads: true })` + `waitForEvent('download')`.
  Check real PNG pixels by decoding the file in the page via a canvas.
- File ▸ Save As: stub `window.showSaveFilePicker` in `addInitScript` to capture written text;
  the format `<select>` and `File name` input live in `.filemenu-pop`.
- Not run: `scripts/airgap-bundle.sh` and the `mathlib` target.
- Untested: on a fresh clone, run `npm ci` in `web-react/` first.
