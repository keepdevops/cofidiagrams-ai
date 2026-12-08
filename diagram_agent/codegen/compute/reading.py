"""A PlantUML or Mermaid state diagram -> Reading.

Uses the Lean export's reader and flattener, so the code means what Lean checks.
Refuses (UnsupportedDiagram with the line) whatever code couldn't follow exactly.
"""
from __future__ import annotations

import logging
import unicodedata
from collections import deque

from diagram_agent.codegen.compute.model import END, Arrow, Candidate, Reading
from diagram_agent.codegen.compute.rules import beats
from diagram_agent.lean.flatten import _Flattener
from diagram_agent.lean.labels import slash_warning
from diagram_agent.lean.mermaid_state import mermaid_kind, mermaid_state_to_plantuml
from diagram_agent.lean.model import Hierarchy, StateMachine, UnsupportedDiagram
from diagram_agent.lean.parse_state import parse_hierarchy, parse_state_diagram

logger = logging.getLogger(__name__)
_AUTO = "tau"
MAX_STATES = 256
MAX_CONDITIONS = 10


def to_plantuml(text: str) -> str:
    for n, raw in enumerate(text.split("\n"), start=1):
        if any(c != "\t" and unicodedata.category(c) in ("Cc", "Cs") for c in raw.removesuffix("\r")):
            raise UnsupportedDiagram(n, "control character in the diagram")
    kind = mermaid_kind(text)
    if kind == "flowchart":
        raise UnsupportedDiagram(1, "this is a flowchart: code needs a state diagram")
    return mermaid_state_to_plantuml(text) if kind == "state" else text


def _refuse_unfaithful(m: StateMachine, h: Hierarchy) -> None:
    if m.blockers:
        raise UnsupportedDiagram(*m.blockers[0])
    refuse_arrows(m, h)


def refuse_arrows(m: StateMachine, h: Hierarchy) -> None:
    for t in m.transitions:
        source, target = h.pseudo.get(t.src), h.pseudo.get(t.dst)
        if t.action and {source, target} & {"fork", "join"}:
            raise UnsupportedDiagram(t.line, "an action on a fork or join arrow isn't supported")
        if (t.guard or "").lower() in ("else", "otherwise"):
            raise UnsupportedDiagram(t.line, f"[{t.guard}] would be asked as a yes/no question: for "
                                             f"'otherwise', draw the arrow with no condition")


def _lost_events(f: _Flattener) -> None:
    """A plain automatic arrow leaves at once, so its source's events never arrive."""
    for t in f.trans:
        if t.event != _AUTO or t.guard is not None or t.completion or len(t.srcs) != 1:
            continue
        if any(u.event != _AUTO and u.srcs == t.srcs for u in f.trans):
            raise UnsupportedDiagram(t.line, f"{t.srcs[0]} leaves at once by an arrow with no event, "
                                             f"so its events could never arrive")


def _walk(m: StateMachine, h: Hierarchy, f: _Flattener):
    """Every flat state and its picks: (names, start, {(state, event name): [(dst, fired)]}, choices, drawn states per state)."""
    configs: dict[frozenset, int] = {}
    names: list[str] = []
    queue: deque = deque()
    picks: dict[tuple[int, str], list] = {}
    choices: set[int] = set()
    end: list[int] = []
    reserved = set(m.states)

    def add(name: str) -> int:
        if len(names) >= MAX_STATES:
            raise UnsupportedDiagram(0, f"this diagram has more than {MAX_STATES} flat states")
        names.append(name)
        return len(names) - 1

    def visit(k: frozenset) -> int:
        if k in configs:
            return configs[k]
        name = base = f.name(k)
        n = 2
        while name in names or (name in reserved and k != frozenset([name])):
            name, n = f"{base}_{n}", n + 1
        configs[k] = add(name)
        if any(h.pseudo.get(leaf) == "choice" for leaf in k):
            choices.add(configs[k])
        queue.append(k)
        return configs[k]

    def drain() -> None:
        while queue:
            k = queue.popleft()
            for event in m.events:
                for nxt, fired in f.successors(k, event):
                    if nxt is None and not end:
                        end.append(add(END))
                    dst = end[0] if nxt is None else visit(nxt)
                    picks.setdefault((configs[k], event), []).append((dst, fired))

    initial = visit(f.enter_start(m.initial, None, frozenset()))
    drain()
    for s in m.states:  # states nothing leads to are still part of the program
        if h.pseudo.get(s) in ("fork", "join") or any(s in f.active(k) for k in configs):
            continue
        try:
            visit(f.enter(f.t.chain(s)[0], frozenset([s])))
        except UnsupportedDiagram as exc:
            logger.info("not adding unreachable %s: %s", s, exc)
        drain()
    leaves = {i: tuple(s for s in m.states if s in k and s not in h.pseudo) for k, i in configs.items()}
    return names, initial, picks, choices, tuple(leaves.get(i, ()) for i in range(len(names)))


