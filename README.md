# cofidiagrams

**cofidiagrams** (by Coficube) is a browser-based diagram editor for **PlantUML**
and **Mermaid**, with a live preview, AI-assisted Fix / Generate / Convert (by its
own agent running a **local model**), and a visual **Designer** canvas — packaged
to run **fully air-gapped** with Docker.

> New here? Open the app and click the **?** (Help) button in the top-right for
> an in-app quick reference to every view, action, and shortcut.

## Features

- **Editor + live preview** — CodeMirror6 with PlantUML (server-rendered) and
  Mermaid (client-side) preview. Render failures show in the preview pane
  as a PlantUML error SVG or a loud error.
- **AI ✦** — Fix broken diagrams, Generate from a description, and Convert pasted
  JSON/YAML/Markdown, driven by a local model through the diagram-agent bridge.
  Pick any of your models in ⚙ Settings.
- **Designer** — drag shapes onto a canvas, connect/style them, group nodes into
  containers, undo/redo, then Apply to the editor as PlantUML or Mermaid.
- **State → Lean 4** — export a PlantUML state diagram (Fix / Convert tab) as Lean 4
  with theorems Lean checks: every state reachable, no dead ends, and "can always get
  back to" a goal state named by a `' lean-goal: State` comment, plus your own
  `' property: …` lines (`never S`, `from A never S`, `from A can reach S`,
  `can always reach S`, `A on E goes to S`, `A ignores E`; see
  `diagram_agent/lean/user_props.py`). "Never" is proved for every possible run, by
  induction. No model involved; properties that don't hold come back as warnings
  with a counterexample and **suggested fixes** (add a way back, remove the arrow that
  breaks it, …; `diagram_agent/lean/fixes.py`). Apply one and the source is edited and
  every property re-checked; arrows you add ask you to name the event. **Check with Lean** compiles the
  result in an optional `lean` container (`--profile lean`, pinned Lean 4.36, works
  offline) and shows ✅/❌ per theorem with line numbers. See `diagram_agent/lean/`.
- **Activity → State (AI)** — the model redraws a flowchart (activity diagram) as a
  flat state diagram for the Lean export. Every draft must pass the Lean export's own
  parser and render, or the error goes back to the model; review notes say it is
  model-made, which goal it chose and which flowchart steps it doesn't obviously
  cover. One click adds it after the flowchart (nothing overwritten) and shows its
  Lean code. From the Editor, **Lean ✦** does the same for the diagram you're
  editing, and **File ▸ Save As ▸ Lean** saves a state diagram as `.lean` (an
  export: the document and its ⌘S format are unchanged).
- **Mermaid too** — a Mermaid `stateDiagram-v2` exports to Lean like a PlantUML one
  (errors name your Mermaid line; suggested fixes stay Mermaid), and a Mermaid
  `flowchart` is drafted into a Mermaid state diagram.
- **Edit and fix Lean** — the Lean output is an editor (Lean highlighting). **Open
  .lean** loads any file; **Check with Lean** checks your edits; **Fix with AI ✦**
  loops model → Lean until every theorem is proved. A fix may change proofs, never
  a theorem's statement, and `sorry`/`axiom`/`native_decide` are refused; changed
  definitions are flagged. A failed fix leaves your file untouched and offers the
  closest draft. `sorry` never counts as proved.
- **Mathlib (opt-in)** — `scripts/docker-up.sh --lean-mathlib` runs the checker with
  Mathlib (`import Mathlib`), ~7 GB image and ~6 GB RAM per check; the default
  checker is core Lean (~1 GB).
- **Open web page** — File ▾ → Open web page… shows a folder's `index.html` with its
  CSS and images in the preview. Its scripts don't run and nothing is fetched from
  outside (`npm run test:html-page`). **Navigation → diagram** then draws which page
  links to which as a state diagram, ready for **Lean ✦** (reachable, no dead ends,
  always a way back to the start). Script navigation and the Back button aren't counted.
- **Save as a web page** — the **Save HTML** button (or File ▾ → Save As): one self-contained
  file with the drawing (PlantUML, Mermaid or Lean) and its source; Open reads it back.
- **Website from a state diagram** — File ▾ → Save As → Website (.zip): one page per
  state (the start is `index.html`), one link per arrow, no scripts. No model involved;
  the diagram is read by the Lean export's parser (`diagram_agent/website.py`).
- **Code from a state diagram** — a bar under the Editor says whether the diagram is
  ready (**Fix** names arrows that nothing could choose between); **Try** lets you send
  events and watch the current state light up in the drawing; **Get code** writes and shows
  Python, C++, Rust, Go or
  Bash, written by fixed rules (no model). Each result is compiled, run against every
  state, event and yes/no mix, and Lean (`--profile lean`) confirms the expected answers.
  The status line says how far it got. In Docker only Python and Bash can be run.
  Meaning of conditions, actions and unlabeled arrows:
  [design](docs/superpowers/specs/2026-12-07-diagram-to-code-design.md).
- **Graph** and **Code** views — interactive graph editing and code→diagram.
- **Matrix** — frames a separately started matrix-safe UI when you use that engine.
- **Print, layout, theme** — print the diagram, switch vertical/horizontal layout,
  and one light/dark switch for the app and drawings (color-safe).
- **Read pictures back** — File ▸ Open on an SVG or a saved HTML page restores the
  diagram source.
