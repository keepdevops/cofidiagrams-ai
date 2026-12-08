"""Suggested fixes for properties that don't hold. Worked out from the graph (no
model), returned with the warnings, and only ever applied by the user. Arrows with
no event that clash are offered a name, never removal.

Each Fix carries the whole edited diagram. A fix that adds an arrow needs an event
name only the user can choose (a watchdog? a timeout?): its diagram holds
EVENT_TOKEN, which the UI replaces with the name typed in. A fix is a suggestion,
not a guarantee: removing an arrow may break another property, so the UI exports
again after applying one and every property is checked again.
"""
from __future__ import annotations

import logging
import re
from dataclasses import asdict, dataclass

from diagram_agent.lean.labels import split_label
from diagram_agent.lean.model import FINAL, StateMachine, Transition, UnsupportedDiagram
from diagram_agent.lean.parse_state import _TRANSITION_RE, parse_hierarchy
from diagram_agent.lean.properties import Property, paths_from, reachable, successors
from diagram_agent.lean.user_props import UserProperty

logger = logging.getLogger(__name__)

EVENT_TOKEN = "⟨event⟩"
_MAX_PER_WARNING = 4
_ENDUML_RE = re.compile(r"^\s*@enduml\b", re.I)


@dataclass(frozen=True)
class Fix:
    warning: str              # the exact warning text this fix addresses
    title: str                # what it does, for the button
    diagram: str              # the whole diagram after the fix (may hold EVENT_TOKEN)
    needs_event: bool = False
    default_event: str | None = None

    def as_dict(self) -> dict:
        return asdict(self)


def _ref(name: str) -> str:
    if name == FINAL:
        return "[*]"
    return name if re.fullmatch(r"[\w.]+", name) else f'"{name}"'


class _Edit:
    """Line edits on the submitted text; line numbers are 1-based, as in Transition.line."""

    def __init__(self, text: str) -> None:
        self.lines = text.split("\n")

    def add(self, line: str) -> str:
        lines = list(self.lines)
        end = next((i for i in range(len(lines) - 1, -1, -1) if _ENDUML_RE.match(lines[i])), None)
        if end is None:
            while lines and not lines[-1].strip():
                lines.pop()
            lines.append(line)
        else:
            lines.insert(end, line)
        return "\n".join(lines)

    def remove(self, numbers: list[int]) -> str:
        drop = set(numbers)
        return "\n".join(ln for i, ln in enumerate(self.lines, start=1) if i not in drop)

    def replace(self, number: int, line: str) -> str:
        lines = list(self.lines)
        lines[number - 1] = line
        return "\n".join(lines)


def _with_event(line: str) -> str | None:
    """`line` with EVENT_TOKEN as its event, if it is an arrow drawn without one."""
    body = line.strip()
    m = _TRANSITION_RE.match(body)
    label = m.group(m.re.groups) if m else None
    if not m or split_label(label)[0]:
        return None
    head = body[:m.start(m.re.groups)] if label is not None else f"{body} : "
    named = f"{head.rstrip()} {EVENT_TOKEN} {label or ''}".rstrip()
    return line[: len(line) - len(line.lstrip())] + named


def _default_event(dst: str) -> str:
    """'toIdle' for an arrow into Idle; 'stop' for one into [*]."""
    words = [] if dst == FINAL else re.findall(r"[A-Za-z0-9_]+", dst)
    return "to" + "".join(w[0].upper() + w[1:] for w in words) if words else "stop"


def name_unlabeled(text: str, every: bool = False) -> tuple[str, list[str]]:
    """Name the arrows that nothing could choose between: no event, no condition,
    leaving one state for different places. With `every`, name each arrow that has
    no event. -> (text, ["line N: name", …]); any other text, including other kinds
    of diagram, comes back unchanged."""
    if "[*]" not in text:
        return text, []
    try:
        m, h = parse_hierarchy(text)
    except UnsupportedDiagram as exc:
        logger.info("not naming arrows: %s", exc)
        return text, []
    groups: dict[str, list[Transition]] = {}
    for t in m.transitions:
        if t.auto and (every or not t.guard) and t.src not in h.pseudo:  # forks and choices have no events
            groups.setdefault(t.src, []).append(t)
    edit, named = _Edit(text), []
    for src, ts in groups.items():
        if not every and len({t.dst for t in ts}) < 2:
            continue
        taken = {t.event for t in m.transitions if t.src == src}
        for t in ts:
            line = _with_event(edit.lines[t.line - 1])
            if line is None:
                continue
            base = name = _default_event(t.dst)
            n = 1
            while name in taken:
                n += 1
                name = f"{base}{n}"
            taken.add(name)
            edit.lines[t.line - 1] = line.replace(EVENT_TOKEN, name)
            named.append((t.line, name))
    return "\n".join(edit.lines), [f"line {n}: {name}" for n, name in sorted(named)]


def _transition_path(m: StateMachine, start: str, goal: str) -> list[Transition]:
    """Shortest list of transitions from `start` to `goal` (BFS, like paths_from)."""
    via: dict[str, list[Transition]] = {start: []}
    frontier = [start]
    while frontier and goal not in via:
        nxt = []
        for s in frontier:
            for t in m.transitions:
                if t.src == s and t.dst not in via:
                    via[t.dst] = via[s] + [t]
                    nxt.append(t.dst)
        frontier = nxt
    return via.get(goal, [])


