# Diagram → Code Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn a state diagram into Python, C++, Rust, Go or Bash that behaves as drawn, run it against every case, and have Lean confirm the expected answers.

**Architecture:** The existing reader and flattener give arrows and flat states; `codegen/compute` turns them into decision tables, cases, code and a Lean proof file; `codegen/data` compiles, runs and calls the Lean checker. The Code tab calls `POST /api/code`.

**Tech Stack:** stdlib Python 3 (unittest), core Lean 4 via the existing checker service, React, Node test scripts.

**Spec:** `docs/superpowers/specs/2026-12-07-diagram-to-code-design.md` (read it first, including the amendment).

## Global Constraints

- No AI model anywhere in this feature. The bridge takes no Python packages.
- Files stay at 300 lines or fewer. Every `except` / `catch` logs.
- `codegen/compute/` imports nothing from `codegen/data/`; `web-react/src/lib/compute` imports nothing from `data` or `ui`.
- Only code written by this generator is ever run; the request carries a diagram, never code.
- Diagram text appears in generated code only as escaped string literals: no identifiers, no comments.
- Existing Lean export and Website output stay byte-identical.
- Bash output runs on `/bin/bash` 3.2 (no associative arrays, no `mapfile`).
- Language ids: `python`, `cpp`, `rust`, `go`, `bash`.
- Limits: 20,000 cases; 10 conditions on one state and event; 256 flat states (existing).
- **Commits:** only when the user asks. No new branches, worktrees or PRs.
- Python tests: `SKIP_LEAN=1 PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s diagram_agent -t .` (one renderer contract test fails on purpose without `RENDER_CONTRACT_SERVER`).

## Review Focus

1. State, event or action names that are keywords (`class`, `func`, `end`, `esac`) or differ only in case or punctuation: stay distinct, code compiles (Task 3 test, run by every writer).
2. A diagram with one state and no arrows: valid code, one case, no empty-array compile errors (Tasks 3, 7-10).
3. An unknown event typed into the generated program: message, program continues (Task 4 interactive test, every writer).
4. A compiler that is installed but cannot start (broken shim): "not checked", never "failed" (Task 4).
5. The editor holds Markdown or a non-state diagram: plain message, no request sent (Task 5).

## Shared decisions

**Flat model** (`codegen/compute/model.py`, all frozen dataclasses):

```python
Arrow(sources: tuple[tuple[str, ...], ...], conditional: bool, line: int)   # per source: ancestors..., source
Candidate(fired: tuple[int, ...], needs: tuple[int, ...], dst: int, actions: tuple[int, ...])  # fired = arrow indexes
Reading(states, events, conditions, actions: tuple[str, ...], initial: int, title: str | None,
        arrows: tuple[Arrow, ...], moves: dict[tuple[int, int], tuple[Candidate, ...]],
        auto: dict[int, tuple[Candidate, ...]], must_move: frozenset[int], warnings: tuple[str, ...])
Move(dst: int, actions: tuple[int, ...])
ERROR = "error"                       # an Outcome is Move | None (stay) | ERROR
Table(conds: tuple[int, ...], outcomes: tuple[Move | None | str, ...])      # index bit i = conds[i] is true
Tables(moves: dict[tuple[int, int], Table], auto: dict[int, Table])
Case(state: int, event: int, true: tuple[int, ...], want: Move | None)      # start: state = event = -1; want None = error
```

The end state is an ordinary state named `[*]`. In a `Case`, `want.dst` is the resting state.

**Behaviour of `step`** (writers, the Python expected answers and Lean all follow this):
1. Look up (state, event). No table, or outcome *stay*: state unchanged, no actions, stop.
2. Outcome *error*: stop with an error. Otherwise move and collect actions.
3. Settle: up to `len(states) + 1` times, look up the new state's automatic table; no table or *stay* ends the step; *error* fails; a move repeats. Running out of tries is an error.
4. Each condition is asked at most once per step.

`start` is steps 3-4 from the initial state.

**Writers:** `emit(reading: Reading, tables: Tables) -> str` in `compute/emit_<id>.py`.

