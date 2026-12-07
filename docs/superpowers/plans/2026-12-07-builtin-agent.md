# Built-in Agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** cofidiagrams runs its own `llama-server`, lets you pick any local model, and needs no matrix-safe.

**Architecture:** A new stdlib-only package `diagram_agent/engine/` (`ui/`, `compute/`, `data/`) offers the same `generate()` call the bridge already makes. `llama-server` runs in router mode from a model list the agent writes; `start.sh`/`stop.sh` manage it on the Mac and compose runs it in Docker. matrix-safe stays behind `DIAGRAM_ENGINE=matrix-safe`.

**Tech Stack:** Python 3.12+ stdlib, llama.cpp `llama-server` (checked: build 11960), bash, Docker Compose, React.

**Spec:** `docs/superpowers/specs/2026-12-07-builtin-agent-design.md`

## Global Constraints

- No Python packages. Settings and inputs are checked with explicit guards.
- `compute/` imports nothing from `ui/` or `data/` and does no file, process or network I/O.
- Every file under 300 lines. Every `except` logs.
- `DIAGRAM_ENGINE` = `builtin` (default) or `matrix-safe`.
- Default model id `qwen2.5-coder-7b-instruct-q4_k_m`; `DIAGRAM_MODEL` overrides.
- `llama-server` listens on 127.0.0.1:8790 (`LLAMA_PORT`), `--models-max 1 --offline`, context `LLAMA_CTX` = 8192. A busy port is refused.
- Nothing contacts a public host at run time. Models stay out of git.
- No UI cue relies on telling green from red.
- Tests: `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest` (no pytest). Web: `npm run <script>` in `web-react/`.
- Commit steps run only if the user allowed per-task commits; run `/verify` first. Never commit `scripts/v*.png` or `.playwright-mcp/`.

## Review Focus

- `MODEL_DIR` holds an embedding model, a duplicate symlink and a non-GGUF file: none are offered (Task 1).
- The model saved in the browser was deleted since: a clear message naming what is available, not a hang (Task 4).
- A reasoning model (DeepSeek-R1) answers only in `reasoning_content`: reported as "no diagram", never as success (Task 1).
- First request while the model is still loading, or the server answers 503: the message says so (Task 2).
- Another program already holds port 8790: start refuses and leaves it running (Task 3).

## File Structure

```
diagram_agent/engine/__init__.py
diagram_agent/engine/client.py             EngineClient
diagram_agent/engine/compute/{errors,settings,models,chat}.py
diagram_agent/engine/data/{files,llama_http,process,history}.py
diagram_agent/engine/ui/{__init__,__main__,messages}.py
diagram_agent/engine/tests/{__init__,fake_llama,test_layers,test_compute,test_client,test_process,test_history}.py
```

---

### Task 1: Pure logic (`compute/`)

**Files:** Create `compute/{__init__,errors,settings,models,chat}.py`, `tests/{__init__,test_layers,test_compute}.py`.

**Interfaces — Produces:**
- `errors`: `EngineError(RuntimeError)`, `ConfigError(EngineError)`, `ModelUnavailable(EngineError)`
- `settings`: frozen `EngineConfig(model: str, model_dir: str, url: str, port: int, server_bin: str, ctx: int, run_dir: str, history_path: str)`; `parse_config(env: Mapping[str, str], root: str, home: str) -> EngineConfig`
- `models`: `Candidate(path: str, realpath: str, head: bytes, group: str = "")`, `ModelFile(id: str, path: str, group: str = "")` (`group` = first folder under `MODEL_DIR`); `pick_models(candidates: list[Candidate]) -> list[ModelFile]`; `render_preset(models: list[ModelFile], ctx: int) -> str`; `choose_model(available: list[str], requested: str | None, configured: str) -> str`
- `chat`: `build_request(system: str, user: str, prefill: str, model: str, temperature: float | None, max_tokens: int | None) -> dict`; `parse_stream_line(line: str) -> str | None`; `server_models(payload: dict) -> list[str]`