- **Air-gapped Docker** — selectable PlantUML renderer (`server` or `bridge`),
  optional self-contained LLM; no runtime internet required.

## Screenshots

Fix / Convert, **State → Lean 4**, on a Mermaid `stateDiagram-v2`.

**Convert to Lean** — suggested fixes for a dead end and a missing way back:

![Mermaid state diagram converted to Lean 4, with suggested fixes for no_dead_ends and recovers](docs/screenshots/v1-mermaid-lean.png)

**Fix with AI ✦** — after applying the recover arrow, the model repairs the Lean until every theorem is proved:

![Lean theorems proved after Fix with AI](docs/screenshots/v2-fixed-by-ai.png)

**Failed fix stays loud** — a draft that would change a theorem statement is rejected; the file is left as it was:

![Lean fix rejected because it changed a theorem statement; file unchanged](docs/screenshots/v3-after-tab-trip.png)

## Architecture

```
web-react (React/Vite)  ──/api/*──▶  diagram_agent bridge (:8770)  ──▶  llama-server (:8790)
        │                                                                (Fix / Generate / Convert)
        └── encode + render ──▶  PlantUML renderer (server container or in-bridge jar)

diagram_agent bridge ──/check──▶  Lean checker (:8780, optional profile `lean`)
```

Mermaid renders entirely in the browser (no server). PlantUML preview is rendered
by the selected renderer module; the bridge also uses it to validate AI output.

## Quick start

**Containers (recommended):**
```bash
scripts/docker-up.sh bridge          # build + run, open http://localhost:8088/
scripts/docker-up.sh server --llm    # external render image + local model (set MODEL_DIR)
```
See **[DEPLOY.md](DEPLOY.md)** for air-gapped install, renderer modes, and the LLM.

**Local dev (host processes):** needs llama.cpp (`brew install llama.cpp`) and a
folder of `.gguf` models.
```bash
echo 'MODEL_DIR=/path/to/your/models' >> .env
scripts/start.sh                     # model server, bridge, Vite; see scripts/README.md
scripts/stop.sh                      # takes all three down
```

## Models

The built-in agent (`diagram_agent/engine/`: `ui/`, `compute/`, `data/`) runs
`llama-server` and loads one model at a time. Every `.gguf` under `MODEL_DIR` is
offered, grouped by its subfolder (e.g. `small/`, `medium/`, `large/`); embedding
models are left out. Default: `qwen2.5-coder-7b-instruct-q4_k_m` (`DIAGRAM_MODEL`).

| Variable | Default | |
|---|---|---|
| `MODEL_DIR` | `./models` | where the `.gguf` files are |
| `DIAGRAM_MODEL` | `qwen2.5-coder-7b-instruct-q4_k_m` | model used when none is picked |
| `LLAMA_PORT` | `8790` | model server port (a busy one is refused) |
| `LLAMA_SERVER` | `llama-server` on `PATH` | which llama.cpp build to run |
| `LLAMA_CTX` | `8192` | context size |
| `DIAGRAM_HISTORY` | `~/.cofidiagrams/history.jsonl` | one line per model call: task, model, passed, seconds. No diagram text. Safe to delete. |
| `DIAGRAM_ENGINE` | `builtin` | `matrix-safe` uses a matrix-safe server instead |

`scripts/compare-models.py` runs the same Fix and Generate jobs with every model.

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| ⌘/Ctrl + S | Save |
| ⌘/Ctrl + ⇧ + S | Save As |
| ⌘/Ctrl + O | Open |

## Testing

| Command | What |
|---|---|
| `scripts/test-renderers.sh [server\|bridge\|both]` | renderer conformance matrix |
| `scripts/test-start-stop.sh` | start/stop lifecycle, with a stand-in model server |
| `python -m unittest discover -s diagram_agent -p 'test_*.py'` | backend unit tests; needs `lean` ([elan](https://github.com/leanprover/elan)) and `RENDER_CONTRACT_SERVER`, or `SKIP_LEAN=1` / `SKIP_RENDER_CONTRACT=1` to skip them on purpose. The code-generation tests also run `g++`, `rustc`, `go` and `bash` |
| `cd web-react && npm run smoke` / `test:convert` / `test:designer` / `test:lean` / `test:state` | Playwright UI tests (`LEAN_LIVE=1` runs `test:lean` / `test:state` against the real bridge, Lean checker and model too) |
| `python3 scripts/lean-smoke.py` | Lean export + Check with Lean end to end against a running stack with `--profile lean` |

CI runs the renderer matrix, backend units and the Lean checker job
(`.github/workflows/renderers.yml`) and
the frontend build + UI tests (`.github/workflows/frontend.yml`).

## Layout

- `web-react/` — React frontend ([README](web-react/README.md)).
- `diagram_agent/` — stdlib Python HTTP bridge + validators; `engine/` is the built-in agent.
- `docker/`, `docker-compose*.yml` — air-gapped container stack ([DEPLOY.md](DEPLOY.md)).
- `scripts/` — start/stop + Docker wrappers + tests ([README](scripts/README.md)).
- `docs/screenshots/` — README screenshots of Fix / Convert and Lean.
- `LICENSE`, `NOTICE` — Apache License 2.0 and third-party notices.

## License

Copyright 2026 Coficube.

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) and
[NOTICE](NOTICE).

```
Copyright 2026 Coficube

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
```

`plantuml.jar` and the frontend packages keep their own licenses; see [NOTICE](NOTICE).
