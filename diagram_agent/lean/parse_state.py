"""Parse a flat PlantUML state diagram into a StateMachine.

Supported: `[*] --> S`, `S --> [*]`, `A --> B : event [guard] / action` with any
arrow style (`->`, `-->`, `-[#red]->`, `-down->`, reversed `<--`),
`state "Long" as S`, `state S`, `S : description`, single- and multi-line notes,
title, skinparam/hide/show/direction lines, `'` and `/' '/` comments.

Rejected loudly (UnsupportedDiagram with the line): composite states `state X {`,
concurrent regions `--`/`||`, history `[H]`, pseudo-state stereotypes
(`<<choice>>`, `<<fork>>`...), `!include`, and any line not understood. Nothing
is silently dropped, because a missing transition would make a proof meaningless.
"""
from __future__ import annotations

import re

from diagram_agent.lean.model import FINAL, StateMachine, Transition, UnsupportedDiagram

_NODE = r'(\[\*\]|"[^"]+"|[\w.]+)'
_TRANSITION_RE = re.compile(rf'^{_NODE}\s*(-[^\s<>]*>|<[^\s<>]*-)\s*{_NODE}\s*(?::\s*(.*))?$')
_STATE_AS_RE = re.compile(r'^state\s+"([^"]+)"\s+as\s+([\w.]+)')
_STATE_AS_REV_RE = re.compile(r'^state\s+([\w.]+)\s+as\s+"([^"]+)"')
_STATE_RE = re.compile(r'^state\s+("[^"]+"|[\w.]+)')
_DESCRIPTION_RE = re.compile(r'^("[^"]+"|[\w.]+)\s*:')
_STEREOTYPE_RE = re.compile(r"<<\s*(\w+)\s*>>")
_GOAL_RE = re.compile(r"^'\s*lean-goal\s*:\s*(.+?)\s*$", re.IGNORECASE)
_PROPERTY_RE = re.compile(r"^'\s*property\s*:\s*(.*?)\s*$", re.IGNORECASE)
_GUARD_RE = re.compile(r"\[([^\]]*)\]")
_IGNORED_PREFIXES = ("skinparam ", "hide ", "show ", "scale ", "caption ", "header ",
                     "footer ", "left to right direction", "top to bottom direction",
                     "!theme", "!pragma", "@start", "@end")
_BLOCKS = {"legend": re.compile(r"^end\s*legend\b", re.I),
           "note": re.compile(r"^end\s*note\b", re.I)}


def _unquote(name: str) -> str:
    return name[1:-1].strip() if name.startswith('"') else name


def _split_label(label: str | None) -> tuple[str, str | None]:
    """'retry [n < 3] / inc' -> ('retry', 'n < 3'). The action after '/' is dropped."""
    text = (label or "").split("/", 1)[0]
    guard_m = _GUARD_RE.search(text)
    guard = guard_m.group(1).strip() if guard_m else None
    event = _GUARD_RE.sub("", text).strip()
    return event, guard


