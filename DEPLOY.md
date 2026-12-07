# Air-Gapped Deployment

The PlantUML + Mermaid editor runs fully offline as a small Docker Compose stack.
Mermaid renders client-side; PlantUML renders via a **selectable renderer module**.

```
frontend (nginx, :8088) ── /api/ ──▶ bridge (diagram-agent)
        │                                   │  Fix / Generate
        └── /plantuml/ ──▶ render engine     └──▶ llama.cpp (--profile llm)
```

## Renderer modules

| Mode | Topology | External image? | Use when |
|---|---|---|---|
| **server** | external `plantuml-server` (or Kroki) container | yes (pull once) | you want the upstream image / many diagram formats (Kroki) |
| **bridge** | committed `plantuml.jar` runs *inside* the bridge (`-picoweb` + Graphviz) | **no** | strongest air-gap: reproducible from this repo, reference-fidelity, no extra service |

Both speak the same `/svg/{encoded}` + `X-PlantUML-Diagram-Error` contract, so the
frontend and the AI Fix-loop validator are identical across modes. (An in-browser
`client` module was evaluated and descoped — `plantuml.js` is PNG-only + heavy WASM.)

## Quick start (on a connected build machine)

```bash
cp .env.example .env        # adjust WEB_PORT, engine, etc.

# server mode
docker compose --profile render-server build
docker compose --profile render-server pull        # the render image
docker compose --profile render-server up -d

# bridge mode (no external render image)
docker compose -f docker-compose.yml -f docker-compose.bridge.yml up -d --build
```