class _Builder:
    def __init__(self, text: str, m: StateMachine) -> None:
        self.edit, self.m, self.out = _Edit(text), m, []
        self._count: dict[str, int] = {}

    def _push(self, warning: str, fix: Fix) -> None:
        if self._count.get(warning, 0) < _MAX_PER_WARNING:
            self._count[warning] = self._count.get(warning, 0) + 1
            self.out.append(fix)

    def _name(self, flat: str) -> str | None:
        """The diagram's own name for a flat state; None for a concurrent product state."""
        if not self.m.members or flat == FINAL:  # members: set only when flattened
            return flat
        return self.m.origin.get(flat)

    def arrow(self, warning: str, title: str, src: str, dst: str, default: str) -> None:
        src, dst = self._name(src), self._name(dst)
        if src is None or dst is None:  # no single diagram state to draw the arrow from/to
            return
        line = f"{_ref(src)} --> {_ref(dst)} : {EVENT_TOKEN}"
        self._push(warning, Fix(warning, title.replace("{arrow}", f"{_ref(src)} --> {_ref(dst)}"),
                                self.edit.add(line), True, default))

    def remove(self, warning: str, ts: list[Transition]) -> None:
        show = lambda s: _ref(self._name(s) or s)
        what = ", ".join(f"{show(t.src)} --> {show(t.dst)} : {t.event} (line {t.line})" for t in ts)
        self._push(warning, Fix(warning, f"Remove {what}", self.edit.remove([t.line for t in ts])))

    def name_event(self, warning: str, t: Transition) -> bool:
        """Offer to name the arrow on t's line; False if that arrow already has an event."""
        line = self.edit.lines[t.line - 1]
        named = _with_event(line)
        if named is None:
            return False
        default = _default_event(self._name(t.dst) or t.dst)
        title = f"Name the event on line {t.line}: {named.partition(EVENT_TOKEN)[0].strip(' :')}"
        self._push(warning, Fix(warning, title, self.edit.replace(t.line, named), True, default))
        return True

    def clash(self, warning: str, ts: list[Transition]) -> None:
        """Arrows leaving one state on one event. Unnamed arrows all read as 'tau',
        so the fix is to name them; only named duplicates are offered for removal."""
        by_line = {t.line: t for t in ts}
        named = [self.name_event(warning, t) for t in by_line.values()]
        if not any(named):
            for t in ts:
                if t.dst != ts[0].dst:
                    self.remove(warning, [t])

    def way_back(self, warning: str, lost: list[str], goal: str) -> None:
        for s in lost:
            self.arrow(warning, f"Add a way back: {{arrow}} : ⟨event⟩", s, goal, "recover")


def _builtin(b: _Builder, warning: str, p: Property) -> None:
    m = b.m
    succ = successors(m)
    if p.name == "deterministic":
        groups: dict[tuple[str, str], list[Transition]] = {}
        for t in m.transitions:
            groups.setdefault((t.src, t.event), []).append(t)
        for ts in groups.values():
            if len({t.dst for t in ts}) > 1:
                b.clash(warning, ts)
    elif p.name == "all_reachable":
        for s in m.states:
            if s not in reachable(succ, m.initial):
                b.arrow(warning, f"Add a way into {_ref(s)}: {{arrow}} : ⟨event⟩", m.initial, s, "enter")
    elif p.name == "no_dead_ends":
        for s in (s for s in m.states if not succ[s]):
            b.arrow(warning, f"Let {_ref(s)} stop: {{arrow}} : ⟨event⟩", s, FINAL, "stop")
            back = m.goal or m.initial
            if back != s:
                b.arrow(warning, f"Give {_ref(s)} a way out: {{arrow}} : ⟨event⟩", s, back, "recover")
    elif p.name == "recovers" and m.goal:
        lost = [s for s in reachable(succ, m.initial) if s != FINAL and m.goal not in reachable(succ, s)]
        b.way_back(warning, lost, m.goal)


def _user(b: _Builder, warning: str, p: UserProperty) -> None:
    m = b.m
    if p.kind in ("never", "from_never"):
        start, bad = (m.initial, p.args[0]) if p.kind == "never" else p.args
        path = _transition_path(m, start, bad)
        if path:  # empty: the start *is* the state, nothing to remove
            b.remove(warning, [path[-1]])
    elif p.kind == "reach":
        b.arrow(warning, "Add {arrow} : ⟨event⟩", p.args[0], p.args[1], "go")
    elif p.kind == "always":
        lost = [s for s in paths_from(m, m.initial) if s != FINAL and p.args[0] not in paths_from(m, s)]
        b.way_back(warning, lost, p.args[0])
    elif p.kind == "on":
        a, e, s = p.args
        current = [t for t in m.transitions if t.src == a and t.event == e]
        new = f"{_ref(a)} --> {_ref(s)} : {e}"
        if len(current) == 1:
            t = current[0]
            b._push(warning, Fix(warning, f"Change line {t.line} to {new}", b.edit.replace(t.line, new)))
        else:
            b._push(warning, Fix(warning, f"Add {new}", b.edit.add(new)))
    elif p.kind == "ignores":
        b.remove(warning, [t for t in m.transitions if t.src == p.args[0] and t.event == p.args[1]])


def suggest_fixes(text: str, m: StateMachine,
                  failing: list[tuple[str, Property | UserProperty]]) -> list[Fix]:
    """Fixes for each (warning text, failing property), in warning order."""
    b = _Builder(text, m)
    for warning, prop in failing:
        (_user if isinstance(prop, UserProperty) else _builtin)(b, warning, prop)
    return b.out
