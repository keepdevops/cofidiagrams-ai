"""Prompt construction for the model.

Every builder returns a Prompt: its parts (system, user, and the start of the
assistant's answer) for the built-in agent, which lets each model apply its own
chat template, and as a string the ChatML that matrix-safe is sent unchanged.
The assistant turn is primed with a code fence so the model starts emitting the
diagram immediately.
"""
from __future__ import annotations

import re

from diagram_agent.plantuml import ValidationResult

# Niche diagram types whose opener is NOT @startuml. Generating these requires
# priming the assistant with the correct @start... token (the model cannot emit
# @startmindmap if the turn is primed with @startuml).
_NICHE_OPENERS = {
    "mindmap": "@startmindmap",
    "wbs": "@startwbs",
    "gantt": "@startgantt",
    "json": "@startjson",
    "yaml": "@startyaml",
}

# Per-type syntax reminders for forms the model gets wrong without an example.
_TYPE_HINTS = {
    "mindmap": "Mindmap syntax: write the root as '* Title', then each deeper level "
               "adds ONE asterisk ('** Branch', '*** Leaf'). Nesting is by asterisk "
               "count only — never use arrows, brackets, 'component' or 'node'. "
               "End with @endmindmap.",
    "wbs": "WBS syntax: '* Root', '** Child', '*** Leaf' by asterisk count; no "
           "arrows or brackets. End with @endwbs.",
}


def opener_for(diagram_type: str | None) -> str:
    """The @start... token to prime for a requested diagram type."""
    return _NICHE_OPENERS.get((diagram_type or "").strip().lower(), "@startuml")


def opener_of_text(text: str) -> str:
    """The @start... opener already present in a diagram (for fix priming)."""
    m = re.match(r"\s*(@start\w+)", text or "")
    return m.group(1) if m else "@startuml"

_SYSTEM = (
    "You are a PlantUML expert. Output exactly one valid PlantUML diagram inside a "
    "```plantuml code fence, starting with @startuml (or the type-specific "
    "@start...) and ending with the matching @end.... Follow these rules strictly:\n"
    "- No prose outside the diagram, no extra fences, no ellipses or TODOs.\n"
    "- Never use !define, !function, !procedure, or any macro — plain PlantUML only.\n"
    "- A container body (component/node/package/rectangle/folder/cloud { ... }) "
    "contains ONLY nested element declarations — never sentences, bullet points, or "
    "'- ' lines. Put any description in a separate `note` block, not inside a container.\n"
    "- Quote every name containing a space, '-' or '.', e.g. component \"llama-server\". "
    "Prefer `component \"Readable Name\" as alias` with a short alphanumeric alias.\n"
    "- Every `as <alias>` must be unique. One element declaration per line.\n"
    "- Declare each element exactly once. Prefer a flat structure; use nesting only "
    "for genuine containment, and never re-declare the same element inside another.\n"
    "- Never put a `[...]` annotation after a node/component name (e.g. NOT "
    "`node \"X\" as x [:3000]`). Put a port or address inside the quoted label, like "
    "`node \"React UI\\n:3000\" as ui`, or in a `note`."
)


class Prompt(str):
    """ChatML text that also keeps its parts. String methods return a plain str."""

    system: str
    user: str
    prefill: str

    def __new__(cls, system: str, user: str, prefill: str) -> "Prompt":
        self = super().__new__(cls, f"<|im_start|>system\n{system}<|im_end|>\n"
                                    f"<|im_start|>user\n{user}<|im_end|>\n"
                                    f"<|im_start|>assistant\n{prefill}")
        self.system, self.user, self.prefill = system, user, prefill
        return self


def _chatml_open(user: str, opener: str = "@startuml") -> Prompt:
    """A PlantUML instruction, with the answer primed by `opener`."""
    return Prompt(_SYSTEM, user, f"```plantuml\n{opener}\n")


def _chatml(user: str) -> Prompt:  # back-compat: standard @startuml priming
    return _chatml_open(user, "@startuml")


def generate_prompt(description: str, diagram_type: str | None = None) -> str:
    dt = (diagram_type or "").strip().lower()
    type_line = (
        f"Use a PlantUML {diagram_type} diagram.\n"
        if dt and dt not in ("generic", "unknown")
        else "Choose the most appropriate PlantUML diagram type.\n"
    )
    hint = _TYPE_HINTS.get(dt)
    if hint:
        type_line += hint + "\n"
    return _chatml_open(
        f"Create a PlantUML diagram for this request.\n{type_line}\n"
        f"Request:\n{description.strip()}",
        opener_for(dt),
    )


def fix_prompt(diagram: str, result: ValidationResult) -> str:
    err = result.error or "Unknown syntax error"
    line = f" (at line {result.error_line})" if result.error_line else ""
    type_hint = (
        f"The renderer parsed it as a '{result.assumed_type}' diagram. "
        if result.assumed_type else ""
    )
    return _chatml_open(
        "This PlantUML diagram fails to render. Rewrite it so it renders "
        "correctly, preserving the author's intent and all elements; fix only "
        f"what is necessary.\n{type_hint}Validation error: {err}{line}\n\n"
        f"Broken diagram:\n```plantuml\n{diagram.strip()}\n```",
        opener_of_text(diagram),
    )


def convert_prompt(text: str, fmt: str | None = None) -> str:
    return _chatml(
        f"Convert the following {fmt or 'text'} into the most appropriate PlantUML "
        "diagram (class, sequence, mindmap, component, ER, state, activity, etc.). "
        "Capture its structure and relationships faithfully.\n\n"
        f"Input:\n{text.strip()}"
    )


