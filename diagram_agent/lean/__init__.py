"""PlantUML state diagram -> Lean 4 export.

    result = state_to_lean(plantuml_text)
    result.lean        # Lean 4 source (core only), always compiles
    result.warnings    # parser notes + properties that don't hold, for the UI
    result.properties  # [Property(name, holds, detail)]
    result.user_properties  # your `' property: …` lines, checked (user_props.py)
    result.fixes       # suggested fixes for the failing ones (fixes.py), never applied here
    result.fix_all     # the PlantUML with every unnamed arrow given an event, or None

Raises UnsupportedDiagram (a ValueError) for diagrams it can't represent.
"""
from __future__ import annotations

from dataclasses import dataclass, replace

from diagram_agent.lean.emit_lean import emit_lean
from diagram_agent.lean.fixes import Fix, name_unlabeled, suggest_fixes
from diagram_agent.lean.mermaid_state import fixed_mermaid, mermaid_kind, mermaid_state_to_plantuml
from diagram_agent.lean.model import StateMachine, UnsupportedDiagram
from diagram_agent.lean.parse_state import parse_state_diagram
from diagram_agent.lean.properties import Property, check_properties, find_witnesses
from diagram_agent.lean.user_props import UserProperty, check_user_properties


@dataclass(frozen=True)
class LeanResult:
    lean: str
    warnings: list[str]
    properties: list[Property]
    machine: StateMachine
    user_properties: list[UserProperty]
    fixes: list[Fix]
    fix_all: str | None


def state_to_lean(text: str) -> LeanResult:
    """PlantUML or Mermaid (stateDiagram-v2) state diagram -> Lean 4 + checks."""
    if mermaid_kind(text) == "state":
        puml = mermaid_state_to_plantuml(text)
        r = state_to_lean(puml)
        fixes = [replace(f, diagram=fixed_mermaid(text, puml, f.diagram)) for f in r.fixes]
        return replace(r, fixes=fixes, fix_all=None)  # naming works on PlantUML only
    if mermaid_kind(text) == "flowchart":
        raise UnsupportedDiagram(1, "this is a Mermaid flowchart: draft a state diagram from it first "
                                    "(Fix / Convert → Activity → State, or the Editor's Lean ✦)")
    machine = parse_state_diagram(text)
    props = check_properties(machine)
    mine = check_user_properties(machine)
    lean = emit_lean(machine, props, find_witnesses(machine), mine)  # may append naming warnings
    failing = [(f"{p.name}: {p.detail}", p) for p in props if not p.holds]
    failing += [(f"property (line {p.line}) '{p.text}' does not hold: {p.detail}", p) for p in mine if not p.holds]
    warnings = list(machine.warnings) + [w for w, _ in failing]
    named_text, named = name_unlabeled(text, every=True)
    return LeanResult(lean, warnings, props, machine, mine, suggest_fixes(text, machine, failing),
                      named_text if named else None)


__all__ = ["LeanResult", "Property", "UnsupportedDiagram", "UserProperty", "state_to_lean"]
