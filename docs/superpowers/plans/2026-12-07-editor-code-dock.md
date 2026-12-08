# Editor code dock Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Under the Editor, a state diagram gets a ready check with Fix, Try it, and Get code; the Diagram → code screen goes away.

**Architecture:** The bridge gains two cheap requests, *check* and *step*, built on the generator's own `read` / `build_tables` / step walker. The web app keeps dock state in `App` (so it survives tab switches) and shows it in a bar under the Editor. Tasks 1–5 are usable on their own; 6–8 add Try it.

**Tech Stack:** Python stdlib bridge (`unittest`), React/Vite, Playwright with installed Chrome.

**Spec:** `docs/superpowers/specs/2026-12-07-editor-code-dock-design.md`

## Global Constraints

- **Do not commit, branch or push.** The owner says when to commit. No commit steps below.
- Files stay at or under 300 lines. `App.jsx` and `server.py` are at 294, `styles.css` at 438: new styles go in `web-react/src/codeDock.css`.
- Every `except` / `catch` logs. Every request body and every bridge reply is validated.
- Colours come from `web-react/src/theme.css` tokens (both themes). Never red against green; status is colour **and** shape (✓ ▲ ✕).
- The request carries the diagram, never code. Only code this generator wrote is ever run. *check* and *step* run nothing and take no `SLOTS` permit.
- `codegen/compute/` imports no files, processes or network (`test_layers.py`). `src/lib/compute` imports no `data/` or `ui/` (`test:lib-layers`).
- Python tests: `PYTHONDONTWRITEBYTECODE=1 RENDER_CONTRACT_SERVER=http://127.0.0.1:8079 SKIP_LEAN=1 python3 -m unittest discover -s diagram_agent -t .` (now 411 OK, 19 skipped).
- Restart after bridge changes: `scripts/stop.sh && OPEN_BROWSER=0 scripts/airgap-dev.sh`.

## Review Focus

1. Typing faster than the check answers: a verdict for an older text is never shown (Task 3).
2. Editing while code is being generated: the result is marked out of date, not shown as current (Task 4).
3. Bridge stopped or restarting: "▲ Can't check the diagram" with the reason, and it recovers on the next edit (Task 3).
4. A Markdown document with several diagrams: Fix changes only the first; if that block appears twice it says so and changes nothing (Task 3).
5. A Try it reply arriving after the diagram changed is dropped and Try it starts again (Task 8).

---

### Task 1: *check* in the bridge

**Files:**
- Create: `diagram_agent/codegen/compute/verdict.py`, `diagram_agent/code_routes.py`, `diagram_agent/codegen/tests/test_verdict.py`
- Modify: `diagram_agent/codegen/__init__.py`, `diagram_agent/server.py`, `diagram_agent/test_server_routes.py`

**Interfaces:**
- Produces: `verdict.check_diagram(source: str) -> dict` with exactly
  `{"ready": bool, "problem": {"line": int, "message": str} | None, "warnings": [str], "waits_in": [str], "events": [str], "fixed": str | None}`; re-exported from `diagram_agent.codegen`.
- Produces: `code_routes.ROUTES = ("/api/code", "/api/code/check")`, `code_routes.problem(route, body) -> str | None`, `code_routes.handle(route, body, lean_url, should_stop) -> tuple[int, dict]`. `_code` and the `/api/code` body check move out of `server.py` into it.

Rules: `problem.message` is `str(UnsupportedDiagram)`. `waits_in` lists, in state order, states reachable from the start (through `tables`) that have a move for some event and are not left unconditionally by an automatic table. `fixed` is `name_unlabeled(source)[0]` only when `ready` is false, names were added **and** that text reads without refusal; otherwise `None`.

