"""The line format every generated program speaks in --check and --names mode."""
from __future__ import annotations

from diagram_agent.codegen.compute.model import Case, Reading


def _ids(values: tuple[int, ...]) -> str:
    return ",".join(map(str, values)) or "-"


def case_lines(cases: list[Case]) -> str:
    return "\n".join(f"{c.state} {c.event} {_ids(c.true)}" for c in cases)


def expected_lines(cases: list[Case]) -> list[str]:
    return ["error" if c.want is None else f"{c.want.dst} {_ids(c.want.actions)}" for c in cases]


def name_lines(r: Reading) -> list[str]:
    groups = (("S", r.states), ("E", r.events), ("C", r.conditions), ("A", r.actions))
    return [f"{tag} {name}" for tag, names in groups for name in names]