**Generated program, same in all five:**
- `start(ask)` and `step(state, event, ask)` take and return names (idiomatic in each language).
- `--names`: one line per name in id order, prefixed `S `, `E `, `C `, `A `.
- `--check`: input lines `<state> <event> <true-conditions>`, ids, comma separated, `-` for none, `-1 -1` for start. Output per line: `<state> <actions>` (same list format) or `error`.
- No argument: prints `state: <name>`; reads one event name per line; asks `<condition>? [y/n]`; prints `action: <name>` per action, then `state: <name>`. Unknown event: `unknown event: <text>` on stderr, continue. Step error: message on stderr, exit 1. End of input: exit 0.

**Runner and Lean results:**

```python
RunResult(status: str, detail: str, matched: int, total: int)   # "checked" | "not_checked" | "failed"
Confirmation(status: str, detail: str)                          # "confirmed" | "not_confirmed" | "disagrees"
```

**`/api/code`:** request `{source: str, language: str}`; reply
`{code, filename, language, check: {status, detail, matched, total}, lean: {status, detail}, warnings: [str]}`; refusals are HTTP 400 `{error}`.

---

### Task 1: Reader keeps what code needs

**Files:**
- Create: `diagram_agent/lean/labels.py`, `diagram_agent/lean/test_labels.py`, `diagram_agent/lean/test_unchanged.py`, `diagram_agent/lean/fixtures/unchanged.json`
- Modify: `diagram_agent/lean/parse_state.py`, `model.py`, `flatten.py`, `flatten_tree.py`

**Interfaces — Produces:**
- `labels.split_label(label: str | None) -> tuple[str, str | None, str | None]` (event, guard, action)
- `labels.label_problem(label: str | None) -> str | None` (two `[...]`, empty `[]`, event `tau`)
- `Transition.action: str | None = None`, `Transition.auto: bool = False`
- `StateMachine.blockers: list[tuple[int, str]]` (line, reason): constructs code generation refuses
- `_T.actions: tuple[str, ...] = ()`

- [ ] **Step 1: Pin today's output before touching anything.** `test_unchanged.py` compares `state_to_lean(x).lean` and `build_site(x).files` with `fixtures/unchanged.json` for `ESP32`, `ACTIVE`, `CONCURRENT`, `FORK_JOIN` (imported from the existing tests), every `CASES` entry in `test_lean_compiles.py`, and one sample with `/ action` labels. Generate the fixture from the current code, then run it: PASS.
- [ ] **Step 2: Failing tests** in `test_labels.py`:
  - `split_label("retry [n < 3] / inc") == ("retry", "n < 3", "inc")`
  - `split_label("go [a/b > 1]") == ("go", "a/b > 1", None)`
  - `split_label("/ beep") == ("", None, "beep")`
  - parsing `[*] --> A\nA --> B\n` gives `transitions[0].auto is True` and `event == "tau"`
  - `blockers` gets one entry with the right line for each of: `[*] --> A : go`, an inner `[*] --> X : / a`, `A : entry / x`, `A : exit / x`, `A : do / x`, `state "A" as A : entry / x`, `A --> B : tau`, `e [a] [b]`, `e []`
  - `A : waiting for input` gives no blocker
- [ ] **Step 3:** Run: FAIL. Implement; move `_split_label` and `_GUARD_RE` into `labels.py` and split at the first `/` outside brackets. `_transition` records blockers rather than raising, so Lean and Website still accept these diagrams. `_Flattener._lower_transitions` passes `actions=(t.action,)` when set.
- [ ] **Step 4:** `python3 -m unittest diagram_agent.lean.test_labels diagram_agent.lean.test_unchanged` PASS, then the full suite. `wc -l diagram_agent/lean/*.py`: all ≤ 300.

### Task 2: Reading and tables

**Files:** Create `diagram_agent/codegen/__init__.py`, `compute/{__init__,model,reading,rules}.py`, `tests/{__init__,samples,test_reading,test_rules,test_layers}.py`