# Mermaid output uses its own ChatML (no PlantUML fence priming).
_MERMAID_SYSTEM = (
    "You are a Mermaid diagram expert. You output exactly one valid Mermaid diagram "
    "inside a ```mermaid code fence — starting with a Mermaid header such as "
    "flowchart, sequenceDiagram, classDiagram, stateDiagram-v2, erDiagram, or "
    "mindmap. No prose, no extra fences, no ellipses."
)


def mermaid_prompt(text: str, fmt: str | None = None) -> Prompt:
    src = fmt or "text"
    return Prompt(
        _MERMAID_SYSTEM,
        f"Convert the following {src} into the most appropriate "
        "Mermaid diagram, capturing its structure and relationships.\n\n"
        f"Input:\n{text.strip()}",
        "```mermaid\n",
    )


# The assistant turn is primed with "@startuml\n" — prepend it back to the
# model's completion before extracting, so the fence is complete.
PRIMED_PREFIX = "```plantuml\n@startuml\n"
MERMAID_PRIMED_PREFIX = "```mermaid\n"


# --- Activity diagram -> state diagram (for the Lean export) ----------------------

_STATE_RULES = (
    "Rules for the state diagram (a checker rejects anything else):\n"
    "- States are the situations the system is in or waits in, named in CamelCase "
    "without spaces, e.g. Connecting, Broadcasting.\n"
    "- Every flowchart step that takes time or can fail (booting, connecting, "
    "reconnecting, restarting, uploading, ...) becomes its own state, named for doing "
    "it (Restarting), with an event into it and an event out of it when it finishes. "
    "Never turn such a step into a self-loop like `Broadcasting --> Broadcasting`; a "
    "self-loop is only for retrying the same step, e.g. `Connecting --> Connecting : timeout`.\n"
    "- Do not drop steps: every `:action;` of the flowchart appears as a state or an event.\n"
    "- Every arrow is `Source --> Target : event` with ONE camelCase event name saying "
    "what happened, e.g. `Connecting --> Broadcasting : wifiUp`. No guards, no `/ action`.\n"
    "- Exactly one `[*] --> FirstState`. Use `State --> [*] : event` only where the "
    "flowchart really stops.\n"
    "- An if/else becomes one arrow per outcome, each with a different event. A loop "
    "becomes arrows back to an earlier state.\n"
    "- Flat only: no `state X { ... }` nesting, no `--` regions, no notes, no "
    "<<choice>>/<<fork>>, no history [H].\n"
    "- Add one comment line `' lean-goal: State` naming the normal operating state the "
    "system must always be able to get back to.\n"
    "- Keep the `title` if the flowchart has one.\n"
)

_STATE_EXAMPLE = (
    "Example. Flowchart:\n```plantuml\n@startuml\nstart\n:Boot;\n:Join network;\n"
    "repeat\n  :Serve requests;\n  if (network lost?) then (yes)\n    :Rejoin network;\n"
    "  endif\n  if (service crashed?) then (yes)\n    :Restart service;\n  endif\n"
    "repeat while (on?)\n@enduml\n```\nState diagram:\n```plantuml\n@startuml\n"
    "' lean-goal: Serving\n[*] --> Booting\nBooting --> Joining : booted\n"
    "Joining --> Serving : joined\nJoining --> Joining : joinTimeout\n"
    "Serving --> Joining : networkLost\nServing --> Restarting : serviceCrashed\n"
    "Restarting --> Serving : serviceRestarted\n@enduml\n```\n"
    "Note: Restart service is its own state, Restarting, not a loop on Serving.\n"
)


def _flow_name(lang: str) -> str:
    return "Mermaid flowchart" if lang == "mermaid" else "PlantUML activity diagram (a flowchart)"


def activity_state_prompt(activity: str, lang: str = "plantuml") -> str:
    return _chatml_open(
        f"Rewrite this {_flow_name(lang)} as a PlantUML state "
        "diagram of the same system, so its behaviour can be checked formally.\n"
        f"{_STATE_RULES}\n{_STATE_EXAMPLE}\n"
        f"Flowchart to rewrite:\n```{lang}\n{activity.strip()}\n```",
        "@startuml",
    )


def state_retry_prompt(activity: str, candidate: str, error: str, lang: str = "plantuml") -> str:
    return _chatml_open(
        f"You rewrote a {_flow_name(lang)} as a PlantUML state diagram, but the checker "
        f"rejected it: {error}\nFix that problem and follow the rules.\n{_STATE_RULES}\n"
        f"Flowchart:\n```{lang}\n{activity.strip()}\n```\n"
        f"Rejected state diagram:\n```plantuml\n{candidate.strip()}\n```",
        "@startuml",
    )


# --- Fixing a Lean file ------------------------------------------------------------

_LEAN_SYSTEM = (
    "You are an expert in Lean 4 (version 4.36). If the file starts with `import Mathlib…`, "
    "Mathlib is available (simp, omega, linarith, aesop, Finset, …); otherwise only core Lean "
    "is: never add an import. You fix Lean files so that Lean accepts them and proves every theorem. "
    "Rules:\n"
    "- Output the WHOLE corrected file inside one ```lean fence, nothing else.\n"
    "- Keep every theorem's name and statement exactly as it is; change only proofs, "
    "or definitions when the error is really in a definition.\n"
    "- Never use sorry, admit, native_decide, axiom, unsafe or implemented_by.\n"
    "- Facts about finite lists and small enumerations are best proved with "
    "`by decide +kernel`; use `by cases s <;> decide` for a fact about every constructor.\n"
    "- Change as little as possible."
)


def lean_fix_prompt(source: str, errors: list[str]) -> str:
    listed = "\n".join(f"- {e}" for e in errors)
    return Prompt(
        _LEAN_SYSTEM,
        f"Lean reports these problems:\n{listed}\n\n"
        f"Lean file:\n```lean\n{source.rstrip()}\n```",
        "```lean\n",
    )
