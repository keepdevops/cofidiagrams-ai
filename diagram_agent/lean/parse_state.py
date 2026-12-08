"""Parse a flat PlantUML state diagram into a StateMachine.

Supported: `[*] --> S`, `S --> [*]`, `A --> B : event [guard] / action` with any
arrow style (`->`, `-->`, `-[#red]->`, `-down->`, reversed `<--`),
`state "Long" as S`, `state S`, `S : description`, single- and multi-line notes,
title, skinparam/hide/show/direction lines, `'` and `/' '/` comments.

Hierarchy (recorded in a Hierarchy, lowered by flatten.py): composite states
`state X { … }` at any depth, concurrent regions `--`/`||` inside them, a region's
own `[*] --> S` start and `S --> [*]` final, and `<<choice>>`/`<<fork>>`/`<<join>>`.
A state belongs to the composite where it is first mentioned.

Rejected loudly (UnsupportedDiagram with the line): history `[H]`, other
stereotypes, `!include`, unbalanced braces, and any line not understood. Nothing
is silently dropped, because a missing transition would make a proof meaningless.
"""
from __future__ import annotations

import re

from diagram_agent.lean.flatten import flatten
from diagram_agent.lean.labels import activity_problem, label_problem, split_label
from diagram_agent.lean.model import FINAL, Hierarchy, StateMachine, Transition, UnsupportedDiagram

_NODE = r'(\[\*\]|"[^"]+"|[\w.]+)'
_TRANSITION_RE = re.compile(rf'^{_NODE}\s*(-[^\s<>]*>|<[^\s<>]*-)\s*{_NODE}\s*(?::\s*(.*))?$')
_STATE_AS_RE = re.compile(r'^state\s+"([^"]+)"\s+as\s+([\w.]+)')
_STATE_AS_REV_RE = re.compile(r'^state\s+([\w.]+)\s+as\s+"([^"]+)"')
_STATE_RE = re.compile(r'^state\s+("[^"]+"|[\w.]+)')
_DESCRIPTION_RE = re.compile(r'^("[^"]+"|[\w.]+)\s*:')
_STEREOTYPE_RE = re.compile(r"<<\s*(\w+)\s*>>")
_GOAL_RE = re.compile(r"^'\s*lean-goal\s*:\s*(.+?)\s*$", re.IGNORECASE)
_PROPERTY_RE = re.compile(r"^'\s*property\s*:\s*(.*?)\s*$", re.IGNORECASE)
_HYPHEN_NAME_RE = re.compile(r"[\w.]+(?:-[\w.]+)+")
_PSEUDO = ("choice", "fork", "join")
START_LABEL = "a label on a [*] start arrow isn't supported in code generation"
_IGNORED_PREFIXES = ("skinparam ", "hide ", "show ", "scale ", "caption ", "header ",
                     "footer ", "left to right direction", "top to bottom direction",
                     "!theme", "!pragma", "@start", "@end")
_BLOCKS = {"legend": re.compile(r"^end\s*legend\b", re.I),
           "note": re.compile(r"^end\s*note\b", re.I)}


def _unquote(name: str) -> str:
    return name[1:-1].strip() if name.startswith('"') else name


