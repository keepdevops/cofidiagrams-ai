"""Lean for your own properties (user_props.py), appended by emit_lean.

Every statement is about all behaviour of the machine, not about a witness list:
`never` is `∀ path, S ∉ runPath init path`, proved by the induction lemma `avoids`
from a closed set of states found in Python. Lean checks that set really is closed,
so a wrong set (or a changed `step`) makes the theorem fail, never pass vacuously.
"""
from __future__ import annotations

from diagram_agent.lean.user_props import UserProperty

_TACTIC = "by decide +kernel"
_CLOSED_ARG = "allStates.all (fun s => !P s || allEvents.all (fun e => (stepList s e).all P)) = true"

# Emitted once, before the first `never` / `from … never` theorem.
_LEMMAS = f"""theorem mem_allStates (s : State) : s ∈ allStates := by cases s <;> decide

theorem mem_allEvents (e : Event) : e ∈ allEvents := by cases e <;> decide

/-- If `P` holds in `s` and no transition leaves `P`, then `P` holds wherever `s`
can go, after any sequence of events. The induction behind every `never`. -/
theorem stays (P : State → Bool)
    (closed : {_CLOSED_ARG}) :
    ∀ (path : List Event) (s t : State), P s = true → t ∈ runPath s path → P t = true := by
  intro path
  induction path with
  | nil => intro s t hs ht; simp [runPath] at ht; subst ht; exact hs
  | cons e es ih =>
    intro s t hs ht
    simp only [runPath, List.mem_flatMap] at ht
    obtain ⟨u, hu, ht⟩ := ht
    apply ih u t _ ht
    have h1 := List.all_eq_true.mp closed s (mem_allStates s)
    simp only [hs, Bool.not_true, Bool.false_or, List.all_eq_true] at h1
    exact h1 e (mem_allEvents e) u hu

/-- `b` is never reached from `s` when a closed set `P` holds `s` but not `b`. -/
theorem avoids (P : State → Bool) {{s b : State}}
    (closed : {_CLOSED_ARG})
    (hs : P s = true) (hb : P b = false) : ∀ path, b ∉ runPath s path := by
  intro path h
  have := stays P closed path s b hs h
  rw [hb] at this
  exact Bool.false_ne_true this
"""
HELPER_NAMES = ("mem_allStates", "mem_allEvents", "stays", "avoids")


def _bare(ident: str) -> str:
    return ident.strip("«»")


def _doc(text: str) -> str:
    """User text inside a Lean comment: `-/` would end a doc comment early."""
    return text.replace("-/", "- /").replace("/-", "/ -")


def _events(path, eid: dict[str, str]) -> str:
    return "[" + ", ".join("." + eid[e] for e in path) + "]"


def _states(names, sid: dict[str, str]) -> str:
    return "[" + ", ".join("State." + sid[s] for s in names) + "]"


def _name(p: UserProperty, sid: dict[str, str], eid: dict[str, str]) -> str:
    s = [_bare(sid[a]) if p.kind not in ("on", "ignores") or i != 1 else _bare(eid[a])
         for i, a in enumerate(p.args)]
    pattern = {"never": "never_{0}", "from_never": "from_{0}_never_{1}", "reach": "from_{0}_reaches_{1}",
               "always": "always_reaches_{0}", "on": "{0}_on_{1}_goes_to_{2}", "ignores": "{0}_ignores_{1}"}
    return pattern[p.kind].format(*s)


def _theorem(p: UserProperty, name: str, sid, eid, det: bool) -> tuple[list[str], str]:
    """(definitions it needs, `theorem …` text)."""
    st = lambda i: "State." + sid[p.args[i]]  # noqa: E731
    if p.kind in ("never", "from_never"):
        start, bad = ("init", st(0)) if p.kind == "never" else (st(0), st(1))
        proof = (f"avoids (fun s => {_states(p.closed, sid)}.contains s)\n"
                 f"    ({_TACTIC}) ({_TACTIC}) ({_TACTIC})")
        return [], f"theorem {name} : ∀ path, {bad} ∉ runPath {start} path :=\n  {proof}"
    if p.kind == "reach":
        return [], (f"theorem {name} : ∃ path, {st(1)} ∈ runPath {st(0)} path :=\n"
                    f"  ⟨{_events(p.path, eid)}, {_TACTIC}⟩")
    if p.kind == "always":
        fn = f"pathTo_{_bare(sid[p.args[0]])}"
        table = dict(p.paths)
        defs = [f"/-- A path of events from each reachable state to {_doc(p.args[0])} (for `{name}`). -/",
                f"def {fn} : State → List Event"]
        defs += [f"  | .{sid[s]} => {_events(table.get(s, ()), eid)}" for s in sid]
        stmt = f"reachableStates.all (fun s => isFinal s || (runPath s ({fn} s)).contains {st(0)}) = true"
        return defs + [""], f"theorem {name} : {stmt} := {_TACTIC}"
    call = f"step {st(0)} .{eid[p.args[1]]}"
    if p.kind == "on":
        stmt = f"{call} = some {st(2)}" if det else f"({call}).contains {st(2)} = true"
    else:
        stmt = f"{call} = " + ("none" if det else "[]")
    return [], f"theorem {name} : {stmt} := {_TACTIC}"


def user_property_block(props: list[UserProperty], sid: dict[str, str], eid: dict[str, str],
                        det: bool, taken: set[str]) -> list[str]:
    """Lean lines for the `## Your properties` section ([] when there are none)."""
    if not props:
        return []
    out = ["/-! ## Your properties",
           "From the `' property:` lines in the diagram. Each one that holds is a theorem",
           "about every possible run; one that doesn't is a comment with the counterexample. -/", ""]
    if any(p.holds and p.kind in ("never", "from_never") for p in props):
        out += [_LEMMAS]
        taken |= set(HELPER_NAMES)
    for p in props:
        base = name = _name(p, sid, eid)
        n = 2
        while name in taken:
            name, n = f"{base}_{n}", n + 1
        taken.add(name)
        if not p.holds:
            out += [f"-- ✗ {_doc(p.text)} (line {p.line}) does not hold: {_doc(p.detail)}", ""]
            continue
        defs, thm = _theorem(p, name, sid, eid, det)
        out += defs + [f"/-- {_doc(p.text)} (line {p.line}): {_doc(p.detail)}. -/", thm, ""]
    return out
