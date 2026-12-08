"""Shared pieces of flatten.py: the hierarchy as a tree of states, and the
lowered transition record."""
from __future__ import annotations

from dataclasses import dataclass, field

from diagram_agent.lean.model import Hierarchy, StateMachine


def _end_leaf(c: str, r: int) -> str:
    return f"{c}/[*]{r}"  # '/' can't appear in a parsed state name


@dataclass(frozen=True)
class _T:
    srcs: tuple[str, ...]
    dsts: tuple[str, ...]     # leaves/composites, or (FINAL,)
    event: str
    guard: str | None
    line: int
    completion: bool = False
    actions: tuple[str, ...] = ()


@dataclass
class _Tree:
    m: StateMachine
    h: Hierarchy
    parent: dict[str, tuple[str, int]] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self.parent = dict(self.h.parent)
        for c, r in self.h.final_scope.values():
            self.parent[_end_leaf(c, r)] = (c, r)

    def chain(self, n: str) -> list[str]:
        """n and its composite ancestors, outermost first."""
        out = [n]
        while out[0] in self.parent:
            out.insert(0, self.parent[out[0]][0])
        return out

    def regions_of(self, n: str) -> list:
        """The regions enclosing n, outermost first (None = top level)."""
        return [None] + [self.parent[x] for x in self.chain(n)[1:]]

    def scope_of(self, n: str, region) -> str:
        return next(x for x in self.chain(n) if self.parent.get(x) == region)

    def inside(self, n: str, anc: str) -> bool:
        return anc in self.chain(n)
