"""Typed model of a flat PlantUML state machine, shared by the parser and the Lean emitter."""
from __future__ import annotations

from dataclasses import dataclass, field

FINAL = "[*]"  # pseudo-state target of `S --> [*]`


class UnsupportedDiagram(ValueError):
    """The diagram uses a construct the Lean export can't represent faithfully.

    Raised instead of silently dropping it. Subclasses ValueError so the bridge
    answers 400 with this message. `line` is 1-based in the submitted text; 0 means
    the problem is the diagram as a whole (e.g. no initial state)."""

    def __init__(self, line: int, reason: str) -> None:
        self.line = line
        self.reason = reason
        super().__init__(f"line {line}: {reason}" if line else reason)


@dataclass(frozen=True)
class Transition:
    src: str
    dst: str            # a state name, or FINAL for `S --> [*]`
    event: str          # 'tau' when the arrow had no label
    guard: str | None   # text inside [...] in the label, kept for documentation only
    line: int


@dataclass
class StateMachine:
    states: list[str] = field(default_factory=list)        # first-seen order, no pseudo-states
    labels: dict[str, str] = field(default_factory=dict)   # state -> display name (`state "X" as S`)
    events: list[str] = field(default_factory=list)        # first-seen order
    transitions: list[Transition] = field(default_factory=list)
    initial: str | None = None
    finals: list[str] = field(default_factory=list)        # states with a `S --> [*]` transition
    title: str | None = None
    goal: str | None = None                                # from a `' lean-goal: S` comment
    property_lines: list[tuple[int, str]] = field(default_factory=list)  # `' property: …` (line, text)
    warnings: list[str] = field(default_factory=list)

    def add_state(self, name: str) -> None:
        if name != FINAL and name not in self.states:
            self.states.append(name)

    def add_event(self, name: str) -> None:
        if name not in self.events:
            self.events.append(name)