Rules: model id = file name without `.gguf`; when two different files share a name (say in `small/` and `large/`), each gets `-<folder>` added. `parse_config` defaults: `model_dir` = `MODEL_DIR` or `<root>/models`; `url` = `LLAMA_URL` or `http://127.0.0.1:<port>`; `server_bin` = `LLAMA_SERVER` or `llama-server`; `run_dir` = `LLAMA_RUN_DIR` or `<root>/scripts/.pids`; `history_path` = `DIAGRAM_HISTORY` or `<home>/.cofidiagrams/history.jsonl`. A non-integer or out-of-range port/ctx raises `ConfigError` naming the variable.

- [ ] **Step 1: Write the failing tests**

```python
# test_compute.py (each in a TestCase)
def test_pick_models_skips_embeddings_duplicates_and_non_gguf(self):
    c = [Candidate("/m/small/b.gguf", "/m/small/b.gguf", b"GGUF"),
         Candidate("/m/small/b-copy.gguf", "/m/small/b.gguf", b"GGUF"),
         Candidate("/m/embed/nomic-embed-text.gguf", "/m/embed/nomic-embed-text.gguf", b"GGUF"),
         Candidate("/m/a.gguf", "/m/a.gguf", b"GGUF"),
         Candidate("/m/broken.gguf", "/m/broken.gguf", b"<htm")]
    self.assertEqual([m.id for m in pick_models(c)], ["a", "b"])
def test_same_name_in_two_folders_stays_two_models(self):
    c = [Candidate(p, p, b"GGUF") for p in ("/m/small/q.gguf", "/m/large/q.gguf")]
    self.assertEqual([m.id for m in pick_models(c)], ["q-large", "q-small"])
def test_preset(self):
    self.assertEqual(render_preset([ModelFile("a", "/m/a.gguf")], 8192),
                     "version = 1\n\n[a]\nmodel = /m/a.gguf\nc = 8192\n")
def test_choose(self):
    self.assertEqual(choose_model(["a", "b"], "b", "a"), "b")
    self.assertEqual(choose_model(["a", "b"], None, "a"), "a")
    self.assertEqual(choose_model(["only"], None, "missing"), "only")
    for requested in ("gone", None):
        with self.assertRaisesRegex(ModelUnavailable, "a, b"):
            choose_model(["a", "b"], requested, "missing")
def test_request_has_system_user_prefill_and_streams(self):
    body = build_request("S", "U", "```plantuml\n", "m", 0.2, 64)
    self.assertEqual([x["role"] for x in body["messages"]], ["system", "user", "assistant"])
    self.assertTrue(body["stream"])
def test_stream_lines(self):
    self.assertEqual(parse_stream_line('data: {"choices":[{"delta":{"content":"Hi"}}]}'), "Hi")
    self.assertIsNone(parse_stream_line('data: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}'))
    self.assertIsNone(parse_stream_line("data: [DONE]"))
    with self.assertRaisesRegex(EngineError, "boom"):
        parse_stream_line('data: {"error":{"message":"boom"}}')
def test_server_models_drops_download_cache_entries(self):
    self.assertEqual(server_models({"data": [{"id": "a"}, {"id": "nomic-ai/x-GGUF:Q8_0"}]}), ["a"])
def test_bad_port(self):
    with self.assertRaisesRegex(ConfigError, "LLAMA_PORT"):
        parse_config({"LLAMA_PORT": "x"}, "/r", "/h")