**Interfaces:**
- Consumes: `parse_state_diagram` (for its errors), `parse_hierarchy`, `flatten._Flattener` (`enter_start`, `successors`, `name`, `trans`, `t.chain`), `mermaid_kind`, `mermaid_state_to_plantuml`, Task 1's fields.
- Produces: `reading.read(text: str) -> Reading` (raises `UnsupportedDiagram`); `rules.beats(p, q, arrows) -> bool`; `rules.select(cands, true: frozenset[int], arrows) -> Move | None | str`; `rules.build_tables(reading) -> Tables`; `samples.SAMPLES: dict[str, str]`.

**Algorithm** (not determined by the signatures):
- Flat states: breadth-first from `enter_start(initial)`, following `successors(k, event)` for every event; then seed diagram states never reached, as `flatten()` does. Name them with `f.name(k)`, de-duplicated with a numeric suffix. Refuse above 256.
- Each `(nxt, fired)` pick is one `Candidate`; actions are the fired arrows' actions in line order. Event `"tau"` picks go to `auto`.
- `beats(p, q)`: `p.fired != q.fired` and every arrow `b` in `q.fired` has some arrow `a` in `p.fired` where `a == b`, or a source of `a` is strictly inside a source of `b`, or they have the same sources and `a` is conditional and `b` is not.
- `select`: enabled = candidates whose `needs` are all true; winners = enabled that no enabled candidate beats. None: stay. All same (dst, actions): that move. Otherwise `ERROR`.
- `build_tables`: `conds` = sorted union of the candidates' needs; one `select` per mask. For `must_move` states (a choice is active) *stay* becomes `ERROR`.

- [ ] **Step 1: Failing tests.** `samples.py` holds one diagram per spec table row: plain; no arrow for event; condition; two conditions; conditional + plain; action; auto chain; composite; inner+outer both plain; inner+outer both conditional; concurrent; choice; fork/join; final; Mermaid; one state with no arrows.
  - `test_rules.py` asserts on `select` outcomes, e.g. inner and outer both conditional, both true → the inner target; only outer true → the outer target; sibling conditions both true → `ERROR`; neither → `None`; conditional+plain → conditional when true, plain when false; concurrent two-region event → one move to the combined state with both actions in line order.
  - `test_reading.py`: each spec refusal raises `UnsupportedDiagram` with the right `.line`: two plain arrows same event; plain auto arrow beside event arrows; plain auto ring; each Task 1 blocker; action on a fork or join arrow; a control character in a name; 11 conditions on one state and event.
  - `test_layers.py`: copy the approach of `engine/tests/test_layers.py` for `codegen/compute`.
- [ ] **Step 2:** Run: FAIL (no module). **Step 3:** Implement. **Step 4:** Run: PASS.

### Task 3: Cases and the Python writer

**Files:** Create `compute/{cases,protocol,emit_python}.py`, `tests/{test_cases,test_emit_python}.py`

**Interfaces:**
- Produces: `cases.run_step(reading, tables, state: int, event: int, true: frozenset[int]) -> Move | None`; `cases.build_cases(reading, tables, cap: int = 20000) -> list[Case] | None`; `protocol.case_lines(cases) -> str`; `protocol.expected_lines(cases) -> list[str]`; `protocol.name_lines(reading) -> list[str]`; `emit_python.emit(reading, tables) -> str`.
- A step's conditions are those of its (state, event) table plus every automatic table reachable from its outcomes; one case per yes/no mix; the start case first.