def _check_choices(arrows, moves, auto) -> None:
    for unnamed, cands in [(False, c) for c in moves.values()] + [(True, c) for c in auto.values()]:
        line = max(arrows[i].line for c in cands for i in c.fired)
        if len({n for c in cands for n in c.needs}) > MAX_CONDITIONS:
            raise UnsupportedDiagram(line, f"more than {MAX_CONDITIONS} different conditions "
                                           f"on one state and event")
        plain = [c for c in cands if not c.needs]
        best = [c for c in plain if not any(beats(o, c, arrows) for o in plain)]
        if len({(c.dst, c.actions) for c in best}) > 1:
            lines = sorted({arrows[i].line for c in best for i in c.fired})
            if unnamed:
                raise UnsupportedDiagram(lines[-1], "arrows with no event leave one state for different places "
                                                    f"(lines {', '.join(map(str, lines))}): name the event "
                                                    "on each, or give each a condition")
            raise UnsupportedDiagram(lines[-1], "two arrows leave one state on the same event "
                                                "with no condition to choose between them")


def _check_rings(arrows, auto) -> None:
    plain = {s: next((c for c in cands if not c.needs
                      and not any(not o.needs and beats(o, c, arrows) for o in cands)), None)
             for s, cands in auto.items()}
    for start in plain:
        seen: list[int] = []
        s = start
        while plain.get(s) is not None:
            if s in seen:
                lines = [arrows[i].line for x in seen[seen.index(s):] for i in plain[x].fired]
                raise UnsupportedDiagram(min(lines), "a ring of arrows with no event would never stop")
            seen.append(s)
            s = plain[s].dst


def _ids(values) -> tuple[str, ...]:
    return tuple(dict.fromkeys(v for v in values if v))


def read(text: str) -> Reading:
    """Raises UnsupportedDiagram."""
    if not isinstance(text, str) or not text.strip():
        raise UnsupportedDiagram(0, "empty diagram")
    puml = to_plantuml(text)
    m, h = parse_hierarchy(puml)
    _refuse_unfaithful(m, h)
    flat_warnings = parse_state_diagram(puml).warnings  # also raises the reader's own refusals
    return assemble(m, h, flat_warnings)


def slash_warnings(m: StateMachine) -> tuple[str, ...]:
    found = ((t.line, slash_warning(t.event, t.action)) for t in m.transitions)
    return tuple(f"line {line}: {w}" for line, w in found if w)


def assemble(m: StateMachine, h: Hierarchy, flat_warnings: list[str]) -> Reading:
    """The parsed machine -> Reading. Raises UnsupportedDiagram."""
    f = _Flattener(m, h, MAX_STATES)
    _lost_events(f)
    names, initial, picks, choices, active = _walk(m, h, f)

    order = sorted(range(len(f.trans)), key=lambda i: f.trans[i].line)
    events = tuple(e for e in m.events if e != _AUTO)
    conditions = _ids(f.trans[i].guard for i in order)
    actions = _ids(a for i in order for a in f.trans[i].actions)
    arrows = tuple(Arrow(tuple(tuple(f.t.chain(s)) for s in t.srcs), t.guard is not None, t.line)
                   for t in f.trans)
    index = {t: i for i, t in enumerate(f.trans)}

    def candidate(dst: int, fired: list) -> Candidate:
        ids = sorted(index[t] for t in fired)
        needs = sorted({conditions.index(t.guard) for t in fired if t.guard})
        acts = [actions.index(a) for t in sorted(fired, key=lambda t: t.line) for a in t.actions]
        return Candidate(tuple(ids), tuple(needs), dst, tuple(acts))

    moves, auto = {}, {}
    for (s, event), found in picks.items():
        cands = tuple(candidate(*p) for p in found)
        if event == _AUTO:
            auto[s] = cands
        else:
            moves[(s, events.index(event))] = cands
    _check_choices(arrows, moves, auto)
    _check_rings(arrows, auto)
    taken = {i for cands in [*moves.values(), *auto.values()] for c in cands for i in c.fired}
    warnings = tuple(w for w in flat_warnings if "using 'tau'" not in w) + slash_warnings(m)
    warnings += tuple(f"line {a.line}: this arrow can never be taken, so the code never takes it"
                      for i, a in enumerate(arrows) if i not in taken)
    return Reading(tuple(names), events, conditions, actions, initial, m.title, arrows,
                   moves, auto, frozenset(choices), warnings, active)
