"""Your own properties, written in the diagram as `' property: …` comments.

    ' property: never Restarting                       Restarting can't be reached
    ' property: from Broadcasting never Off            once in Broadcasting, never Off
    ' property: from Off can reach Broadcasting        some events lead from Off there
    ' property: can always reach Broadcasting          from every reachable state
    ' property: Broadcasting on wifiLost goes to Connecting
    ' property: Off ignores wifiLost                   no transition for that event

Names are state / event names as in the diagram ("quoted" for spaces; `[*]` is the
final state). Keywords are case-insensitive. A line this can't read, or one naming
a state the diagram doesn't have, is an UnsupportedDiagram with its line number: a
property you wrote is never silently dropped. An event no arrow uses is allowed
(the machine ignores it everywhere, e.g. after a fix removed its last arrow) but
always produces a warning, in case it is a typo.

Each property is checked here first, exactly like the built-in ones: one that holds
is emitted as a Lean theorem together with the evidence Lean replays (a path, or a
closed set of states for `never`); one that doesn't becomes a warning with a
counterexample and a comment in the file, so the file always compiles.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from diagram_agent.lean.model import FINAL, StateMachine, UnsupportedDiagram
from diagram_agent.lean.properties import paths_from

_N = r'("[^"]+"|\[\*\]|[\w.]+)'
_FORMS = [
    ("from_never", re.compile(rf"^from\s+{_N}\s+never\s+{_N}$", re.I), ("state", "state")),
    ("reach", re.compile(rf"^from\s+{_N}\s+(?:can\s+)?reach(?:es)?\s+{_N}$", re.I), ("state", "state")),
    ("always", re.compile(rf"^(?:can\s+)?always\s+(?:can\s+)?reach\s+{_N}$", re.I), ("state",)),
    ("never", re.compile(rf"^never\s+(?:reach(?:es)?\s+)?{_N}$", re.I), ("state",)),
    ("on", re.compile(rf"^{_N}\s+on\s+{_N}\s+goes\s+to\s+{_N}$", re.I), ("state", "event", "state")),
    ("ignores", re.compile(rf"^{_N}\s+ignores\s+{_N}$", re.I), ("state", "event")),
]
FORMS_HELP = ("never S | from A never S | from A can reach S | can always reach S | "
              "A on E goes to S | A ignores E")


@dataclass(frozen=True)
class UserProperty:
    line: int
    text: str
    kind: str                     # one of the _FORMS keys
    args: tuple[str, ...]         # resolved state / event names, in the form's order
    holds: bool
    detail: str                   # what it means when it holds, or the counterexample
    path: tuple[str, ...] = ()    # reach: events from A to S
    closed: tuple[str, ...] = ()  # never / from_never: a closed set holding the start, not S
    paths: tuple[tuple[str, tuple[str, ...]], ...] = ()  # always: (state, events to S)


def _show(name: str) -> str:
    return "[*]" if name == FINAL else name


def _resolver(m: StateMachine, n: int):
    has_final = any(t.dst == FINAL for t in m.transitions)
    by_label = {label: state for state, label in m.labels.items()}

    def resolve(raw: str, kind: str) -> str:
        name = raw[1:-1] if raw.startswith('"') and raw.endswith('"') else raw
        if kind == "event":
            if name not in m.events:
                m.add_event(name)
                m.warnings.append(f"event {name!r} (line {n}) appears only in a property, not on any "
                                  f"arrow: every state ignores it. Check the spelling.")
            return name
        if name == FINAL and has_final:
            return FINAL
        if name in m.states:
            return name
        if name in by_label:
            return by_label[name]
        flat = m.flat_name(name, n, "property")
        if flat is not None:
            return flat
        raise UnsupportedDiagram(n, f"property names unknown state {name!r} (states: {', '.join(m.states)})")
    return resolve


def _parse(m: StateMachine, n: int, text: str) -> tuple[str, tuple[str, ...]]:
    resolve = _resolver(m, n)
    for kind, regex, roles in _FORMS:
        match = regex.match(text.strip())
        if match:
            return kind, tuple(resolve(raw, role) for raw, role in zip(match.groups(), roles))
    raise UnsupportedDiagram(n, f"can't read property {text!r}; write one of: {FORMS_HELP}")


def _avoid(m: StateMachine, n: int, text: str, kind: str, start: str, bad: str) -> UserProperty:
    reach = paths_from(m, start)
    if bad not in reach:
        return UserProperty(n, text, kind, (start, bad) if kind == "from_never" else (bad,), True,
                            f"{_show(bad)} can't be reached from {_show(start)}", closed=tuple(reach))
    detail = (f"{_show(bad)} is reached from {_show(start)} by: {', '.join(reach[bad])}" if reach[bad]
              else f"{_show(bad)} is where it starts")
    return UserProperty(n, text, kind, (start, bad) if kind == "from_never" else (bad,), False, detail)


def _evaluate(m: StateMachine, n: int, text: str) -> UserProperty:
    kind, args = _parse(m, n, text)
    if kind == "never":
        return _avoid(m, n, text, kind, m.initial, args[0])
    if kind == "from_never":
        return _avoid(m, n, text, kind, args[0], args[1])
    if kind == "reach":
        a, s = args
        path = paths_from(m, a).get(s)
        if path is None:
            return UserProperty(n, text, kind, args, False, f"no sequence of events leads from {_show(a)} to {_show(s)}")
        return UserProperty(n, text, kind, args, True, f"{_show(a)} reaches {_show(s)} by: {', '.join(path) or 'no events'}",
                            path=tuple(path))
    if kind == "always":
        (s,) = args
        paths, lost = [], []
        for state in paths_from(m, m.initial):
            if state == FINAL:
                continue  # stopping is allowed, as for lean-goal / recovers
            path = paths_from(m, state).get(s)
            if path is None:
                lost.append(state)
            else:
                paths.append((state, tuple(path)))
        if lost:
            return UserProperty(n, text, kind, args, False, f"no way to {_show(s)} from: {', '.join(map(_show, lost))}")
        return UserProperty(n, text, kind, args, True,
                            f"from every reachable state the machine can get to {_show(s)}", paths=tuple(paths))
    a, e = args[0], args[1]
    targets = list(dict.fromkeys(t.dst for t in m.transitions if t.src == a and t.event == e))
    actual = (f"{_show(a)} on {e} goes to {', '.join(map(_show, targets))}" if targets
              else f"{_show(a)} ignores {e}")
    holds = (args[2] in targets) if kind == "on" else not targets
    return UserProperty(n, text, kind, args, holds, actual)


def check_user_properties(m: StateMachine) -> list[UserProperty]:
    """Evaluate every `' property:` line. Raises UnsupportedDiagram for one it can't read."""
    return [_evaluate(m, n, text) for n, text in m.property_lines]