- [ ] **Step 1: Failing tests.** Ignored event → `Move(same_state, ())`; auto chain rests at the end with actions in order; auto loop behind a condition → `want is None`; one-state machine → exactly one case; a diagram whose cases exceed `cap=4` → `None`. For `emit_python`: run the emitted file with `--check` and `--names` for every sample and compare with `protocol`. Add samples `keywords` (states `class`, `Class`, `func`, `end`, `esac`; events `if`, `fi`) and `hostile` (names, title, event, condition and action containing `"`, `'`, `$(touch PWNED)`, backticks, trailing `\`, U+2028, `é`), asserting no `PWNED` file appears.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. The writer emits `ascii()` literals and integer tables. **Step 4:** PASS.

### Task 4: Runner, route, and `generate_code`

**Files:** Create `codegen/data/{__init__,run}.py`, `tests/{test_run,conformance}.py`; Modify `codegen/__init__.py`, `diagram_agent/server.py`, `diagram_agent/test_server_routes.py`, `docker/nginx.conf.template`

**Interfaces:**
- Produces: `data.run.verify(language: str, code: str, reading: Reading, cases: list[Case] | None) -> RunResult`; `codegen.generate_code(source: str, language: str, lean_url: str) -> dict` (the `/api/code` reply; until Task 6, `lean` is `{"status": "not_confirmed", "detail": "Lean confirmation is not built yet"}`); `conformance.Conformance`, a `unittest.TestCase` mixin with a `language` attribute that runs every sample through `emit` + `verify`, expects `checked`, and drives interactive mode (known event, unknown event, a `y` answer).
- Filename: title as `[a-z0-9_]` slug, else `state_machine`, plus `.py .cpp .rs .go .sh`.

- [ ] **Step 1: Failing tests.** `verify` returns: `checked` with `matched == total` for good Python; `failed` when one table entry in the code is altered (detail shows the case with names, expected and got); `not_checked` for `cases=None` (detail mentions 20,000); `not_checked` when the tool is absent (patch lookup) and when `--version` fails (point at a script that exits 1); `not_checked` on run timeout. Route tests: 400 for missing `source`, unknown `language`, and a refused diagram (message includes the line); 200 shape as in Shared decisions.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. Work in a `TemporaryDirectory`; compare `--names` then `--check`. Environment holds only `PATH`, `HOME`, `TMPDIR`, `LANG=C.UTF-8`, `GOCACHE` and `GOPATH` (under `~/.cofidiagrams/`), `GOTOOLCHAIN=local`. Probe `--version` first. Compile limit 60 s, run limit 60 s, output cap 2 MB. Python runs with `sys.executable -I`; Bash with `/bin/bash`. In `nginx.conf.template` add `location = /api/code` with `proxy_read_timeout 300s`, like `/api/lean/fix`.
- [ ] **Step 4:** PASS, full suite, `wc -l diagram_agent/server.py` ≤ 300.

### Task 5: Code tab, Diagram → code

**Files:** Create `web-react/src/components/DiagramToCode.jsx`, `web-react/src/lib/data/codeGen.js`, `web-react/src/lib/compute/codeStatus.js`, `web-react/test/codeFromDiagram.mjs`; Modify `CodeView.jsx`, `App.jsx` (pass `diagram={text}`), `lib/data/agentClient.js`, `package.json` (`test:code-from-diagram`)

**Interfaces:**
- `agentClient.codeFromState(source, language, signal)` → POST `/api/code`
- `codeGen.codeFromDiagram(text, language, signal)`: first block via `extractBlocks`, refuses unless `leanKind(...) === 'state'`, validates the reply fields, throws with a status-bar message
- `codeStatus.codeStatus(reply) -> { text, kind, canSave }`

| check | lean | kind | text starts | canSave |
|---|---|---|---|---|
| checked | confirmed | ok | `Checked: 12 of 12 cases match the app's reading of the diagram. Lean confirmed the expected answers.` | yes |
| checked | not_confirmed | warn | `Checked: 12 of 12 … Lean did not confirm: <detail>` | yes |
| not_checked | any but disagrees | warn | `Not checked: <detail>` | yes |
| failed | any | error | `Failed: <detail>` | no |
| any | disagrees | error | `Failed: Lean disagrees: <detail>` | no |

- [ ] **Step 1: Failing test** `codeFromDiagram.mjs` (style of `siteSave.mjs`): one assertion per table row; a sequence diagram and plain Markdown are refused without calling `fetch`; a reply missing `check` throws.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. A `Code → diagram | Diagram → code` switch in `CodeView`; both sides stay mounted. The diagram box starts from `diagram` and has "Use editor's diagram". Language select, Generate (disabled while busy, with Stop), Copy, Save (`saveTextAs(code, base, ext)`, disabled when `!canSave`), warnings listed, status in the existing `.statusbar` (it already draws ✓ ▲ ✕). No new colours.
- [ ] **Step 4:** `npm run -s test:code-from-diagram && npm run -s test:lib-layers && npm run build` PASS.

### Task 6: Lean confirms the expected answers

**Files:** Create `codegen/compute/lean_proof.py`, `codegen/data/confirm.py`, `tests/test_lean_proof.py`; Modify `codegen/__init__.py`

**Interfaces:** `lean_proof.lean_source(reading: Reading, cases: list[Case]) -> str`; `data.confirm.confirm(reading, cases, lean_url) -> Confirmation`, using `check_lean(source, lean_url, timeout=150)`.

Write the Lean `select` and `step` from the spec's behaviour table and "Behaviour of `step`" above, **not** by translating `rules.py`: a copy of one reading proves nothing. Only integers go into the file, never diagram text.

Layout (measured: 20,000 cases, 250 states, about 15 s): one `def` of candidates per state, selected by a balanced `if s < m` tree — a single large `match` fails to compile. `settle` recurses on a fuel counter. Cases in lists of 100, each with `theorem ok<n> : … = true := by decide +kernel`.

- [ ] **Step 1: Failing tests** against the checker at `LEAN_URL` (skip only with `SKIP_LEAN=1`, printing a warning, as `test_lean_compiles.py` does): every sample → `confirmed`; one `want` flipped → `disagrees`; for inner+outer both conditional, a case claiming the outer target → `disagrees`. Without a checker: unreachable URL → `not_confirmed`; `timed_out` reply → `not_confirmed`; a non-`decide` compile error → `not_confirmed`; `cases=None` → `not_confirmed`; source over 1,000,000 bytes → `not_confirmed`.
- [ ] **Step 2:** FAIL. Start the checker: `docker compose -f docker-compose.yml -f docker-compose.lean-host.yml --profile lean up -d --wait lean`.
- [ ] **Step 3:** Implement. `disagrees` only when a theorem fails because `decide` found it false; copy that message's wording from a real run.
- [ ] **Step 4:** PASS without `SKIP_LEAN`. Time a generated 250-state, near-20,000-case diagram end to end; it must finish under the checker's 120 s.

### Tasks 7-10: Bash, Go, Rust, C++ writers (one task each, in this order)

**Files (each):** Create `compute/emit_<id>.py`, `tests/test_emit_<id>.py`; Modify `codegen/__init__.py` (register), `data/run.py` if the toolchain needs it

**Interfaces:** Consumes `Reading`, `Tables`, `conformance.Conformance`. Produces `emit_<id>.emit(reading, tables) -> str`.

| id | build and run | strings |
|---|---|---|
| bash | `/bin/bash prog.sh` | `$'…'` with every byte as `\xHH` |
| go | `go build -o prog main.go` | `\xHH` per UTF-8 byte |
| rust | `rustc --edition 2021 -o prog main.rs` | `\u{…}` per non-alphanumeric char |
| cpp | `g++ -std=c++17 -o prog main.cpp` | three-digit octal per UTF-8 byte |

- [ ] **Step 1:** `class TestEmit<Id>(Conformance, unittest.TestCase): language = "<id>"`, plus the `PWNED` assertion on `hostile`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. Watch the one-state, no-arrow sample (empty tables and arrays). **Step 4:** PASS under the runner's reduced environment; if a toolchain needs another variable (rustup may need `RUSTUP_HOME`), add that one only.
- [ ] For bash only: also run the whole sample set within the 60 s limit and report the time.

### Task 11: Drive it, and document

**Files:** Modify `README.md`, `.claude/skills/verify/SKILL.md`

- [ ] **Step 1:** Per the verify skill, start the app and the Lean container. Seed a state diagram, Code tab, Diagram → code, generate in each language: status shows ✓ and "Lean confirmed". Screenshot and look.
- [ ] **Step 2:** Stop the Lean container, generate: ▲ "Lean did not confirm", Save still enabled. A refused diagram: error with line number.
- [ ] **Step 3:** In the Docker stack: Python and Bash checked; C++, Rust, Go "Not checked".
- [ ] **Step 4:** Add a short README section and the drive script to the verify skill. Run the full Python suite and every touched `npm run test:*`. Report results as they are.
