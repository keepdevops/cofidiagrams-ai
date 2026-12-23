# cofidiagrams — React + CodeMirror6

The React frontend for cofidiagrams. CodeMirror6 gives syntax highlighting,
autocompletion, bracket matching, and history; PlantUML renders via a render
service while Mermaid renders client-side; and **Fix ✦ / Generate ✦ / Convert**
drive a local model through the diagram-agent bridge (built-in llama-server by
default, or matrix-safe).

## Views

- **Editor** — text + live preview (PlantUML or Mermaid, auto-detected).
- **Fix / Convert** — markdown/JSON/YAML → diagram, format conversion, AI fixes,
  and **State → Lean 4** (state diagram → Lean 4 with checkable theorems, including your
  own `' property: …` lines; Save .lean, Check with Lean).
- **Graph** — interactive node/edge editor with auto-layout.
- **Code** — language + diagram-type selectors, diagram→code and code→diagram.
- **Designer** — shape palette + canvas with grouping/containers, undo/redo, and
  Apply-to-editor as PlantUML/Mermaid.
- **Matrix** — frames a separately started matrix-safe UI.

## Architecture

```
React (CodeMirror6)  ──/api/*──▶  diagram_agent bridge (:8770)  ──▶  llama-server (:8790)
        │                                                            (Fix / Generate / Convert)
        └── encode + render ──▶  PlantUML renderer (server container / in-bridge jar)
```

- `src/lib/` is split by what the code does: `compute/` holds pure transformations
  (convert, parse, layout, Lean, language detection), `data/` talks to the outside
  world (bridge, files, storage, printer) or holds fixed content, and `ui/` holds the
  CodeMirror language modes and highlighting. Compute never imports data or ui;
  `npm run test:lib-layers` enforces it.
- `src/lib/compute/encoder.js` — UTF-8 → raw DEFLATE → PlantUML base64 (mirrors
  `diagram_agent/plantuml.py`, so client and server agree on encoding).
- `src/renderers/` — pluggable preview renderer registry (`server` today).
- `src/lib/data/agentClient.js` — JSON client for the bridge endpoints below.
- `src/lib/ui/plantumlLang.js` — CodeMirror6 language mode + highlight + completion.
- `src/hooks/useAgent.js` — drives Fix/Generate/Convert and the health badge.

### Bridge endpoints (non-streaming JSON)

`POST /api/fix`, `POST /api/generate`, `POST /api/convert`, `POST /api/lean/check`, `POST /api/lean/fix`, `GET /api/health`
— served by `diagram_agent/server.py` (default `:8770`).
`/api/convert` takes `target`: `plantuml` | `mermaid` | `lean4` | `state` (activity →
state diagram via the model, checked by the Lean parser; review notes in `warnings`); replies carry
`warnings` (for `lean4`, properties of the state machine that don't hold) and, for
`lean4`, `fixes`: `[{warning, title, diagram, needs_event, default_event}]`, where
`diagram` is the whole fixed diagram with `⟨event⟩` standing for a name the user types.
`/api/lean/fix {source}` loops model → guards → Lean (up to `MAX_ITERS`) and returns
`{ok, source, candidate, attempts, note, warnings}`; nginx allows it 600 s.
`/api/lean/check {source}` compiles Lean via the `lean` service and returns
`{ok, theorems: [{name, line, ok, message}], messages, seconds, timed_out}`; it is a
loud `502` when the service isn't running.

## Run

1. **Start the model server** for Fix/Generate (`llama-server`, or matrix-safe on
   `:8765` with `DIAGRAM_ENGINE=matrix-safe`) — the editor loads and previews
   without it; AI actions return a loud `502`.
2. **Start the bridge** from the repo root:
   ```bash
   python -m diagram_agent.server     # PORT=8770
   ```
   Env knobs: `DIAGRAM_ENGINE`, `MODEL_DIR`, `PLANTUML_SERVER`, `PLANTUML_RENDERER`,
   `MAX_ITERS` (see `diagram_agent/corrector.py`).
3. **Start this frontend:**
   ```bash
   cd web-react && npm install && npm run dev      # http://localhost:5173
   ```
   Vite proxies `/api` → `http://127.0.0.1:8770` (override with `AGENT_URL`).

> For the full stack (and air-gapped containers) use `scripts/start.sh` or Docker —
> see the repo root **[DEPLOY.md](../DEPLOY.md)** and **[scripts/README.md](../scripts/README.md)**.

The toolbar shows a health badge (agent online/offline). **Build** for static
hosting with `npm run build`; the default PlantUML server is same-origin `/plantuml`
(override at build time with `VITE_PLANTUML_SERVER`).

## Tests (Playwright)

```bash
npm run smoke         # broad UI walk (non-blocking in CI; selectors being refreshed)
npm run test:convert  # markdown→diagram + generate-from-text
npm run test:designer # palette, drag, undo/redo, group/ungroup
npm run test:lean     # State → Lean 4 (stubbed bridge; LEAN_LIVE=1 adds the real one)
npm run test:state    # Activity → State (AI) (stubbed; LEAN_LIVE=1 adds the real model)
npm run test:lean-editor  # Editor Lean ✦ button + Save As ▸ Lean (stubbed; LEAN_LIVE=1 too)
npm run test:lean-edit    # Open .lean, Fix with AI ✦, Mermaid → Lean (stubbed; LEAN_LIVE=1 too)
```

## License

Apache License 2.0. See the repo root [LICENSE](../LICENSE) and [NOTICE](../NOTICE).