Open http://localhost:8088. Add `--profile llm` (with `MODEL_DIR` set) to either to enable Fix/Generate,
and `--profile lean` for Check with Lean (see [Lean checker](#lean-checker)).

## Going offline

On a machine **with** network, build/pull, then bundle images to a tarball:

```bash
# server mode bundle (include the LLM image too if you use it):
MODE=server RENDER_IMAGE=plantuml/plantuml-server:jetty-v1.2026.6 \
  LLM=1 docker/save-images.sh

# bridge mode bundle:
MODE=bridge docker/save-images.sh
```

Copy `plantuml-editor-images.tar` + the repo to the air-gapped host:

```bash
docker load -i plantuml-editor-images.tar
docker compose --profile render-server up -d          # or the bridge override
```

> Many hosts? Seed a local `registry:2` once from the tags above and
> `docker compose pull` on each host instead of `docker load`.

### Egress lockdown (provable air-gap)

`docker-compose.airgap.yml` is an overlay that puts the content-handling services
(bridge, render, the LLM) on an `internal: true` Docker network — they **physically
cannot reach the internet** at runtime, not just by configuration. The frontend
sits on a second `bridge` network so its `WEB_PORT` still publishes (a single
internal network can't publish a host port on Docker Desktop — verified), but it is
a static nginx whose only upstreams are the internal services.

```bash
# bridge mode + lockdown (strongest: jar in-container, no external image):
docker compose -f docker-compose.yml -f docker-compose.bridge.yml \
               -f docker-compose.airgap.yml up -d

# server mode + lockdown:
docker compose -f docker-compose.yml -f docker-compose.airgap.yml \
               --profile render-server up -d
```

For AI features add `--profile llm` and set `MODEL_DIR`. (A model server on the
host, `host.docker.internal`, is unreachable from the internal network.)

### One-command bundle

`scripts/airgap-bundle.sh` packs everything — images + compose files (with the
lockdown overlay) + `.env` + a generated `run.sh`/`stop.sh` — into a single
`dist/*.tar.gz`. The offline host needs nothing but Docker; no repo, no manual
`docker load`/`up`.

```bash
# on the connected build host:
scripts/airgap-bundle.sh bridge --build          # build, then bundle (bridge mode)
scripts/airgap-bundle.sh server                  # server mode (images already built)
scripts/airgap-bundle.sh bridge --llm            # include llama.cpp (~300 MB image)
scripts/airgap-bundle.sh bridge --lean           # include the Lean checker image (~1 GB)

# on the air-gapped host:
tar xzf plantuml-editor-airgap-bridge-*.tar.gz
plantuml-editor-airgap-bridge-*/run.sh           # docker load + compose up; prints the URL
```

LLM weights are never baked into an image — transfer the gguf dir separately and
set `MODEL_DIR` before `run.sh` (see the bundle's own README).

## Lean checker

Optional service `lean` (profile `lean`, `docker/lean.Dockerfile`) behind **Fix /
Convert → State → Lean 4 → Check with Lean**. The image bakes in a pinned Lean
toolchain (`LEAN_TOOLCHAIN`, default `leanprover/lean4:v4.36.0`) trimmed to what
core-Lean files need, so it never downloads anything at runtime and runs on the
air-gapped `airgap-lan` network. Only the bridge calls it (`LEAN_URL`); without it
Check with Lean returns a loud `502`.

```bash
docker compose --profile render-server --profile lean up -d --build
python3 scripts/lean-smoke.py      # ESP32 proved ✅, broken machine rejected ❌
```

Offline: `scripts/airgap-bundle.sh <mode> --lean`, or `LEAN=1 docker/save-images.sh`.

## LLM for Fix / Generate

The editor has its own agent (`diagram_agent/engine/`) that drives llama.cpp. It
needs only a folder of `.gguf` files: set `MODEL_DIR`. Subfolders are searched and
become headings in the model list (⚙ Settings); one model is loaded at a time.
Weights are **mounted read-only, never baked into an image**. Without a model the
editor still loads and previews; **Fix/Generate return a loud `502`**.

### In a container (CPU — works air-gapped)

```bash
MODEL_DIR=/data/models docker compose --profile render-server --profile llm up -d --build
# or: MODEL_DIR=/data/models scripts/docker-up.sh server --llm
```

`llm-preset` lists the models and exits; `llm` (llama.cpp, pinned by digest) serves
them on the internal port 8790. Give Docker enough memory for the model: the
default VM size is too small for 14B models. Links inside `MODEL_DIR` that point
outside it do not resolve in the container. Restart after adding models.

### On the host's GPU (macOS)

macOS Docker has no GPU. Run `scripts/start.sh` on the host (it starts
`llama-server` on `127.0.0.1:8790`), then start the stack **without** `--profile llm`:

```bash
LLAMA_URL=http://host.docker.internal:8790 docker compose --profile render-server up -d
```

### matrix-safe instead

`DIAGRAM_ENGINE=matrix-safe` with `MATRIX_SAFE_URL` (a native matrix-safe on the
host), or run its image in a container (built by its own project):

```bash
MATRIX_SAFE_IMAGE=matrix-safe:local MODEL_DIR=/data/models \
  docker compose -f docker-compose.yml -f docker-compose.container-llm.yml \
    --profile render-server --profile matrix-safe up -d
```

## Configuration (`.env`)

| Var | Default | Notes |
|---|---|---|
| `WEB_PORT` | `8088` | host port for the editor |
| `RENDER_IMAGE` | `plantuml/plantuml-server:jetty-v1.2026.6` | server mode, pinned; or `yuzutech/kroki` |
| `RENDER_PROXY_PASS` | `http://render:8080/` | nginx → render (kroki: `http://render:8000`) |
| `PLANTUML_SERVER` | `http://render:8080` | bridge validator target (kroki: `…:8000/plantuml`) |
| `MODEL_DIR` | `./models` | folder of `.gguf` files for `--profile llm` |
| `DIAGRAM_MODEL` | `qwen2.5-coder-7b-instruct-q4_k_m` | default model (file name); the only model is used if it is absent |
| `LLAMA_URL` | `http://llm:8790` | where the bridge finds llama.cpp |
| `LLAMA_CTX` | `8192` | context size per model |
| `LLAMA_IMAGE` | pinned digest | llama.cpp server image |
| `DIAGRAM_ENGINE` | `builtin` | or `matrix-safe` |
| `MATRIX_SAFE_URL` | `http://host.docker.internal:8765` | only with `matrix-safe` |
| `VITE_MERMAID_SECURITY` | `strict` | frontend build arg; `loose` allows HTML labels/clicks |
| `LEAN_URL` | `http://lean:8780` | bridge → Lean checker |
| `LEAN_TOOLCHAIN` | `leanprover/lean4:v4.36.0` | build arg for the `lean` image (pinned) |
| `LEAN_TIMEOUT` | `120` | seconds per check; a timeout is reported, never a pass |
| `LEAN_MAX_JOBS` | `2` | concurrent checks in the Lean service |
| `LEAN_TARGET` | `core` | `mathlib` builds the checker with Mathlib (~7 GB; use `--lean-mathlib`) |
| `LEAN_IMAGE` | `plantuml-editor-lean:local` | image tag (`--lean-mathlib` uses `…-lean-mathlib:local`) |
| `LEAN_MEM` | `1g` | Lean service memory limit (`--lean-mathlib`: `8g`) |
| `MATHLIB_REV` | `v4.36.0` | Mathlib tag; must match `LEAN_TOOLCHAIN` |
| `LEAN_FIX_MAX_TOKENS` | `4096` | bridge: model tokens per Fix with AI ✦ try (whole file) |

## Verify

```bash
scripts/test-renderers.sh both     # builds each mode, asserts the render+validate contract
python3 scripts/lean-smoke.py      # with --profile lean up: Lean export + checker end to end
```

CI runs the same matrix (`.github/workflows/renderers.yml`) so no path silently rots.
