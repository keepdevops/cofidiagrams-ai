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
from diagram_agent.lean.mermaid_state import (flowchart_has_stop, flowchart_steps, mermaid_kind,
                                              mermaid_state_to_plantuml, plantuml_state_to_mermaid)
from diagram_agent.lean.model import UnsupportedDiagram
from diagram_agent.lean.parse_state import parse_state_diagram
from diagram_agent.plantuml import ValidationResult

logger = logging.getLogger("diagram_agent.activity_state")

Ask = Callable[[str], "str | None"]
Validate = Callable[[str], ValidationResult]

_ACTION_RE = re.compile(r"^\s*:(.*?);\s*$", re.M)
_ACTIVITY_RE = re.compile(r"^\s*(start|stop|end|repeat|if\s*\(|while\s*\(|fork|:.*;)\s*", re.M | re.I)
_WORD_RE = re.compile(r"[A-Za-z]{4,}")
_STOP = frozenset("with from that this then into when have will each".split())
# Verbs that say "look at X" rather than "do X": covered when X is covered.
_RETRY_RE = re.compile(r"timeout|retry|again|tick|poll", re.I)  # a self-loop that just retries
_STOPS_RE = re.compile(r"^\s*(stop|end|kill|detach)\s*$", re.M | re.I)
_GENERIC = frozenset(w[:5] for w in "check checks wait waits monitor watch poll keep keeps handle".split())


def _check(text: str, validate: Validate) -> ValidationResult:
    """Accepted only if the Lean export can read it and it renders."""
    try:
        parse_state_diagram(text)
    except UnsupportedDiagram as exc:
        return ValidationResult(False, f"{exc} (the state-diagram rules above)", exc.line or None)
    return validate(text)


def _stems(text: str, identifiers: bool = False) -> list[str]:
    """Lower-case words cut to 5 letters (a crude stem), in order. Identifiers (state /
    event names) are camelCase-split first; prose is not, so "WiFi" stays one word.
    A leading "re" also yields the bare word: Reconnect ~ Connecting."""
    if identifiers:
        text = re.sub(r"([a-z])([A-Z])", r"\1 \2", text)
    out = []
    for w in (w.lower() for w in _WORD_RE.findall(text)):
        if w in _STOP:
            continue
        out.append(w[:5])
        if w.startswith("re") and len(w) > 5:
            out.append(w[2:7])
    return out


def _covered(action: str, vocab: set[str]) -> bool:
    """A step is covered when its verb (first word) is: 'Restart broadcasting' needs
    something about restarting, not just broadcasting. A generic verb (check, wait…)
    is covered by its subject instead. Steps with no usable words count as covered."""
    stems = _stems(action)
    if not stems:
        return True
    verb = stems[:2] if action.strip().lower().startswith("re") else stems[:1]
    if verb[0] in _GENERIC:
        return bool(set(stems[1:]) & vocab)
    return bool(set(verb) & vocab) or (len(stems) == 1 and stems[0] in vocab)


def review_notes(activity: str, state: str) -> list[str]:
    """What the user should check in a model-made state diagram."""
    notes = ["Made by the model from your flowchart: check every state and arrow against how "
             "the system really behaves before trusting the Lean proofs."]
    m = parse_state_diagram(state)
    if m.goal:
        notes.append(f"The model picked {m.goal} as the state the system must always get back to "
                     "(the lean-goal comment line in the drafted diagram); edit that line if it's wrong.")
    else:
        notes.append("No goal state is set, so the export can't prove recovery: add the comment line "
                     "' lean-goal: <State> to the diagram, naming the normal operating state.")
    vocab = set(_stems(" ".join(m.states + m.events), identifiers=True)) | set(_stems(" ".join(m.labels.values())))
    loops = [f"{t.src} --> {t.dst} : {t.event}" for t in m.transitions
             if t.src == t.dst and not _RETRY_RE.search(t.event)]
    if loops:
        notes.append("Self-loop(s): " + "; ".join(loops) + ". If that event starts a separate step "
                     "(a restart, a reconnect), make it its own state so the proofs cover it.")
    mermaid = mermaid_kind(activity) == "flowchart"
    stops = flowchart_has_stop(activity) if mermaid else bool(_STOPS_RE.search(activity))
    if m.finals and not stops:
        notes.append(f"The draft can stop ({', '.join(f'{s} --> [*]' for s in m.finals)}) but the "
                     "flowchart never stops: remove that arrow unless the device really halts.")
    steps = flowchart_steps(activity) if mermaid else _ACTION_RE.findall(activity)
    missed = [a.strip() for a in steps if not _covered(a, vocab)]
    if missed:
        notes.append("Flowchart steps with no obvious state or event: "
                     + ", ".join(f"'{a}'" for a in missed[:8]) + ".")
    return notes + m.warnings


def activity_to_state(text: str, ask: Ask, validate: Validate, max_iters: int) -> Transcript:
    if not text or not text.strip():
        raise ValueError("activity_to_state() requires non-empty diagram text")
    kind = mermaid_kind(text)
    lang = "mermaid" if kind else "plantuml"
    activity = text.strip() if kind else normalize_plantuml(text)  # repairs `:Loop {` braces first
    try:
        parse_state_diagram(mermaid_state_to_plantuml(text) if kind == "state" else activity)
        return Transcript(True, text, [Attempt(0, text, ValidationResult(True))],
                          "Already a state diagram the Lean export accepts; no model needed.")
    except UnsupportedDiagram:
        pass  # expected for a flowchart: it is what we convert below
    if kind == "state":
        raise ValueError("This Mermaid state diagram can't be exported as it is; Convert to Lean shows why")
    if kind is None and not _ACTIVITY_RE.search(activity):
        raise ValueError("Activity → State needs a flowchart: a PlantUML activity diagram "
                         "(start, :action;, if, repeat …) or a Mermaid flowchart")

    attempts: list[Attempt] = []
    best, result = None, None
    for i in range(1, max_iters + 2):  # first draft + max_iters retries
        prompt = (prompts.activity_state_prompt(activity, lang) if best is None
                  else prompts.state_retry_prompt(activity, best, result.error or "rejected", lang))
        draft = ask(prompt)
        if draft is None:
            logger.error("activity->state: model returned no diagram (attempt %d)", i)
            attempts.append(Attempt(i, "", ValidationResult(False, "model returned no diagram")))
            continue
        best, result = draft, _check(draft, validate)
        attempts.append(Attempt(i, draft, result))
        if result.ok:
            notes = review_notes(activity, draft)
            if kind:  # answer in the user's own language
                draft = plantuml_state_to_mermaid(draft)
            return Transcript(True, draft, attempts,
                              f"Drafted a state diagram from the flowchart ({i} model call(s)); review it.",
                              notes)
        logger.error("activity->state attempt %d rejected: %s", i, result.error)
    if best is None:
        return Transcript(False, "", attempts, "The model did not return a diagram; try again.")
    return Transcript(False, best, attempts,
                      f"The model's state diagram was still not accepted after {len(attempts)} "
                      "attempt(s); showing the closest one. Fix it by hand or try again.")
