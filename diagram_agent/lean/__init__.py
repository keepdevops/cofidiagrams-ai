"""PlantUML state diagram -> Lean 4 export.

    result = state_to_lean(plantuml_text)
    result.lean        # Lean 4 source (core only), always compiles
    result.warnings    # parser notes + properties that don't hold, for the UI
    result.properties  # [Property(name, holds, detail)]

Raises UnsupportedDiagram (a ValueError) for diagrams it can't represent.
"""
from __future__ import annotations

from dataclasses import dataclass

from diagram_agent.lean.emit_lean import emit_lean
from diagram_agent.lean.model import StateMachine, UnsupportedDiagram
from diagram_agent.lean.parse_state import parse_state_diagram
from diagram_agent.lean.properties import Property, check_properties, find_witnesses


@dataclass(frozen=True)
class LeanResult:
    lean: str
    warnings: list[str]
    properties: list[Property]
    machine: StateMachine


def state_to_lean(text: str) -> LeanResult:
    machine = parse_state_diagram(text)
    props = check_properties(machine)
    lean = emit_lean(machine, props, find_witnesses(machine))  # may append naming warnings to machine.warnings
    warnings = list(machine.warnings) + [f"{p.name}: {p.detail}" for p in props if not p.holds]
    return LeanResult(lean, warnings, props, machine)


__all__ = ["LeanResult", "Property", "UnsupportedDiagram", "state_to_lean"]
