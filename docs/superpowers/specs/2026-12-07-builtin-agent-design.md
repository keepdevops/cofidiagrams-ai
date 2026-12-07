# Built-in agent for cofidiagrams

Status: approved 2026-12-07. Approach A chosen.

This is part 1 of 3, each designed and built on its own:
1. **Built-in agent with model choice** (this document).
2. Self-improving loop for PlantUML, Lean and Mermaid: learn which model wins each
   task, and show the model saved fixes that passed. Stored in a local file you can
   view and delete.
3. Lean to Rust or Python (new feature), then covered by the same loop.

## Intent
cofidiagrams plus a model file gives you Fix, Generate and the other AI features,
with no separate matrix-safe project to clone or start.

## Goals
- `scripts/start.sh` brings the AI features up; `scripts/stop.sh` takes them down.
- Works in Docker, including the air-gapped stack.
- The agent's code is split into `ui/`, `compute/` and `data/`.
- The bridge stays free of Python packages.

Non-goals (part 1): learning, code generation, more than one model engine, downloading models, replacing the Matrix tab,
reorganising the existing `diagram_agent` files.

## Approaches
| | What | Trade-off |
|---|---|---|
| **A (chosen)** | cofidiagrams runs `llama-server` and talks to it directly | needs `llama-server`; one engine |
| B | copy matrix-safe's code in | about 2,000 lines kept in two places, new packages |
| C | model inside the bridge's Python | compiled package; a model crash kills the bridge |

## Layout (the split you asked for)
```
diagram_agent/engine/
  client.py     same calls the bridge already makes (generate, health, list)
  ui/           what a person sees: start | stop | status command, plain-English errors
  compute/      pure logic: build the request, parse the stream, check settings
  data/         outside world: read settings and model file, run llama-server, HTTP
```
`compute/` imports nothing from `ui/` or `data/`; a test enforces it, as
`web-react/test/libLayers.mjs` does for the web code.

## Behaviour
- The built-in agent is the default. `DIAGRAM_ENGINE=matrix-safe` keeps today's path.
- Models: every GGUF in `MODEL_DIR` is available, served by `llama-server`'s router
  mode (`--models-dir`), one loaded at a time. The 7B Qwen coder is the default;
  the editor's Settings lists them so you can pick. Models stay outside git.
- Prompts are sent as chat messages, so each model uses its own format. `prompts.py`
  stops adding Qwen's format itself, and no format is applied twice.
- The agent records each attempt (task, model, passed or not, seconds), so part 2
  starts with history. Choosing by that history is part 2.
- Mac: `start.sh` runs `llama-server` on 127.0.0.1:8790, using the graphics chip.
  A busy port is refused, never shared.
- Docker: an `llm` service from llama.cpp's server image, version pinned, model
  mounted read-only, on the internal network. `airgap-bundle.sh --llm` packs it.
- No model or no `llama-server`: the editor and preview still work, and each AI
  action says what is missing.
- Settings are checked with explicit guards (no Pydantic, to keep zero packages).
- The list is grouped under Small, Medium and Large headings taken from the folder names.

## Done when
- Unit tests pass against a fake `llama-server`, plus the layering test.
- With matrix-safe stopped, Fix ✦ repairs a broken diagram on the Mac and in Docker.
- A side-by-side of Fix and Generate across the models in `MODEL_DIR` is reported.

## Left to the builder
File names inside the three folders, the exact image tag, health wording.
