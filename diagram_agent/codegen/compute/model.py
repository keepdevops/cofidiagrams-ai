"""What a state diagram means for code, as plain numbers plus name lists."""
from __future__ import annotations

from dataclasses import dataclass

ERROR = "error"   # an outcome: the step cannot be decided
END = "[*]"       # the end state's name; no diagram state can be called this


@dataclass(frozen=True)
class Arrow:
    sources: tuple[tuple[str, ...], ...]  # per source: its ancestors..., itself
    conditional: bool
    line: int


@dataclass(frozen=True)
class Candidate:
    """Arrows that can be taken together from one state on one event."""
    fired: tuple[int, ...]    # indexes into Reading.arrows
    needs: tuple[int, ...]    # condition ids that must all be true
    dst: int
    actions: tuple[int, ...]  # in diagram line order


@dataclass(frozen=True)
class Reading:
    states: tuple[str, ...]
    events: tuple[str, ...]
    conditions: tuple[str, ...]
    actions: tuple[str, ...]
    initial: int
    title: str | None
    arrows: tuple[Arrow, ...]
    moves: dict[tuple[int, int], tuple[Candidate, ...]]  # (state, event)
    auto: dict[int, tuple[Candidate, ...]]               # arrows with no event
    must_move: frozenset[int]                            # a choice is active here
    warnings: tuple[str, ...]
    active: tuple[tuple[str, ...], ...] = ()             # per state: the drawn states it is in


@dataclass(frozen=True)
class Move:
    dst: int
    actions: tuple[int, ...]


Outcome = Move | None | str  # None: stay put; str: ERROR


@dataclass(frozen=True)
class Table:
    conds: tuple[int, ...]
    outcomes: tuple[Outcome, ...]  # index bit i = conds[i] is true


@dataclass(frozen=True)
class Tables:
    moves: dict[tuple[int, int], Table]
    auto: dict[int, Table]


@dataclass(frozen=True)
class Case:
    state: int              # -1 with event -1: the start
    event: int
    true: tuple[int, ...]   # conditions answered yes
    want: Move | None       # resting state and actions; None: an error


@dataclass(frozen=True)
class Walk:
    """One step, state by state."""
    path: tuple[int, ...]     # states entered, in order; the last is where it rests
    actions: tuple[int, ...]
    need: int | None = None   # a condition to answer before it can go on
    error: bool = False
