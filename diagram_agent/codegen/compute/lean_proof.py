"""A Lean 4 file in which Lean evaluates the diagram's rules itself and proves it
gets every expected answer.

Written from the design's behaviour table, not translated from rules.py: if both
came from one implementation, agreeing would prove nothing. Only numbers go in.
One definition per state (a single large `match` does not compile), cases in
lists of 100 so each `decide` stays small.
"""
from __future__ import annotations

from diagram_agent.codegen.compute.model import Case, Candidate, Reading

_CHUNK = 100

_TYPES = """set_option maxRecDepth 100000
set_option maxHeartbeats 0

structure Arrow where
  id : Nat
  sources : List (List Nat)  -- for each source: the states around it, then itself
  conditional : Bool

structure Cand where        -- arrows that can be taken together
  event : Nat
  fired : List Arrow   -- carried here: looking arrows up in one long list is too slow
  needs : List Nat
  dst : Nat
  acts : List Nat

inductive Pick where
  | stay
  | clash
  | move (dst : Nat) (acts : List Nat)
"""

_RULES = """
-- "inner and outer arrows on one event: the inner one wins"
def isInner (a b : Arrow) : Bool :=
  b.sources.any fun outer =>
    match outer.getLast? with
    | none => false
    | some o => a.sources.any fun inner => inner.dropLast.contains o

-- "conditional and plain arrow, same level and event: the plain one means otherwise"
def isSpecific (a b : Arrow) : Bool := a.sources == b.sources && a.conditional && !b.conditional

def overrules (d c : Cand) : Bool :=
  d.fired.map Arrow.id != c.fired.map Arrow.id && c.fired.all fun b =>
    d.fired.any fun a => a.id == b.id || isInner a b || isSpecific a b

-- "[condition]: a yes/no"; "several true at once, none more specific: an error";
-- "none true: state unchanged"
def pick (s e : Nat) (yes : List Nat) : Pick :=
  let open_ := (row s).filter fun c => c.event == e && c.needs.all (yes.contains .)
  match open_ with
  | [] => Pick.stay
  | _ =>
    match open_.filter (fun c => !open_.any (overrules . c)) with
    | [] => Pick.clash
    | w :: rest =>
      if rest.all (fun c => c.dst == w.dst && c.acts == w.acts) then Pick.move w.dst w.acts
      else Pick.clash

-- "an arrow with no event is taken by itself, at once, on arriving"; a choice with
-- no true branch is an error, and so is a chain that never settles
def settle (yes : List Nat) : Nat -> Nat -> List Nat -> Option (Prod Nat (List Nat))
  | 0, _, _ => none
  | fuel + 1, s, acts =>
    match pick s autoEvent yes with
    | Pick.stay => if choices.contains s then none else some (s, acts)
    | Pick.clash => none
    | Pick.move d more => settle yes fuel d (acts ++ more)

-- "an event with no arrow here is ignored"; state number `stateCount` is the start
def step (s e : Nat) (yes : List Nat) : Option (Prod Nat (List Nat)) :=
  if s == stateCount then settle yes (stateCount + 1) initial []
  else
    match pick s e yes with
    | Pick.stay => some (s, [])
    | Pick.clash => none
    | Pick.move d acts => settle yes (stateCount + 1) d acts
"""


def _list(items) -> str:
    return "[" + ", ".join(map(str, items)) + "]"


def _cand(event: int, c: Candidate) -> str:
    fired = _list(f"a{i}" for i in c.fired)
    return f"Cand.mk {event} {fired} {_list(c.needs)} {c.dst} {_list(c.actions)}"


def _tree(lo: int, hi: int) -> str:
    if hi - lo == 1:
        return f"r{lo}"
    mid = (lo + hi) // 2
    return f"(if s < {mid} then {_tree(lo, mid)} else {_tree(mid, hi)})"


def _data(r: Reading) -> list[str]:
    nodes: dict[str, int] = {}
    arrows = []
    for i, a in enumerate(r.arrows):
        chains = [_list(nodes.setdefault(n, len(nodes)) for n in chain) for chain in a.sources]
        arrows.append(f"def a{i} : Arrow := Arrow.mk {i} {_list(chains)} {'true' if a.conditional else 'false'}")
    auto = len(r.events)  # the "no event" event
    out = [f"def stateCount : Nat := {len(r.states)}", f"def autoEvent : Nat := {auto}",
           f"def initial : Nat := {r.initial}", f"def choices : List Nat := {_list(sorted(r.must_move))}",
           *arrows]
    for s in range(len(r.states)):
        rows = [_cand(e, c) for (state, e), cands in r.moves.items() if state == s for c in cands]
        rows += [_cand(auto, c) for c in r.auto.get(s, ())]
        out.append(f"def r{s} : List Cand := {_list(rows)}")
    out.append(f"def row (s : Nat) : List Cand := {_tree(0, len(r.states))}")
    return out


def _case(r: Reading, c: Case) -> str:
    state = len(r.states) if c.state < 0 else c.state
    want = "none" if c.want is None else f"some ({c.want.dst}, {_list(c.want.actions)})"
    return f"({state}, {max(c.event, 0)}, {_list(c.true)}, {want})"


def lean_source(r: Reading, cases: list[Case]) -> str:
    out = [_TYPES, *_data(r), _RULES]
    for k in range(0, len(cases), _CHUNK):
        n = k // _CHUNK
        rows = ",\n  ".join(_case(r, c) for c in cases[k:k + _CHUNK])
        out += [f"def cases{n} : List (Prod Nat (Prod Nat (Prod (List Nat) (Option (Prod Nat (List Nat)))))) :=\n  [{rows}]",
                f"theorem ok{n} : cases{n}.all (fun c => step c.1 c.2.1 c.2.2.1 == c.2.2.2) = true := "
                f"by decide +kernel", ""]
    return "\n".join(out)