class _Parser:
    def __init__(self) -> None:
        self.m = StateMachine()
        self.skip_until: re.Pattern | None = None
        self.in_block_comment = False

    def feed(self, n: int, raw: str) -> None:
        line = raw.strip()
        if self.in_block_comment:
            self.in_block_comment = "'/" not in line
            return
        if self.skip_until is not None:
            if self.skip_until.match(line):
                self.skip_until = None
            return
        if not line:
            return
        if line.startswith("/'"):
            self.in_block_comment = "'/" not in line[2:]
            return
        if line.startswith("'"):
            goal = _GOAL_RE.match(line)
            if goal:
                self.m.goal = _unquote(goal.group(1))
            prop = _PROPERTY_RE.match(line)
            if prop:  # interpreted by user_props.py, which reports bad ones with this line
                self.m.property_lines.append((n, prop.group(1)))
            return
        if "[H" in line:
            raise UnsupportedDiagram(n, "history states ([H]) aren't supported in the Lean export")
        if line in ("--", "||"):
            raise UnsupportedDiagram(n, "concurrent regions (-- / ||) aren't supported in the Lean export")
        if line.lower().startswith("!include"):
            raise UnsupportedDiagram(n, "!include isn't supported; paste the included diagram instead")
        if self._ignorable(n, line):
            return
        if line.startswith("state "):
            self._state_decl(n, line)
            return
        m = _TRANSITION_RE.match(line)
        if m:
            self._transition(n, m)
            return
        d = _DESCRIPTION_RE.match(line)
        if d:
            self.m.add_state(_unquote(d.group(1)))
            return
        raise UnsupportedDiagram(n, f"line not understood as state-diagram syntax: {line!r}")

    def _ignorable(self, n: int, line: str) -> bool:
        low = line.lower()
        if low.startswith("title "):
            self.m.title = line[6:].strip()
            return True
        if low.startswith(_IGNORED_PREFIXES):
            if low.startswith("skinparam ") and line.endswith("{"):
                self.skip_until = re.compile(r"^\}")
            return True
        if low.startswith("legend"):
            self.skip_until = _BLOCKS["legend"]
            return True
        if low.startswith("note "):
            if ":" not in line and not re.match(r'^note\s+"[^"]*"', line, re.I):
                self.skip_until = _BLOCKS["note"]  # multi-line note runs to `end note`
            return True
        return False

    def _state_decl(self, n: int, line: str) -> None:
        if line.rstrip().endswith("{"):
            raise UnsupportedDiagram(n, "composite (nested) states aren't supported in the Lean export")
        stereo = _STEREOTYPE_RE.search(line)
        if stereo:
            raise UnsupportedDiagram(n, f"<<{stereo.group(1)}>> pseudo-states aren't supported in the Lean export")
        if m := _STATE_AS_RE.match(line):
            label, name = m.group(1), m.group(2)
        elif m := _STATE_AS_REV_RE.match(line):
            name, label = m.group(1), m.group(2)
        elif m := _STATE_RE.match(line):
            name = _unquote(m.group(1))
            label = None
        else:
            raise UnsupportedDiagram(n, f"state declaration not understood: {line!r}")
        self.m.add_state(name)
        if label:
            self.m.labels[name] = label

    def _transition(self, n: int, m: re.Match) -> None:
        left, arrow, right, label = m.group(1), m.group(2), m.group(3), m.group(4)
        src, dst = _unquote(left), _unquote(right)
        if arrow.startswith("<"):
            src, dst = dst, src
        if src == FINAL:
            if dst == FINAL:
                raise UnsupportedDiagram(n, "[*] --> [*] has no state to start in")
            if self.m.initial not in (None, dst):
                raise UnsupportedDiagram(n, f"more than one initial state ({self.m.initial}, {dst})")
            self.m.initial = dst
            self.m.add_state(dst)
            return
        event, guard = _split_label(label)
        if not event:
            event = "tau"
            self.m.warnings.append(f"line {n}: {src} → {dst} has no event label; using 'tau'")
        self.m.add_state(src)
        self.m.add_state(dst)
        self.m.add_event(event)
        if dst == FINAL and src not in self.m.finals:
            self.m.finals.append(src)
        self.m.transitions.append(Transition(src, dst, event, guard, n))


def parse_state_diagram(text: str) -> StateMachine:
    """Parse `text` (with or without @startuml/@enduml). Raises UnsupportedDiagram."""
    if not isinstance(text, str) or not text.strip():
        raise UnsupportedDiagram(0, "empty diagram")
    p = _Parser()
    for n, raw in enumerate(text.split("\n"), start=1):
        p.feed(n, raw)
    m = p.m
    if m.initial is None:
        raise UnsupportedDiagram(0, "no initial state: add a line like `[*] --> FirstState` "
                                    "(is this a state diagram?)")
    if m.goal is not None and m.goal not in m.states:
        m.warnings.append(f"lean-goal {m.goal!r} is not a state in the diagram; ignoring it")
        m.goal = None
    return m