- [ ] **Step 1: Write the failing tests** (`test_verdict.py`)
  - `test_ready_matches_generation`: for every `SAMPLES` entry and each of `"[*] --> A\nA --> B : go\nA --> C : go"`, `"not a diagram"`, `""`: `check_diagram(t)["ready"]` is `True` exactly when `read(t)` followed by `build_tables` does not raise.
  - Fixture `MAINLOOP`: `@startuml` / `top to bottom direction` / `[*] --> Booting` / blank / `Booting --> MainLoop` / `MainLoop --> Idle` / `Idle --> Capturing` / `Capturing --> MainLoop` / `MainLoop --> Streaming` / `Streaming --> MainLoop` / `MainLoop --> Error` / `Error --> MainLoop` / `MainLoop --> Rebooting` / `Rebooting --> Booting` / `@enduml`. Named: `: toIdle`, `: toStreaming`, `: toError`, `: toRebooting`. The browser tests use it too.
  - `test_booting_diagram`: the MainLoop diagram with its four arrows named gives `ready`, `waits_in == ["MainLoop"]`, `events == ["toIdle","toStreaming","toError","toRebooting"]`.
  - `test_fix_offered_only_when_it_works`: the same diagram unnamed gives `ready False`, `"lines 6, 9, 11, 13"` in the message and a `fixed` that is ready; two `go` arrows from one state gives `fixed None`.
  - In `test_server_routes.py`: `/api/code/check` returns 200 for a refused diagram (the refusal is in the body), 400 without `source`, and answers while both `SLOTS` are held.
- [ ] **Step 2:** Run `... unittest diagram_agent.codegen.tests.test_verdict diagram_agent.test_server_routes` — FAIL (no module / 404).
- [ ] **Step 3: Implement** the two modules; `server.py` dispatches any `code_routes.ROUTES` to `self._send(*code_routes.handle(...))` and must end shorter than it started.
- [ ] **Step 4:** Run the full Python suite — all OK, existing `/api/code` tests unchanged.

### Task 2: Move the Editor view out of `App.jsx`

**Files:** Create `web-react/src/components/EditorView.jsx`; modify `web-react/src/App.jsx`.

**Interfaces:** `EditorView` renders what `App` renders for `view === 'editor'` today (`EditorBar`, `SwarmLog`, the split with its preview choices, `footer.editor-status`), taking the same values as props. No behaviour change.

- [ ] **Step 1:** Run `npm run smoke && npm run test:preview && npm run test:lean-editor && npm run test:html-page` — record that they pass.
- [ ] **Step 2:** Move the JSX and the lazy `MermaidView` import.
- [ ] **Step 3:** Run the same four, and `npm run build` — pass; `wc -l src/App.jsx` ≤ 260.

### Task 3: The bar: ready check and Fix

**Files:**
- Create: `web-react/src/lib/compute/dock.js`, `web-react/src/hooks/useDiagramCheck.js`, `web-react/src/hooks/useCodeDock.js`, `web-react/src/components/CodeDock.jsx`, `web-react/src/codeDock.css`, `web-react/test/dock.mjs`, `web-react/test/codeDock.mjs`
- Modify: `agentClient.js`, `lib/data/codeGen.js`, `App.jsx`, `EditorView.jsx`, `main.jsx`, `package.json` (`"test:dock": "node test/dock.mjs"`)

**Interfaces:**
- `dock.js`: `dockBlock(text) -> {code, lang} | null` (first block, only when `leanKind` says `state`; no exceptions) — the place a later diagram type plugs in. `checkLine(verdict) -> {kind: 'ok'|'warn', text}`.
- `agentClient.checkState(source, signal)`; `codeGen.checkDiagram(code, signal)` validates the six fields and throws "The bridge sent an unexpected reply: is it up to date?".
- `useDiagramCheck(block) -> {verdict, failure}`: 500 ms after the text settles, aborting the previous request; `verdict` is `null` unless it is for the current `block.code`.
- `useCodeDock({text, setText, setStatus}) -> dock`, called in `App`. `dock.fix()` uses `replaceBlock(text, block.code, verdict.fixed)` from `leanFixes.js` and shows its `problem` if any.
- `<CodeDock dock={dock} />`: nothing when `dock.block` is null; root `.code-dock`, verdict line `.dock-check[data-kind]`.

Line texts: ready `✓ Ready · the program waits only in: MainLoop` (with no waiting state: `✓ Ready · the program never waits for an event`); refused `▲ Not ready  <message>` plus a **Fix** button when `fixed`; failure `▲ Can't check the diagram: <reason>`. Warnings are listed under a ready line.