```

`test_layers.py`: walk `engine/compute/*.py` with `ast`; fail on any import of `engine.data`, `engine.ui`, `subprocess`, `urllib`, `socket`, `os` or `pathlib`. Assert the package holds exactly the folders `compute`, `data`, `ui`, `tests`.

- [ ] **Step 2: Run** `python3 -m unittest discover -s diagram_agent/engine -t .` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the four modules to the interfaces and rules above (`pick_models` sorts by id; `build_request` omits an empty prefill or system).
- [ ] **Step 4: Run** the same command — Expected: OK (the folder assertion needs empty `data/` and `ui/` `__init__.py`).
- [ ] **Step 5: Commit** `git add diagram_agent/engine && git commit -m "engine: pure logic for the built-in agent"`

### Task 2: Talking to llama-server (`data/` + client)

**Files:** Create `data/{__init__,llama_http,files}.py`, `client.py`, `tests/{fake_llama,test_client}.py`.

**Interfaces — Consumes:** Task 1. **Produces:**
- `files.scan_models(model_dir: str) -> list[Candidate]` (recursive, `*.gguf`, first 4 bytes, `group`; a missing directory raises `ConfigError`)
- `llama_http.LlamaHttp(url: str, timeout: float = 300.0)` with `.healthy() -> bool`, `.models() -> list[str]`, `.stream(body: dict) -> Iterator[str]`
- `client.EngineClient(cfg: EngineConfig)` with `.generate(model: str, prompt: str, *, temperature=None, max_tokens=None) -> str` and `.health() -> {"ready": bool, "models": list[str], "model": str | None, "problem": str | None}`
- `client.generate` reads `prompt.system/.user/.prefill` when present (Task 4); a plain `str` is the user message.
- `fake_llama.FakeLlama(models, reply, status=200)`: context manager on a free port; `.url`, `.requests`.

- [ ] **Step 1: Failing tests**

```python
def test_generate_joins_tokens_and_names_the_model(self):
    with FakeLlama(["a"], ["@start", "uml"]) as f:
        self.assertEqual(self.client(f.url).generate("a", "hi"), "@startuml")
        self.assertEqual(f.requests[-1]["model"], "a")
def test_503_says_still_loading(self):
    with FakeLlama(["a"], [], status=503) as f:
        with self.assertRaisesRegex(EngineError, "loading"):
            self.client(f.url).generate("a", "hi")
def test_unreachable_health_is_not_ready_and_explains(self):
    h = self.client("http://127.0.0.1:1").health()
    self.assertFalse(h["ready"])
    self.assertIn("scripts/start.sh", h["problem"])
def test_unknown_model(self):
    with FakeLlama(["a", "b"], []) as f:
        with self.assertRaisesRegex(ModelUnavailable, "a, b"):
            self.client(f.url).generate("gone", "hi")
```

- [ ] **Step 2: Run** `python3 -m unittest diagram_agent.engine.tests.test_client` — Expected: FAIL (import error).
- [ ] **Step 3: Implement.** `urllib` only. HTTP 400 passes the server's message through; 503 and refused connections raise `EngineError` with plain wording.
- [ ] **Step 4: Run** — Expected: OK. Then `test_layers` — OK.
- [ ] **Step 5: Commit** `git commit -am "engine: llama-server client"` (add new files first).

### Task 3: Running llama-server, and the scripts

**Files:** Create `data/process.py`, `ui/{__main__,messages}.py`, `tests/test_process.py`. Modify `scripts/{start,stop,status,test-start-stop}.sh`, `scripts/README.md`.

**Interfaces — Produces:**
- `process.start(cfg) -> int | None` (None when ours is already healthy): writes `<run_dir>/models.ini` and `<run_dir>/models.json` (`{id: group}`; the `preset` command writes both), runs `llama-server --host 127.0.0.1 --port P --models-preset … --models-max 1 --offline`, detached, log `scripts/logs/llama.log`, pid `<run_dir>/llama-<port>.pid`.
- `process.stop(cfg) -> bool`: stops only that pid, only if its command contains `llama-server`; confirms it exited.
- CLI `python -m diagram_agent.engine.ui start | stop | status | preset --out PATH`; exit 0 on success, 1 with one plain sentence on stderr.

- [ ] **Step 1: Failing tests** using a stub `server_bin` script that serves `/health` on `--port`:

```python
def test_start_records_pid_and_stop_frees_the_port(self): ...
    pid = process.start(cfg); self.assertEqual(int(pidfile.read_text()), pid)
    self.assertIsNone(process.start(cfg))
    self.assertTrue(process.stop(cfg)); self.assertFalse(port_open(cfg.port))
def test_busy_port_is_refused_and_left_alone(self):
    with FakeLlama(["x"], []) as other:
        with self.assertRaisesRegex(EngineError, "already in use"):
            process.start(replace(cfg, port=urlsplit(other.url).port))
        self.assertTrue(LlamaHttp(other.url).healthy())
def test_missing_binary_and_empty_model_dir_explain_themselves(self): ...
    self.assertRaisesRegex(ConfigError, "llama-server"); self.assertRaisesRegex(ConfigError, "MODEL_DIR")
```

- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** `process.py` and the CLI.
- [ ] **Step 4: Scripts.** `start.sh`: when `DIAGRAM_ENGINE` is `builtin`, read `MODEL_DIR` from `.env` if unset, run the CLI `start`, and on failure warn and continue; stop passing `DIAGRAM_AGENT` unless set. `stop.sh`: call the CLI `stop`. `status.sh`: show the engine row. `test-start-stop.sh`: use `LLAMA_PORT=8792` and a stub binary, assert the port is held after start and free after stop.
- [ ] **Step 5: Run** `scripts/test-start-stop.sh` — Expected: PASS; unit tests OK.
- [ ] **Step 6: Commit** `git commit -m "engine: start and stop llama-server"`

### Task 4: Prompts as messages, and the bridge uses the engine

**Files:** Modify `diagram_agent/{prompts,corrector,server,activity_state}.py`, `matrix_client.py` (only if needed), `diagram_agent/test_{prompts,server_routes}.py`.

**Interfaces — Produces:**
- `prompts.Prompt(str)` with attributes `system`, `user`, `prefill`; its string value is today's ChatML (so matrix-safe is unchanged). Every `*_prompt` returns it.
- `Settings.engine`; `Settings.agent` = `DIAGRAM_MODEL` or the default id when builtin, `DIAGRAM_AGENT` or `local-coder-14b.json` when matrix-safe.
- POST fix/generate/convert/lean/fix accept optional string `model`. `GET /api/health` adds `engine`, `ready`, `models`, `groups` (`{id: group}` from `<run_dir>/models.json`, `{}` with a logged warning if unreadable), `problem`.

- [ ] **Step 1: Failing tests**

```python
def test_every_prompt_exposes_its_parts_without_chatml(self):
    for p in (generate_prompt("x"), fix_prompt(D, R), convert_prompt("x"), mermaid_prompt("x"),
              activity_state_prompt(D), state_retry_prompt(D, D, "e"), lean_fix_prompt("x", ["e"])):
        for part in (p.system, p.user, p.prefill):
            self.assertNotIn("<|im_", part)
        self.assertTrue(p.prefill.startswith("```"))
def test_model_must_be_a_string(self):
    code, body = self._post("/api/fix", {"text": "x", "model": 3}); self.assertEqual(code, 400)
def test_deleted_model_is_a_400_naming_choices(self): ...   # against FakeLlama(["a","b"])
    self.assertEqual(code, 400); self.assertIn("a, b", body["error"])
def test_engine_down_is_502(self): ...
```

- [ ] **Step 2: Run** `python3 -m unittest discover -s diagram_agent -t .` with `RENDER_CONTRACT_SERVER=http://127.0.0.1:8079` — new tests FAIL.
- [ ] **Step 3: Implement.** `Corrector` picks `EngineClient` or `MatrixSafeClient` by `Settings.engine`; a request `model` replaces `Settings.agent`. Server maps `ModelUnavailable` → 400, other `EngineError` → 502. Remove the "matrix-safe" wording from user-visible errors when builtin.
- [ ] **Step 4: Run** the whole suite — Expected: OK.
- [ ] **Step 5: Commit** `git commit -m "bridge: use the built-in agent by default"`

### Task 5: Attempt history

**Files:** Create `data/history.py`, `tests/test_history.py`. Modify `corrector.py`, `server.py`.

**Interfaces — Produces:** `history.record(path: str, entry: dict) -> None` appends one JSON line `{"ts", "task", "model", "ok", "checked", "seconds"}`. `task` ∈ `fix, generate, convert, mermaid, state, lean_fix`. `checked` is False for Mermaid (header check only). No diagram or Lean text is stored.

- [ ] **Step 1: Failing tests:** a fix that succeeds on the second model call writes two lines, `ok` False then True; a normalisation-only fix writes none; an unwritable path logs an error and the request still succeeds.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement:** time each model call in `Corrector`, record after its result is known (lean: from the `attempts` list). **Step 4: Run** — OK.
- [ ] **Step 5: Commit** `git commit -m "engine: record each attempt"`

### Task 6: Model picker in Settings

**Files:** Modify `web-react/src/components/{SettingsPanel,Toolbar}.jsx`, `src/lib/data/agentClient.js`, `src/App.jsx`; create `web-react/test/modelPicker.mjs`; add `test:models` to `package.json`.

**Interfaces — Consumes:** health `models`, `ready`, `problem`. **Produces:** `agentClient.model()/setModel(id)` (localStorage `plantuml-editor.model`); every POST sends `model` when set.

- [ ] **Step 1: Failing browser test** with `/api/health` and `/api/fix` stubbed: Settings shows a `Model` select with both ids; choosing one survives reload; Fix sends it; `ready:false` shows the `problem` text and a badge reading `agent offline`.
- [ ] **Step 2: Run** `npm run test:models` — FAIL. **Step 3: Implement** (first option `Default`; models sit under `Small`, `Medium`, `Large` headings from their folder names, then other folders, in the test too; hide the select when `engine` is `matrix-safe`).
- [ ] **Step 4: Run** `npm run test:models`, `npm run smoke`, `npm run test:theme` — pass.
- [ ] **Step 5: Commit** `git commit -m "web: pick the model"`

### Task 7: Docker and the air-gap bundle

**Files:** Modify `docker-compose{,.container-llm,.airgap}.yml`, `docker/{bridge,bridge-jar}.Dockerfile`, `docker/save-images.sh`, `scripts/{airgap-bundle,docker-up,docker-down}.sh`, `.env.example`, `DEPLOY.md`.

- Both bridge images create `/preset` and `/home/bridge/.cofidiagrams` owned by `bridge`.
- The bridge mounts the preset volume read-only with `LLAMA_RUN_DIR=/preset`.
- Profile `llm`: `llm-preset` (bridge image, runs `preset --out /preset/models.ini`, `MODEL_DIR=/models`) then `llm` (`${LLAMA_IMAGE}`, `--models-preset /preset/models.ini --models-max 1 --offline --host 0.0.0.0 --port 8790`, models read-only, no published port).
- `LLAMA_IMAGE` is pinned by digest: `docker pull ghcr.io/ggml-org/llama.cpp:server`, copy the digest into `.env.example` and the compose default.
- matrix-safe moves to profile `matrix-safe`; the container-llm override sets `DIAGRAM_ENGINE=matrix-safe`. Bridge default `LLAMA_URL=http://llm:8790`.
- `airgap-bundle.sh --llm` bundles `LLAMA_IMAGE` and needs no `MATRIX_SAFE_IMAGE`.

- [ ] **Step 1:** Make the edits. **Step 2:** `docker compose --profile llm config -q` — no output.
- [ ] **Step 3:** In project `cari_ag` on `WEB_PORT=8098` with the air-gap overlay and `MODEL_DIR` holding one small model: `/api/health` is `ready`; `POST /api/fix` repairs a broken diagram; the egress probe from `llm` fails; `down`.
- [ ] **Step 4:** `scripts/airgap-bundle.sh bridge --llm --build` produces a tarball whose `run.sh` names the `llm` profile.
- [ ] **Step 5: Commit** `git commit -m "docker: llama.cpp service for the built-in agent"`

### Task 8: Prove it, compare models, document

**Files:** Create `scripts/compare-models.py`; modify `README.md`, `.claude/skills/verify/SKILL.md`.

- [ ] **Step 1:** On spare ports with `MATRIX_SAFE_URL=http://127.0.0.1:1` and `MODEL_DIR=/Users/Shared/llama/models`, run the verify skill's Fix ✦ block — Expected: passes, so nothing used matrix-safe.
- [ ] **Step 2:** `compare-models.py` posts the same 3 broken diagrams and 3 descriptions to the bridge for every model and prints model, task, passed, model calls, seconds. Run it; keep the table for the report.
- [ ] **Step 3:** Update docs: quick start, `MODEL_DIR`, new env vars, start/stop, the engine row.
- [ ] **Step 4:** Full run: Python suite, every `test:*`, `smoke`, `scripts/test-start-stop.sh` — all pass.
- [ ] **Step 5: Commit** `git commit -m "docs: built-in agent"`
