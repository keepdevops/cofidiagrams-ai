"""Emit core Lean 4 (no Mathlib) for a StateMachine plus its checked properties.

Layout: `inductive State`/`Event`, `init`, `step` (Option when deterministic, List
otherwise), `allStates`/`allEvents`, `isFinal`, then witnesses found in Python
(a path from `init` to each state, the reachable set, a path to the goal) and one
`theorem ... := by decide +kernel` per property that holds. Lean only *replays* the
witnesses, which stays fast for large machines; searching under `decide` does not.
Properties that fail are written as comments with the counterexample, so the file
always compiles.
"""
from __future__ import annotations

import re

from diagram_agent.lean.model import FINAL, StateMachine
from diagram_agent.lean.emit_user_props import user_property_block
from diagram_agent.lean.properties import Property, Witnesses
from diagram_agent.lean.user_props import UserProperty

_KEYWORDS = frozenset(
    "def theorem lemma where if then else match with fun let in do return end namespace "
    "section open import inductive structure class instance deriving by have show from at "
    "for mut variable universe axiom example abbrev macro syntax attribute private "
    "protected partial unsafe noncomputable mutual calc Type Prop Sort".split())
_WORD_RE = re.compile(r"[A-Za-z0-9]+")
_DONE = "done"


def _lower_lead(word: str) -> str:
    """'Off'->'off', 'ESP32Cam'->'esp32Cam', 'HTTPServer'->'httpServer'."""
    run = len(word) - len(word.lstrip("ABCDEFGHIJKLMNOPQRSTUVWXYZ"))
    if run == 0:
        return word
    if run > 1 and run < len(word) and word[run].islower():
        run -= 1  # keep the capital that starts the next word
    return word[:run].lower() + word[run:]


def lean_ident(name: str) -> str:
    words = _WORD_RE.findall(name)
    if not words:
        return "x"
    ident = _lower_lead(words[0]) + "".join(w[0].upper() + w[1:] for w in words[1:])
    if ident[0].isdigit():
        ident = "s" + ident
    return f"«{ident}»" if ident in _KEYWORDS else ident


def namespace_for(title: str | None) -> str:
    words = _WORD_RE.findall(title or "")
    if not words:
        return "StateMachine"
    ns = "".join(w[0].upper() + w[1:] for w in words)
    return "M" + ns if ns[0].isdigit() else ns


def _unique(pairs: list[tuple[str, str]], warnings: list[str], kind: str) -> dict[str, str]:
    """(key, display name) pairs -> {key: unique Lean identifier}."""
    out: dict[str, str] = {}
    used: set[str] = set()
    for key, name in pairs:
        base = ident = lean_ident(name)
        n = 2
        while ident in used:
            ident = f"{base.strip('«»')}{n}"
            n += 1
        if ident != base:
            warnings.append(f"{kind} {name!r} clashes with another name in Lean; renamed to {ident}")
        used.add(ident)
        out[key] = ident
    return out


def _ctor_block(kind: str, names: list[str], ids: dict[str, str], labels: dict[str, str]) -> list[str]:
    lines = [f"inductive {kind} where"]
    for n in names:
        if n in labels:
            lines.append(f"  /-- {labels[n]} -/")
        lines.append(f"  | {ids[n]}")
    return lines + ["  deriving DecidableEq, Repr", ""]


def _step_block(m: StateMachine, sid: dict[str, str], eid: dict[str, str], det: bool) -> list[str]:
    groups: dict[tuple[str, str], list[str]] = {}
    for t in m.transitions:
        dsts = groups.setdefault((t.src, t.event), [])
        if t.dst not in dsts:
            dsts.append(t.dst)
    if det:
        out = ["/-- One transition; `none` means the event is ignored in that state. -/",
               "def step : State → Event → Option State"]
        out += [f"  | .{sid[s]}, .{eid[e]} => some .{sid[d[0]]}" for (s, e), d in groups.items()]
    else:
        out = ["/-- Transitions; several targets mean the diagram is nondeterministic. -/",
               "def step : State → Event → List State"]
        out += [f"  | .{sid[s]}, .{eid[e]} => [{', '.join('.' + sid[x] for x in d)}]"
                for (s, e), d in groups.items()]
    if len(groups) < len(sid) * len(eid):
        out.append("  | _, _ => " + ("none" if det else "[]"))
    return out + [""]


_HELPERS = """def stepList (s : State) (e : Event) : List State :=
{step_list}

/-- Every state reachable in one step, over all events. -/
def succ (s : State) : List State :=
  allEvents.foldr (fun e acc => stepList s e ++ acc) []

/-- The states a sequence of events can lead to from `s`. -/
def runPath : State → List Event → List State
  | s, [] => [s]
  | s, e :: es => (stepList s e).flatMap (fun t => runPath t es)
"""

_STEP_LIST_DET = "  match step s e with\n  | some t => [t]\n  | none => []"
_STEP_LIST_NONDET = "  step s e"


def _events(path: list[str] | None, eid: dict[str, str]) -> str:
    return "[" + ", ".join("." + eid[e] for e in (path or [])) + "]"


