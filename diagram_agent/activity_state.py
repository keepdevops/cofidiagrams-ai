"""Activity diagram (flowchart) -> flat state diagram, for the Lean export.

Deciding what the *states* of a flowchart are is a modelling judgement, so the
model drafts it. Everything around the model is deterministic:
- the input is repaired first (`:Loop {` braces etc.) and must look like an
  activity diagram, else ValueError (400) before any model call;
- every draft must pass the Lean export's own parser AND render, else the exact
  error goes back to the model (up to `max_iters` retries);
- the result is never presented as fact: review notes say it is model-made, which
  goal it picked, and which flowchart actions it doesn't obviously cover.
"""
from __future__ import annotations

import logging
import re
from typing import Callable

from diagram_agent import prompts
from diagram_agent.corrector import Attempt, Transcript
from diagram_agent.extract import normalize_plantuml
from diagram_agent.lean.model import UnsupportedDiagram
from diagram_agent.lean.parse_state import parse_state_diagram
from diagram_agent.plantuml import ValidationResult

logger = logging.getLogger("diagram_agent.activity_state")

Ask = Callable[[str], "str | None"]
Validate = Callable[[str], ValidationResult]

_ACTION_RE = re.compile(r"^\s*:(.*?);\s*$", re.M)
_ACTIVITY_RE = re.compile(r"^\s*(start|stop|end|repeat|if\s*\(|while\s*\(|fork|:.*;)\s*", re.M | re.I)
_WORD_RE = re.compile(r"[A-Za-z]{4,}")
_STOP = frozenset("with from that this then into when have will each start starts".split())


def _check(text: str, validate: Validate) -> ValidationResult:
    """Accepted only if the Lean export can read it and it renders."""
    try:
        parse_state_diagram(text)
    except UnsupportedDiagram as exc:
        return ValidationResult(False, f"{exc} (the state-diagram rules above)", exc.line or None)
    return validate(text)


def _words(text: str, identifiers: bool = False) -> set[str]:
    """Lower-case words cut to 5 letters (a crude stem). Identifiers (state / event
    names) are camelCase-split first; prose is not, so "WiFi" stays one word."""
    if identifiers:
        text = re.sub(r"([a-z])([A-Z])", r"\1 \2", text)
    return {w.lower()[:5] for w in _WORD_RE.findall(text) if w.lower() not in _STOP}


def review_notes(activity: str, state: str) -> list[str]:
    """What the user should check in a model-made state diagram."""
    notes = ["Made by the model from your flowchart: check every state and arrow against how "
             "the system really behaves before trusting the Lean proofs."]
    m = parse_state_diagram(state)
    if m.goal:
        notes.append(f"The model chose `' lean-goal: {m.goal}` as the state the system must always "
                     "get back to; change it if that's wrong.")
    else:
        notes.append("There is no `' lean-goal:` line: add one so the export can prove recovery.")
    vocab = _words(" ".join(m.states + m.events), identifiers=True) | _words(" ".join(m.labels.values()))
    missed = [a.strip() for a in _ACTION_RE.findall(activity) if _words(a) and not (_words(a) & vocab)]
    if missed:
        notes.append("Flowchart steps with no obvious state or event: "
                     + ", ".join(f"'{a}'" for a in missed[:8]) + ".")
    return notes + m.warnings


def activity_to_state(text: str, ask: Ask, validate: Validate, max_iters: int) -> Transcript:
    if not text or not text.strip():
        raise ValueError("activity_to_state() requires non-empty diagram text")
    activity = normalize_plantuml(text)  # repairs `:Loop {` style braces first
    try:
        parse_state_diagram(activity)
        return Transcript(True, text, [Attempt(0, text, ValidationResult(True))],
                          "Already a state diagram the Lean export accepts; no model needed.")
    except UnsupportedDiagram:
        pass  # expected for a flowchart: it is what we convert below
    if not _ACTIVITY_RE.search(activity):
        raise ValueError("Activity → State needs a PlantUML activity diagram (start, :action;, if, repeat …)")

    attempts: list[Attempt] = []
    best, result = None, None
    for i in range(1, max_iters + 2):  # first draft + max_iters retries
        prompt = (prompts.activity_state_prompt(activity) if best is None
                  else prompts.state_retry_prompt(activity, best, result.error or "rejected"))
        draft = ask(prompt)
        if draft is None:
            logger.error("activity->state: model returned no diagram (attempt %d)", i)
            attempts.append(Attempt(i, "", ValidationResult(False, "model returned no diagram")))
            continue
        best, result = draft, _check(draft, validate)
        attempts.append(Attempt(i, draft, result))
        if result.ok:
            return Transcript(True, draft, attempts,
                              f"Drafted a state diagram from the flowchart ({i} model call(s)); review it.",
                              review_notes(activity, draft))
        logger.error("activity->state attempt %d rejected: %s", i, result.error)
    if best is None:
        return Transcript(False, "", attempts, "The model did not return a diagram; try again.")
    return Transcript(False, best, attempts,
                      f"The model's state diagram was still not accepted after {len(attempts)} "
                      "attempt(s); showing the closest one. Fix it by hand or try again.")
