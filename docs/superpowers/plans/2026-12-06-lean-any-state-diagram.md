# Lean Export for Any State Diagram — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Composite, concurrent, choice/fork/join state diagrams (PlantUML and Mermaid) export to Lean and prove; Check with Lean works from the host editor (:5180).

**Architecture:** `parse_state.py` keeps filling today's flat `StateMachine` and additionally records a `Hierarchy` (parents, regions, region starts/finals, fork/join). Flat diagrams return exactly as today. Otherwise new `flatten.py` lowers the machine to flat *configurations* (sets of active leaves) with UML semantics, so the emitter, properties, witnesses and fixes run unchanged on the result.

**Tech Stack:** Python 3 stdlib (`unittest`), Lean 4 core (`~/.elan/bin/lean`), Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-06-lean-any-state-diagram-design.md`

## Global Constraints

- Files ≤ 300 LOC (global CLAUDE.md); every `except` logs; no silent drops — unsupported input raises `UnsupportedDiagram(line, reason)`.
- Flat diagrams: byte-identical Lean output (`fixtures/esp32.lean` must still match).
- History `[H]`/`[H*]` stays rejected with its line.
- Product-state cap: **256** flattened states → `UnsupportedDiagram`.
- Flattened names: path joined by `_` (`Active_Running`, concurrent `On_A_X`, region final leaf renders `end`); display label joins with ` / ` and regions with ` | `.
- Every flattened transition keeps the source line of the diagram transition it came from (join: smallest line).
- Do **not** commit (user rule: commit only when asked). No new branches/PRs.
- Run tests from repo root: `RENDER_CONTRACT_SERVER=http://localhost:8088/plantuml python3 -m unittest discover -s diagram_agent -t . -p 'test_*.py'` (baseline: 178 tests, all pass with that env).

**Deviation from spec (flag to user):** PlantUML itself rejects unquoted hyphenated names (`[*] --> idle-state` → render 400), so instead of accepting them the parser gives a targeted error suggesting `"idle-state"` or `idle_state`. `<<start>>`/`<<end>>` and other stereotypes (entryPoint, exitPoint…) stay loud rejections (YAGNI). Inner `X --> [*]` becomes an explicit region-final leaf (`…_end`) rather than "completion fires from X": this also covers labeled inner finals and "all regions done" for concurrency.

## Review Focus

1. Transition from an outer state straight into an inner state (`Idle --> Running` where `Running` is in `Active`) — must enter `Active` with `Running`, other regions at their `[*]` start.
2. Inner and outer transitions on the same event — inner wins (no spurious nondeterminism warning).
3. Composite entered without a target and with no `[*]` in a region — loud error naming the composite's line, not a crash.
4. `lean-goal` / `' property:` naming an inner leaf (`Running`) must resolve; naming a composite must error listing its flat states.
5. A suggested fix on a hierarchical diagram must write diagram names (`Running`), never flat names (`Active_Running`), and must not offer arrows for product states.

---

### Task 1: Record the hierarchy in the parser

**Files:**
- Modify: `diagram_agent/lean/model.py` (add `Hierarchy`; add `origin`, `members` to `StateMachine`)
- Modify: `diagram_agent/lean/parse_state.py`
- Test: `diagram_agent/lean/test_parse_state.py` (replace the composite/concurrent/choice rejection tests), new `diagram_agent/lean/test_hierarchy.py`

