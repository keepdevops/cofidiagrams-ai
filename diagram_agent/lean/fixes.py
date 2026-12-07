"""Suggested fixes for properties that don't hold. Worked out from the graph (no
model), returned with the warnings, and only ever applied by the user.

Each Fix carries the whole edited diagram. A fix that adds an arrow needs an event
name only the user can choose (a watchdog? a timeout?): its diagram holds
EVENT_TOKEN, which the UI replaces with the name typed in. A fix is a suggestion,
not a guarantee: removing an arrow may break another property, so the UI exports
again after applying one and every property is checked again.
"""
from __future__ import annotations

import re
from dataclasses import asdict, dataclass

from diagram_agent.lean.model import FINAL, StateMachine, Transition
from diagram_agent.lean.properties import Property, paths_from, reachable, successors
from diagram_agent.lean.user_props import UserProperty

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

    def way_back(self, warning: str, lost: list[str], goal: str) -> None:
        for s in lost:
            self.arrow(warning, f"Add a way back: {{arrow}} : ⟨event⟩", s, goal, "recover")


def _builtin(b: _Builder, warning: str, p: Property) -> None:
    m = b.m
    succ = successors(m)
    if p.name == "deterministic":
        seen: dict[tuple[str, str], str] = {}
        for t in m.transitions:
            first = seen.setdefault((t.src, t.event), t.dst)
            if first != t.dst:
                b.remove(warning, [t])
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