def _witness_block(states: list[str], sid: dict[str, str], eid: dict[str, str],
                   wit: Witnesses, goal: str | None) -> list[str]:
    out = ["/-- A path of events from `init` to each state, found by cofidiagrams",
           "(`[]` where there is none). Lean replays each one in `all_reachable`. -/",
           "def pathFromInit : State → List Event"]
    out += [f"  | .{sid[s]} => {_events(wit.path_from_init.get(s), eid)}" for s in states]
    out += ["", "/-- Every state reachable from `init`, found by cofidiagrams. `reachable_closed`",
            "checks it contains `init` and that no transition leaves it, so no other state",
            "can ever be reached. -/",
            f"def reachableStates : List State := [{', '.join('.' + sid[s] for s in wit.reachable)}]", ""]
    if goal and wit.path_to_goal is not None:
        out += [f"/-- A path of events from each state to {goal} (`[]` where there is none). -/",
                "def pathToGoal : State → List Event"]
        out += [f"  | .{sid[s]} => {_events(wit.path_to_goal.get(s), eid)}" for s in states]
        out.append("")
    return out


# `+kernel` evaluates in Lean's kernel: still fully checked (unlike native_decide),
# and it avoids the elaborator's maxRecDepth on long lists (80+ states). Tested on
# Lean 4.36: 300 states in ~12s; a false property still reports which one failed.
_TACTIC = "by decide +kernel"

_CLOSED = ("(reachableStates.contains init && reachableStates.all "
           "(fun s => (succ s).all (fun t => reachableStates.contains t))) = true")


def _statement(p: Property, sid: dict[str, str], goal: str | None) -> str | None:
    if p.name == "all_reachable":
        return "allStates.all (fun s => (runPath init (pathFromInit s)).contains s) = true"
    if p.name == "no_dead_ends":
        return "allStates.all (fun s => isFinal s || !(succ s).isEmpty) = true"
    if p.name == "recovers" and goal:
        # Final states are exempt, matching properties._recovers (stopping is allowed).
        return (f"reachableStates.all (fun s => isFinal s || "
                f"(runPath s (pathToGoal s)).contains State.{sid[goal]}) = true")
    return None  # deterministic: shown by the type of `step`


def _property_block(props: list[Property], sid: dict[str, str], goal: str | None) -> list[str]:
    out = ["/-! ## Properties",
           "Checked by cofidiagrams before export. Each `theorem` is proved by evaluation;",
           "a property that does not hold is left as a comment with the counterexample. -/", "",
           "/-- The reachable set really is closed: everything reachable is in `reachableStates`. -/",
           f"theorem reachable_closed : {_CLOSED} := {_TACTIC}", ""]
    for p in props:
        stmt = _statement(p, sid, goal)
        if p.holds and stmt:
            out += [f"/-- {p.detail[0].upper() + p.detail[1:]}. -/",
                    f"theorem {p.name} : {stmt} := {_TACTIC}", ""]
        elif p.holds:
            out += [f"-- ✓ {p.name}: {p.detail} (by the type of `step`).", ""]
        else:
            out.append(f"-- ✗ {p.name} does not hold: {p.detail}")
            if stmt:
                out.append(f"--   theorem {p.name} : {stmt} := {_TACTIC}")
            out.append("")
    return out


def emit_lean(m: StateMachine, props: list[Property], wit: Witnesses,
              user_props: list[UserProperty] | None = None) -> str:
    warnings = m.warnings
    has_final = any(t.dst == FINAL for t in m.transitions)
    states = m.states + ([FINAL] if has_final else [])
    sid = _unique([(s, _DONE if s == FINAL else s) for s in states], warnings, "State")
    labels = dict(m.labels)
    if has_final:
        labels[FINAL] = "Finished (`[*]` in the diagram)."
    eid = _unique([(e, e) for e in m.events], warnings, "Event")
    det = next(p.holds for p in props if p.name == "deterministic")
    title = m.title or "State machine"
    ns = namespace_for(m.title)

    lines = ["/-!", f"# {title}", "",
             "Generated by cofidiagrams from a PlantUML state diagram. Regenerate it from the",
             "diagram rather than editing it by hand. Core Lean 4 only (no Mathlib);",
             "uses `decide +kernel` (tested with Lean 4.36).", "-/", "",
             f"namespace {ns}", ""]
    lines += _ctor_block("State", states, sid, labels)
    lines += _ctor_block("Event", m.events, eid, {})
    lines += [f"/-- The initial state (`[*] --> {m.initial}`). -/",
              f"def init : State := .{sid[m.initial]}", ""]
    lines += _step_block(m, sid, eid, det)
    lines += [f"def allStates : List State := [{', '.join('.' + sid[s] for s in states)}]", "",
              f"def allEvents : List Event := [{', '.join('.' + eid[e] for e in m.events)}]", "",
              "/-- Final states: the machine may stop here. -/", "def isFinal : State → Bool"]
    lines += [f"  | .{sid[s]} => {'true' if s == FINAL else 'false'}" for s in states]
    lines += ["", _HELPERS.format(step_list=_STEP_LIST_DET if det else _STEP_LIST_NONDET)]
    lines += _witness_block(states, sid, eid, wit, m.goal)
    lines += _property_block(props, sid, m.goal)
    taken = {"reachable_closed", *(p.name for p in props)}
    lines += user_property_block(user_props or [], sid, eid, det, taken)
    lines += [f"end {ns}", ""]
    return "\n".join(lines)