**Interfaces:**
- Produces (`model.py`):
  ```python
  @dataclass
  class Hierarchy:
      parent: dict[str, tuple[str, int]] = field(default_factory=dict)  # state -> (composite, region idx)
      composites: dict[str, int] = field(default_factory=dict)          # composite -> line of `state X {`
      regions: dict[str, int] = field(default_factory=dict)             # composite -> region count (≥1)
      initials: dict[tuple[str, int], tuple[str, int]] = field(default_factory=dict)  # (C, r) -> (state, line)
      final_scope: dict[int, tuple[str, int]] = field(default_factory=dict)  # transition line -> (C, r) of its inner [*]
      pseudo: dict[str, str] = field(default_factory=dict)              # state -> 'choice' | 'fork' | 'join'
      def is_flat(self) -> bool: ...  # no composites and no fork/join (choice alone is flat)
  ```
  `StateMachine` gains `origin: dict[str, str]` (flat name -> diagram state name) and `members: dict[str, list[str]]` (diagram state/composite name -> flat names where it is active), both default empty, and `goal_line: int = 0`.
- Produces (`parse_state.py`): `parse_hierarchy(text) -> tuple[StateMachine, Hierarchy]`; `parse_state_diagram(text) -> StateMachine` keeps its signature and returns `flatten(m, h)` when `not h.is_flat()` (import from Task 2; until then raise `UnsupportedDiagram(0, "hierarchical")` behind the same branch so this task is testable alone).

- [ ] **Step 1: Write failing tests** in `test_hierarchy.py`:
  - `test_composite_records_parent_and_initial`: `"[*] --> Idle\nstate Active {\n[*] --> Running\nRunning --> Paused : pause\n}\nIdle --> Active : start"` → `h.composites == {"Active": 2}`, `h.parent["Running"] == ("Active", 0)`, `h.initials[("Active", 0)] == ("Running", 3)`, `m.initial == "Idle"`, `"Running" not in m.finals`.
  - `test_concurrent_regions_counted`: `state On {` with `[*] --> A`, `--`, `[*] --> X`, `}` → `h.regions["On"] == 2`, `h.parent["X"] == ("On", 1)`.
  - `test_inner_final_scoped`: inner `Paused --> [*]` on line 5 → `h.final_scope[5] == ("Active", 0)` and `m.finals == []`.
  - `test_pseudo_kinds`: `state c <<choice>>`, `state f <<fork>>`, `state j <<join>>` → `h.pseudo == {"c": "choice", "f": "fork", "j": "join"}`; a choice-only diagram has `h.is_flat()` True.
  - `test_concurrency_outside_composite_rejected`: `"[*] --> A\n--"` → `UnsupportedDiagram` line 2, reason contains `"enclosing composite"`.
  - `test_unbalanced_braces`: `"}"` alone → line 1 error; unclosed `state A {` → error naming line of `state A {`.
  - `test_history_still_rejected`, `test_other_stereotype_rejected` (`<<entryPoint>>` → line, reason contains `entryPoint`).
  - `test_hyphen_name_hint`: `"[*] --> idle-state"` → reason contains `'"idle-state"'` and `idle_state`.
  - `test_mermaid_braces_pass_through` in `test_mermaid_state.py`: `mermaid_state_to_plantuml` of a nested Mermaid diagram keeps `state On {` / `}` / `--` lines at the same line numbers.
  In `test_parse_state.py` delete `test_composite_state`, `test_concurrent_region`, `test_choice_stereotype` (now supported) — keep the history test.

- [ ] **Step 2: Run** `python3 -m unittest diagram_agent.lean.test_hierarchy -v` → FAIL (`ImportError: Hierarchy`).

- [ ] **Step 3: Implement.** Parser keeps a scope stack `[(composite, region)]`. `state X {` / `state "L" as X {` pushes (records `composites`, `regions[X]=1`, parent of X = current scope); `}` pops; `--`/`||` inside a scope bumps `regions[C]` and the current region index. A state's parent is the scope where it is **first mentioned**. `[*] --> X` inside a scope sets `initials[(C,r)]` (second one in the same region → error) instead of `m.initial`; `X --> [*]` inside a scope stays a `FINAL` transition in `m.transitions` but records `final_scope[line]` and does **not** append to `m.finals`. Stereotypes `choice|fork|join` set `pseudo`; any other stereotype raises. Hyphen hint: when a line fails to parse and matches `[\w.]+-[\w.-]+`, raise with the quoting suggestion. Top-level behaviour and all existing ordering is unchanged.

- [ ] **Step 4: Run** the new tests + `python3 -m unittest diagram_agent.lean.test_parse_state diagram_agent.lean.test_emit_lean diagram_agent.lean.test_lean_compiles -v` → PASS (flat output unchanged, fixture still matches).

### Task 2: Flatten to configurations

**Files:**
- Create: `diagram_agent/lean/flatten.py`
- Test: `diagram_agent/lean/test_flatten.py`

**Interfaces:**
- Consumes: `StateMachine`, `Hierarchy`, `Transition`, `FINAL`, `UnsupportedDiagram` from `model.py`.
- Produces: `flatten(m: StateMachine, h: Hierarchy, cap: int = 256) -> StateMachine` (new machine; copies `title`, `goal`, `goal_line`, `property_lines`, `warnings`; fills `states`, `labels`, `events`, `transitions`, `initial`, `finals`, `origin`, `members`). `parse_state_diagram` calls it (replace Task 1's placeholder).

Algorithm (not determined by the signature):
- A *configuration* is a frozenset of active leaves. Leaves: simple states, choice states, and one synthetic region-final leaf per `(C, r)` that has an inner `--> [*]` (rendered `end`). Fork/join are never leaves.
- `enter(node, forced)`: leaf → `{node}`; composite → union over regions of entering the child that contains a forced node, else the region's `[*]` start (`initials`); missing start → `UnsupportedDiagram(composites[C], f"composite {C} region {r+1} has no [*] start …")`. Entering a target deep inside enters its top-level ancestor with `forced={target}`. Fork target = enter all fork successors at once.
- Enabled set for event `e` in config K: transitions whose `src` is active (leaf or ancestor) and `event == e`. Unlabeled (`tau`) transitions from a composite are *completion* transitions: enabled only when every region of it is on its `end` leaf. Join: transitions into a join node combine into one transition enabled when all its sources are active (its outgoing transitions give the targets; differing incoming events → `UnsupportedDiagram`).
- Priority: drop a candidate when another candidate's source is a proper descendant of its source.
- Scope of a transition = ancestor-or-self of `src` that is a direct child of the least common composite ancestor of `src` and `dst` (self-loop: `src`). Two candidates conflict when one scope is ancestor-or-self of the other. Each maximal conflict-free subset gives one successor: remove leaves under each scope, add `enter(child of LCA containing dst, forced={dst})`. Top-level `FINAL` dst → flat transition to `FINAL` (source config goes to `finals`). Guards joined `" ∧ "`; line = smallest.
- Configs explored by BFS from `enter(initial)` **plus** `enter(top-level ancestor, {s})` for every state `s` (so unreachable states still exist and the reachability property flags them), over all events in first-seen order. More than `cap` configs → `UnsupportedDiagram(line of first concurrent composite, "flattens to more than 256 states …")`.
- `origin[flat]` = the single non-`end` leaf when the config has no concurrency; `members[name]` = every flat config where that state/composite is active.

- [ ] **Step 1: Write failing tests** (`test_flatten.py`, via `parse_state_diagram`):
  - `test_composite_entry_and_exit`: Idle/Active{Running,Paused} → states `["Idle", "Active_Running", "Active_Paused"]` (BFS order), `("Idle","Active_Running","start")` and `("Active_Paused","Idle","stop")` both present (outer `stop` applies from every leaf), `labels["Active_Running"] == "Active / Running"`.
  - `test_inner_beats_outer`: inner `Running --> Paused : stop` and outer `Active --> Idle : stop` → from `Active_Running` only `Active_Paused` on `stop`; deterministic property holds.
  - `test_direct_entry_into_inner`: `Idle --> Paused : jump` → target `Active_Paused`.
  - `test_completion_transition`: inner `Paused --> [*]`, outer unlabeled `Active --> Done` → `Active_Paused --tau--> Active_end --tau--> Done`.
  - `test_concurrent_product`: On{A→B : go | X→Y : go} → state `On_A_X`, `On_A_X --go--> On_B_Y` (both regions move), `len(states)` counts every product.
  - `test_choice_is_transient_state`: choice `check` branches `[ok]`/`[fail]` → two `tau` transitions with guards `ok`, `fail`, marked nondeterministic by the existing property (no crash).
  - `test_fork_join`: fork into two regions then join → one transition enters both, one leaves when both done.
  - `test_cap`: 3 regions × 7 states each (343) → `UnsupportedDiagram` mentioning `256`.
  - `test_missing_region_start`: composite entered by name with no inner `[*]` → error at the composite's line.
  - `test_lines_preserved`: every flat transition's `line` is a transition line in the source.
  - `test_origin_members`: `origin["Active_Running"] == "Running"`, `members["Active"] == ["Active_Running", "Active_Paused"]`; product states have no `origin`.
- [ ] **Step 2: Run** `python3 -m unittest diagram_agent.lean.test_flatten -v` → FAIL (`ModuleNotFoundError: flatten`).
- [ ] **Step 3: Implement** `flatten.py` per the algorithm; wire into `parse_state_diagram`.
- [ ] **Step 4: Run** `python3 -m unittest diagram_agent.lean.test_flatten diagram_agent.lean.test_hierarchy diagram_agent.lean.test_parse_state -v` → PASS.

### Task 3: Names in goals, properties and fixes

**Files:**
- Modify: `diagram_agent/lean/user_props.py` (`_resolver`), `diagram_agent/lean/parse_state.py` (goal resolution), `diagram_agent/lean/fixes.py` (`_ref`, `_Builder.arrow`)
- Test: `diagram_agent/lean/test_user_props.py`, `diagram_agent/lean/test_fixes.py`

**Interfaces:**
- Consumes: `StateMachine.origin`, `StateMachine.members`, `goal_line` (Task 1/2).

- [ ] **Step 1: Write failing tests:**
  - `test_property_names_inner_leaf`: `' property: never Paused` on the Idle/Active diagram resolves to `Active_Paused` (holds/doesn't per diagram).
  - `test_property_names_composite_errors`: `' property: never Active` → `UnsupportedDiagram` at that line, message lists `Active_Running, Active_Paused`.
  - `test_goal_inner_leaf` (`' lean-goal: Running` → `m.goal == "Active_Running"`) and `test_goal_composite_errors` (error at the goal line listing flat names).
  - `test_fix_uses_diagram_names`: a hierarchical diagram with an unreachable inner leaf → every `Fix.diagram` line added contains `Running`/`Paused`, never `Active_`.
  - `test_no_arrow_fix_for_product_state`: concurrent diagram with a deadlocked product state → no fix whose diagram adds an arrow from `On_`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement:** resolver tries `m.states`, labels, then `m.members` (one flat → it; several → error listing them). Goal uses the same rule at `goal_line`. `_ref` maps through `m.origin`; `arrow()` returns without a fix when `m.origin` is non-empty and src/dst lacks an origin.
- [ ] **Step 4: Run** the full suite command (Global Constraints) → all PASS.

### Task 4: Real Lean proofs for each construct

**Files:**
- Modify: `diagram_agent/lean/test_lean_compiles.py` (add a hierarchical variants test)

- [ ] **Step 1: Add** `test_hierarchical_variants_compile`: for the composite, nested-composite, concurrent, choice, fork/join and Mermaid nested diagrams from Tasks 1–2, `state_to_lean(text).lean` compiles with `_compile` and prints no `error`.
- [ ] **Step 2: Run** `python3 -m unittest diagram_agent.lean.test_lean_compiles -v` → PASS (fix the flattener, not the test, on failure).

### Task 5: Check with Lean from the host editor

**Files:**
- Create: `docker-compose.lean-host.yml` (`services.lean.ports: ["127.0.0.1:8780:8780"]`, header comment: dev only, never with the air-gap overlay)
- Modify: `scripts/_docker-common.sh` (`compose_args server` → `-f docker-compose.yml --profile render-server`), `scripts/docker-up.sh` (`--lean` also adds `-f docker-compose.lean-host.yml`), `scripts/start.sh` (after the bridge step: probe `http://127.0.0.1:8780/health`; on failure `warn` "Check with Lean needs the checker: scripts/docker-up.sh --lean"), `scripts/README.md` (one line).

- [ ] **Step 1: Run** `bash -n` on the three scripts → no output.
- [ ] **Step 2: Run** `scripts/docker-up.sh server --lean` then `curl -s http://127.0.0.1:8780/health` → `{"ok": true, "lean": "Lean (version 4.36.0 …"}`.
- [ ] **Step 3: Run** `python3 -I <scratch>/lean/repro.py http://localhost:5180` and `… :8088` → every case `convert ok=True` and `check ok=True` except `hyphen_spaces_names` (expected: the quoting hint).
- [ ] **Step 4: Run** `WEB_URL=http://localhost:8088 python3 scripts/lean-smoke.py` → all ✅; full unittest suite → all PASS.
- [ ] **Step 5: UI check** (Playwright, :5180): paste the nested composite diagram, Lean ✦ → Lean output shown and Check with Lean reports proved.