- [ ] **Step 1: Write the failing tests**
  - `dock.mjs`: `dockBlock` is non-null for PlantUML and Mermaid state diagrams, null for sequence, class, prose and empty text; `checkLine` gives the three texts above.
  - `codeDock.mjs` (same harness as `diagramToCode.mjs`): the bar is absent on a sequence diagram; the unnamed MainLoop diagram shows `Not ready` with `lines 6, 9, 11, 13`; Fix leaves the editor containing `MainLoop --> Idle : toIdle` and the bar says `waits only in: MainLoop`; delay the first `/api/code/check` by 2 s, type a second diagram, and only the second verdict ever shows; abort the route and the bar says `Can't check`, then an edit recovers; in Markdown with two diagrams Fix changes only the first, and with the same block twice changes nothing and says so.
- [ ] **Step 2:** Run `npm run test:dock && node test/codeDock.mjs` — FAIL.
- [ ] **Step 3: Implement.** Dock goes between the split and `footer.editor-status`.
- [ ] **Step 4:** Both pass, plus `npm run test:lib-layers`, `npm run build`.

### Task 4: Get code, Save, View, Copy

**Files:**
- Create: `web-react/src/hooks/useGetCode.js`, `web-react/src/components/CodeViewPane.jsx`
- Modify: `useCodeDock.js`, `CodeDock.jsx`, `EditorView.jsx`, `CodeEditor.jsx` (add `readOnly`), `codeDock.css`, `lib/compute/codeStatus.js` (stale text: "…since this code was written: Get code again."), `test/codeFromDiagram.mjs`, `test/codeDock.mjs`

**Interfaces:**
- `useGetCode(block) -> {language, pick, run, stop, busy, seconds, reply, status}`; `status` is `codeStatus(reply, {stale})`. `pick(language)` regenerates only if code already exists. A newer run aborts the older and ignores its result.
- Buttons: **Get code** (disabled unless the verdict is ready), **Stop** while busy, **Save** (`status.canSave`), **View**, **Copy**. Progress: `<progress aria-label="Generating code">` and `Generating… N s`.
- `CodeViewPane` replaces the preview while `dock.viewing`, with **Back to diagram**.

- [ ] **Step 1: Add the failing browser checks**, ported from `diagramToCode.mjs`: Get code ends `Lean confirmed` for `python`, then each of `cpp`, `rust`, `go`, `bash` on picking it; progress shows then goes; Stop says Cancelled; Save downloads `door.sh` whose first line is the bash shebang; View shows the code and cannot be typed into; the code survives a visit to Graph and back; editing during a delayed generation ends with `Get code again`; a failed check (routed reply) disables Save; a 429 shows the bridge's message; Get code is disabled when not ready.
- [ ] **Step 2:** Run — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `node test/codeDock.mjs && npm run test:code-from-diagram` pass, with the Lean checker up.

### Task 5: Remove the old screen

**Files:** Delete `components/DiagramToCode.jsx`, `hooks/useCodeRequest.js`, `test/diagramToCode.mjs`; modify `CodeView.jsx` (no direction switch), `EditorBar.jsx` (no → Code), `App.jsx` (Code view mounted only when shown, as before 829ea38), `styles.css` (drop `.code-side`, `.code-progress`, `.code-refused` if unused), `README.md`, `.claude/skills/verify/SKILL.md` (run `codeDock.mjs`).

- [ ] **Step 1:** Check every assertion in `diagramToCode.mjs` has a counterpart in `codeDock.mjs` or is about the removed screen; list any gap and close it first.
- [ ] **Step 2:** Add to `codeDock.mjs`: no `→ Code` button; the Code tab shows **Generate ✦** for Code → diagram and no `Diagram → code`. Run — FAIL.
- [ ] **Step 3:** Remove, then `grep -rn "DiagramToCode\|useCodeRequest\|onToCode\|Diagram → code" web-react/src README.md .claude` shows nothing stale.
- [ ] **Step 4:** Every `test:*` script, `smoke`, `codeDock.mjs`, `npm run build` — pass.

**Checkpoint: step 1 of the design is usable here. Tell the owner before going on.**

### Task 6: The step walker reports the way

**Files:** Modify `codegen/compute/cases.py`, `codegen/compute/model.py`, `codegen/compute/reading.py`; test `codegen/tests/test_cases.py`, `test_reading.py`.