class _Parser:
    def __init__(self) -> None:
        self.m = StateMachine()
        self.h = Hierarchy()
        self.scope: list[list] = []  # open composites, innermost last: [name, region, line]
        self.first_line = self.h.mentioned
        self.warned: set[str] = set()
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
                self.m.goal_line = n
            prop = _PROPERTY_RE.match(line)
            if prop:  # interpreted by user_props.py, which reports bad ones with this line
                self.m.property_lines.append((n, prop.group(1)))
            return
        if "[H" in line:
            raise UnsupportedDiagram(n, "history states ([H]) aren't supported in the Lean export")
        if line in ("--", "||"):
            if not self.scope:
                raise UnsupportedDiagram(n, "concurrent regions (-- / ||) need an enclosing composite "
                                            "state: put them inside `state X { … }`")
            self.scope[-1][1] += 1
            self.h.regions[self.scope[-1][0]] += 1
            return
        if line == "}":
            if not self.scope:
                raise UnsupportedDiagram(n, "this } closes no composite state")
            self.scope.pop()
            return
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
            self._mention(_unquote(d.group(1)), n)
            self._block(n, activity_problem(line[d.end():]))
            return
        hy = _HYPHEN_NAME_RE.search(line)
        if hy:
            name = hy.group(0)
            raise UnsupportedDiagram(n, f"PlantUML doesn't accept '-' in a state name: quote it "
                                        f"(\"{name}\") or use {name.replace('-', '_')}")
        raise UnsupportedDiagram(n, f"line not understood as state-diagram syntax: {line!r}")

    def _block(self, n: int, problem: str | None) -> None:
        """Fine for Lean and the website, but code generation must refuse it."""
        if problem:
            self.m.blockers.append((n, problem))

    def _mention(self, name: str, n: int = 0) -> None:
        """Add a state; on first mention it belongs to the innermost open composite."""
        if name != FINAL and name not in self.m.states:
            self.first_line[name] = n
            if self.scope:
                self.h.parent[name] = (self.scope[-1][0], self.scope[-1][1])
        self.m.add_state(name)

    def _check_scope(self, n: int, name: str) -> None:
        """Warn when a block uses, as its own, a state first used outside it: like
        PlantUML, the state stays where it was first mentioned."""
        if not self.scope or name not in self.m.states or name in self.warned:
            return
        here = (self.scope[-1][0], self.scope[-1][1])
        if self.h.parent.get(name) != here and name not in (c[0] for c in self.scope):
            self.warned.add(name)
            self.m.warnings.append(f"line {n}: {name} was first used outside {here[0]} (line "
                                   f"{self.first_line.get(name, 0)}), so it is not inside {here[0]}; "
                                   f"mention it inside the braces first if it belongs there")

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
        opens = line.rstrip().endswith("{")
        if opens:
            line = line.rstrip()[:-1].rstrip()
        stereo = _STEREOTYPE_RE.search(line)
        kind = stereo.group(1).lower() if stereo else None
        if stereo and kind not in _PSEUDO:
            raise UnsupportedDiagram(n, f"<<{stereo.group(1)}>> states aren't supported in the Lean export "
                                        f"(supported: <<choice>>, <<fork>>, <<join>>)")
        line = _STEREOTYPE_RE.sub("", line).rstrip()
        if m := _STATE_AS_RE.match(line):
            label, name = m.group(1), m.group(2)
        elif m := _STATE_AS_REV_RE.match(line):
            name, label = m.group(1), m.group(2)
        elif m := _STATE_RE.match(line):
            name = _unquote(m.group(1))
            label = None
        else:
            raise UnsupportedDiagram(n, f"state declaration not understood: {line!r}")
        self._check_scope(n, name)
        self._mention(name, n)
        self._block(n, activity_problem(line[m.end():].lstrip().removeprefix(":")))
        if label:
            self.m.labels[name] = label
        if kind:
            self.h.pseudo[name] = kind
        if opens:
            self.h.composites[name] = n
            self.h.regions[name] = 1
            self.scope.append([name, 0, n])

    def _transition(self, n: int, m: re.Match) -> None:
        left, arrow, right, label = m.group(1), m.group(2), m.group(3), m.group(4)
        src, dst = _unquote(left), _unquote(right)
        if arrow.startswith("<"):
            src, dst = dst, src
        if src == FINAL:
            if dst == FINAL:
                raise UnsupportedDiagram(n, "[*] --> [*] has no state to start in")
            if (label or "").strip():
                self._block(n, START_LABEL)
            if self.scope:
                key = (self.scope[-1][0], self.scope[-1][1])
                if key in self.h.initials:
                    raise UnsupportedDiagram(n, f"more than one initial state in {key[0]} "
                                                f"({self.h.initials[key][0]}, {dst})")
                self._mention(dst, n)
                if self.h.parent.get(dst) != key:
                    raise UnsupportedDiagram(n, f"{key[0]}'s [*] start {dst} is outside {key[0]}: it was "
                                                f"first used on line {self.first_line.get(dst, 0)}; mention "
                                                f"it first inside `state {key[0]} {{ … }}`")
                self.h.initials[key] = (dst, n)
                return
            if self.m.initial not in (None, dst):
                raise UnsupportedDiagram(n, f"more than one initial state ({self.m.initial}, {dst})")
            self.m.initial = dst
            self.m.add_state(dst)
            return
        event, guard, action = split_label(label)
        self._block(n, label_problem(label))
        auto = not event
        if auto:
            event = "tau"
            self.m.warnings.append(f"line {n}: {src} → {dst} has no event label; using 'tau'")
        self._check_scope(n, src)
        self._mention(src, n)
        self._mention(dst, n)
        self.m.add_event(event)
        if dst == FINAL and self.scope:
            self.h.final_scope[n] = (self.scope[-1][0], self.scope[-1][1])
        elif dst == FINAL and src not in self.m.finals:
            self.m.finals.append(src)
        self.m.transitions.append(Transition(src, dst, event, guard, n, action, auto))


def parse_hierarchy(text: str) -> tuple[StateMachine, Hierarchy]:
    """Read every line: the flat machine as written plus its Hierarchy. Raises UnsupportedDiagram."""
    if not isinstance(text, str) or not text.strip():
        raise UnsupportedDiagram(0, "empty diagram")
    p = _Parser()
    for n, raw in enumerate(text.split("\n"), start=1):
        p.feed(n, raw)
    if p.scope:
        name, _, line = p.scope[-1]
        raise UnsupportedDiagram(line, f"composite state {name} {{ is never closed (missing }})")
    return p.m, p.h


def parse_state_diagram(text: str) -> StateMachine:
    """Parse `text` (with or without @startuml/@enduml). Raises UnsupportedDiagram."""
    m, h = parse_hierarchy(text)
    if m.initial is None:
        raise UnsupportedDiagram(0, "no initial state: add a line like `[*] --> FirstState` "
                                    "(is this a state diagram?)")
    if not h.is_flat():
        m = flatten(m, h)
    if m.goal is not None and m.goal not in m.states:
        m.goal = m.flat_name(m.goal, m.goal_line, "lean-goal") or m.goal
    if m.goal is not None and m.goal not in m.states:
        m.warnings.append(f"lean-goal {m.goal!r} is not a state in the diagram; ignoring it")
        m.goal = None
    return m
