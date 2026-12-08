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


class MissingStart(UnsupportedDiagram):
    """A composite (region) is entered without a target and has no `[*] -->`."""

    def __init__(self, line: int, reason: str, composite: str, region: int) -> None:
        super().__init__(line, reason)
        self.composite = composite
        self.region = region


@dataclass(frozen=True)
class Transition:
    src: str
    dst: str            # a state name, or FINAL for `S --> [*]`
    event: str          # 'tau' when the arrow had no label
    guard: str | None   # text inside [...] in the label, kept for documentation only
    line: int
    action: str | None = None  # text after '/', used by code generation
    auto: bool = False         # drawn with no event ('tau' is only its name)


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
    goal_line: int = 0                                     # line of the `' lean-goal:` comment
    blockers: list[tuple[int, str]] = field(default_factory=list)  # (line, why no code)
    # Set only for flattened (hierarchical) diagrams, see flatten.py:
    origin: dict[str, str] = field(default_factory=dict)        # flat state -> diagram state name
    members: dict[str, list[str]] = field(default_factory=dict)  # diagram state -> flat states where active

    def add_state(self, name: str) -> None:
        if name != FINAL and name not in self.states:
            self.states.append(name)

    def add_event(self, name: str) -> None:
        if name not in self.events:
            self.events.append(name)

    def flat_name(self, name: str, line: int, what: str) -> str | None:
        """A diagram state name in a flattened machine: its one flat state, an
        UnsupportedDiagram when it flattens to several, None when unknown."""
        flats = self.members.get(name)
        if not flats:
            return None
        if len(flats) > 1:
            raise UnsupportedDiagram(line, f"{what} names {name!r}, which is active in several Lean states "
                                           f"({', '.join(flats)}): it is a composite state or sits in a "
                                           f"concurrent region, so name one of those states instead")
        return flats[0]


@dataclass
class Hierarchy:
    """What a flat StateMachine can't say: composite states, their concurrent
    regions, each region's `[*]` start and finals, and fork/join pseudo-states.
    Filled by the parser; lowered by flatten.py. Empty for flat diagrams."""
    parent: dict[str, tuple[str, int]] = field(default_factory=dict)  # state -> (composite, region)
    composites: dict[str, int] = field(default_factory=dict)          # composite -> line of `state X {`
    regions: dict[str, int] = field(default_factory=dict)             # composite -> region count (>= 1)
    initials: dict[tuple[str, int], tuple[str, int]] = field(default_factory=dict)  # (C, r) -> (state, line)
    final_scope: dict[int, tuple[str, int]] = field(default_factory=dict)  # transition line -> (C, r)
    pseudo: dict[str, str] = field(default_factory=dict)              # state -> choice | fork | join
    mentioned: dict[str, int] = field(default_factory=dict)            # state -> line first named

    def is_flat(self) -> bool:
        """A choice is an ordinary (transient) state, so it alone keeps a diagram flat."""
        return not self.composites and all(k == "choice" for k in self.pseudo.values())