**Interfaces:**
- `model.Walk(path: tuple[int, ...], actions: tuple[int, ...], need: int | None = None, error: bool = False)`.
- `cases.walk_step(r, tables, state: int, event: int, answers: Mapping[int, bool]) -> Walk`. `path` holds each state entered, the last being where it rests; an ignored event gives `(state,)`; the start (`state -1`) begins at `r.initial`. A table with an unanswered condition returns `need` (first in `table.conds` order). `run_step` becomes a wrapper over it, same signature and results.
- `Reading.active: tuple[tuple[str, ...], ...]` — per program state, the drawn states that are its leaves (names from the diagram, no pseudo-states; `()` for the end).

- [ ] **Step 1: Failing tests:** MainLoop `toStreaming` gives path names `["Streaming", "MainLoop"]`; `condition` sample with no answers gives `need` for `ready`, with `{0: False}` stays; `active` for `concurrent` start is `("A", "X")`, for `composite` after `start` is `("Running",)`.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** Full Python suite OK (every existing case answer unchanged).

### Task 7: *step* in the bridge

**Files:** Modify `codegen/compute/verdict.py`, `code_routes.py`, `codegen/tests/test_verdict.py`, `test_server_routes.py`.

**Interfaces:**
- Route `/api/code/step`, body `{"source": str, "state": str | null, "event": str | null, "answers": {condition: bool}}` (`state` and `event` both null = start).
- `verdict.step_diagram(source, state, event, answers) -> dict`, one of
  `{"need": str}`, `{"stuck": str}`, or `{"path": [str], "actions": [str], "state": str, "active": [str], "events": [str]}`. `events` are those whose table at `state` has some outcome. Unknown names raise `ValueError` (400); a refused diagram raises `UnsupportedDiagram` (400).

- [ ] **Step 1: Failing tests:** `test_every_case_agrees`: for every ready `SAMPLES` entry and every `Case` from `build_cases`, `step_diagram` with that state, event and all conditions answered gives `want`'s state and actions, or `stuck` when `want` is None. Route: 400 for a missing `source`, an unknown event, a non-boolean answer.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** Full suite OK.

### Task 8: Try it, and the lit state

**Files:**
- Create: `web-react/src/lib/compute/highlight.js`, `web-react/src/hooks/useTryIt.js`, `web-react/src/components/TryIt.jsx`
- Modify: `agentClient.js`, `codeGen.js`, `useCodeDock.js`, `CodeDock.jsx`, `codeDock.css`, `theme.css` (`--color-here`, both themes), `test/dock.mjs`, `test/codeDock.mjs`, `README.md`

**Interfaces:**
- `highlightCss(names: string[]) -> string`: for each name, rules for `.preview-img g.entity[data-qualified-name="N"] > rect` and `[data-qualified-name$=".N"] > rect`, with `"` and `\` escaped; `stroke: var(--color-here) !important; stroke-width: 4px !important; stroke-dasharray: 8 3 !important`. `[]` gives `''`. Rendered as a `<style>` element; the drawing is never edited.
- `useTryIt(block, ready) -> {state, active, events, trail, actions, asking, send(event), answer(bool), restart()}`; starts on its own when ready, restarts when `block.code` changes, drops replies for an older text.
- UI: `▶ <state>`, one button per event, **↺**, the trail `toStreaming → Streaming → MainLoop`, `did: a, b` for actions, `<condition>? [Yes] [No]`, `▲ <stuck message>`.

- [ ] **Step 1: Failing tests:** `dock.mjs`: escaping of `wifi "x"`, no rules for `[]`, both selectors present. `codeDock.mjs`: MainLoop diagram starts at `▶ MainLoop` with four buttons; `toStreaming` shows `toStreaming → Streaming → MainLoop`; with `Streaming --> MainLoop : streamEnded` it stays `▶ Streaming` and the `Streaming` rect's computed `stroke-width` is `4px` while `MainLoop`'s is not; a condition is asked and `No` stays put; a Mermaid diagram shows the text and no error; edit during a delayed step and Try it is back at the start.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** All `test:*`, `codeDock.mjs`, build, Python suite pass.
- [ ] **Step 5:** Screenshot the bar in both themes and a lit composite state, and look at them.

## One difference from the design

The design says the current state is marked in the drawing by a thick outline and ▶. A stylesheet cannot add a ▶ inside the drawing, so the drawing gets a thick **dashed** outline (a shape cue, not only colour) and ▶ sits beside the state's name in the bar.
