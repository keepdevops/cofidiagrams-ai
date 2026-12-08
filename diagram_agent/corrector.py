"""Build and correct PlantUML diagrams via matrix-safe + a validation loop.

`fix(text)`:   validate -> if broken, ask the model to repair using the exact
               server error/line/type -> extract -> re-validate, up to MAX_ITERS.
`generate(d)`: produce a diagram from a description, then run the same loop.

Backed by a single local model through matrix-safe (matrix_client), so there is
no swarm/synthesis fragility. Fails loudly if matrix-safe is unreachable.
"""
from __future__ import annotations

import logging
import os
import time
from dataclasses import dataclass, field

from diagram_agent import prompts
from diagram_agent.convert import detect_format, to_plantuml
from diagram_agent.extract import (
    diagram_from_primed, extract_mermaid, mermaid_looks_valid, normalize_plantuml,
)
from diagram_agent.lean import UnsupportedDiagram, state_to_lean
from diagram_agent.lean.check import check_lean
from diagram_agent.lean.emit_user_props import HELPER_NAMES
from diagram_agent.engine.client import EngineClient, load_config
from diagram_agent.engine.compute.errors import EngineError
from diagram_agent.engine.compute.settings import DEFAULT_MODEL
from diagram_agent.engine.data import history
from diagram_agent.lean.fix_loop import extract_lean, fix_lean
from diagram_agent.lean.fixes import name_unlabeled
from diagram_agent.mixed_state import as_state
from diagram_agent.plantuml import ValidationResult
from diagram_agent.renderers.base import get_validator
from matrix_client import MatrixSafeClient, MatrixSafeError

logger = logging.getLogger("diagram_agent.corrector")

ENGINES = ("builtin", "matrix-safe")
AGENT_ERRORS = (MatrixSafeError, EngineError)  # the model could not be asked


@dataclass(frozen=True)
class Settings:
    engine: str = os.getenv("DIAGRAM_ENGINE", "") or "builtin"
    # The model (builtin) or matrix-safe agent file; "" takes the engine's default.
    agent: str = ""
    plantuml_server: str = os.getenv(
        "PLANTUML_SERVER", "http://127.0.0.1:8079"  # local only; never a public server
    ).rstrip("/")
    matrix_url: str = os.getenv("MATRIX_SAFE_URL", "http://127.0.0.1:8765").rstrip("/")
    # Pluggable validator backend (see diagram_agent/renderers): 'server' today;
    # 'bridge'/'client' land in later sprints. render_engine distinguishes
    # plantuml-server vs kroki for the 'server' backend.
    renderer: str = os.getenv("PLANTUML_RENDERER", "server")
    render_engine: str = os.getenv("RENDER_ENGINE", "plantuml-server")
    max_iters: int = int(os.getenv("MAX_ITERS", "4"))
    max_tokens: int = int(os.getenv("GEN_MAX_TOKENS", "1024"))
    temperature: float = float(os.getenv("GEN_TEMPERATURE", "0.2"))
    render_timeout: float = float(os.getenv("RENDER_TIMEOUT", "20"))
    # Lean checker service (diagram_agent/lean/check_service.py; compose profile `lean`).
    lean_url: str = os.getenv("LEAN_URL", "http://127.0.0.1:8780").rstrip("/")
    # A Lean file is far longer than a diagram: room for the whole fixed file.
    lean_max_tokens: int = int(os.getenv("LEAN_FIX_MAX_TOKENS", "4096"))

    def __post_init__(self) -> None:
        if self.engine not in ENGINES:
            raise ValueError(f"DIAGRAM_ENGINE must be one of {', '.join(ENGINES)}, not {self.engine!r}")
        if not self.agent:
            name = ("DIAGRAM_MODEL", DEFAULT_MODEL) if self.engine == "builtin" \
                else ("DIAGRAM_AGENT", "local-coder-14b.json")
            object.__setattr__(self, "agent", os.getenv(name[0], "") or name[1])


@dataclass
class Attempt:
    iteration: int
    diagram: str
    result: ValidationResult


@dataclass
class Transcript:
    ok: bool
    diagram: str
    attempts: list[Attempt] = field(default_factory=list)
    note: str | None = None
    warnings: list[str] = field(default_factory=list)  # non-fatal notes for the UI
    fixes: list[dict] = field(default_factory=list)    # lean4: suggested fixes (lean/fixes.py)
    fix_all: str | None = None                         # lean4: every unnamed arrow named

    @property
    def last_error(self) -> str | None:
        for a in reversed(self.attempts):
            if not a.result.ok:
                return a.result.error
        return None


class Corrector:
    def __init__(self, settings: Settings | None = None):
        self.s = settings or Settings()
        self.client = (EngineClient(load_config()) if self.s.engine == "builtin"
                       else MatrixSafeClient(base_url=self.s.matrix_url))
        self.validator = get_validator(self.s)
        self._calls: list[tuple[str, float]] = []  # (model, seconds) not yet recorded

    # -- public API ----------------------------------------------------------

    def health(self) -> dict:
        """Whether the model can be asked, and which models there are."""
        if self.s.engine == "builtin":
            found = self.client.health()
            return {**found, "agent": found["model"] or self.s.agent}
        state = {"agent": self.s.agent, "ready": True, "models": [], "groups": {}, "problem": None}
        try:
            self.client.health()
        except MatrixSafeError as exc:
            logger.warning("matrix-safe not ready: %s", exc)
            state.update(ready=False, problem=str(exc))
        return state

    def fix(self, text: str) -> Transcript:
        return self._recorded("fix", self._fix(text))

    def _fix(self, text: str) -> Transcript:
        if not text or not text.strip():
            raise ValueError("fix() requires non-empty diagram text")
        # Deterministic pre-pass: repair common artifacts (doubled quotes, packed
        # component lines) before touching the model. Trivially-broken diagrams
        # validate here in ~1ms with zero (slow) model calls.
        normalized = normalize_plantuml(text)
        result = self._validate(normalized)
        if result.ok:
            labelled, named = name_unlabeled(normalized)
            if named and (checked := self._validate(labelled)).ok:
                return Transcript(True, labelled, [Attempt(0, labelled, checked)],
                                  f"Named arrows that had no event ({', '.join(named)}). "
                                  "Rename them to what really happens.")
            note = ("Already valid; no fix needed." if normalized == text
                    else "Repaired by normalization; no model needed.")
            return Transcript(True, normalized, [Attempt(0, normalized, result)], note)
        states = as_state(normalized)
        if states and (checked := self._validate(states)).ok:
            return Transcript(True, states, [Attempt(0, states, checked)],
                              "It mixed component and state syntax: rectangle / component are now state. No model needed.")
        return self._loop(seed=normalized, initial=result)

    def generate(self, description: str, diagram_type: str | None = None) -> Transcript:
        return self._recorded("generate", self._generate(description, diagram_type))

    def _generate(self, description: str, diagram_type: str | None) -> Transcript:
        if not description or not description.strip():
            raise ValueError("generate() requires a non-empty description")
        diagram = self._ask(prompts.generate_prompt(description, diagram_type),
                            prompts.opener_for(diagram_type))
        if diagram is None:
            return Transcript(False, "", note="Model did not return a parseable diagram.")
        result = self._validate(diagram)
        attempts = [Attempt(1, diagram, result)]
        if result.ok:
            return Transcript(True, diagram, attempts, "Generated successfully.")
        t = self._loop(seed=diagram, initial=result, start_iter=2)
        t.attempts = attempts + t.attempts
        return t

    def convert(self, text: str, target: str = "plantuml", fmt: str | None = None) -> Transcript:
        task = target if target in ("mermaid", "state") else "convert"
        return self._recorded(task, self._convert(text, target, fmt))

    def _convert(self, text: str, target: str, fmt: str | None) -> Transcript:
        """Convert pasted content (markdown/json/yaml/…) into a diagram.

        target='plantuml' uses native wrapping (json/yaml) or a mind-map (markdown)
        when possible, else the model — then the validate/fix loop.
        target='mermaid' asks the model for Mermaid code (validated client-side)."""
        if not text or not text.strip():
            raise ValueError("convert() requires non-empty text")
        fmt = fmt or detect_format(text)

        if target == "mermaid":
            return self._convert_mermaid(text, fmt)
        if target == "lean4":
            return self._convert_lean(text)
        if target == "state":
            # Imported here: activity_state builds Transcripts, so it imports this module.
            from diagram_agent.activity_state import activity_to_state
            return activity_to_state(text, self._ask, self._validate, self.s.max_iters)

        if fmt == "plantuml":
            diagram = diagram_from_primed(text) or text
            result = self._validate(diagram)
            note = "Already PlantUML." if result.ok else "Already PlantUML, but it does not render; use Fix."
            return Transcript(result.ok, diagram, [Attempt(0, diagram, result)], note)
        native = to_plantuml(text, fmt)
        if native is None:  # no deterministic form — let the model convert
            diagram = self._ask(prompts.convert_prompt(text, fmt))
            if diagram is None:
                return Transcript(False, "", note=f"Could not convert {fmt} to a diagram.")
            native = diagram
        result = self._validate(native)
        attempts = [Attempt(1, native, result)]
        if result.ok:
            return Transcript(True, native, attempts, f"Converted {fmt} → PlantUML.")
        t = self._loop(seed=native, initial=result, start_iter=2)
        t.attempts = attempts + t.attempts
        return t

    def _convert_mermaid(self, text: str, fmt: str) -> Transcript:
        completion = self._call(prompts.mermaid_prompt(text, fmt), self.s.max_tokens)
        diagram = extract_mermaid(completion)
        if diagram is None:
            return Transcript(False, "", note=f"Could not convert {fmt} to Mermaid.")
        ok = mermaid_looks_valid(diagram)
        result = ValidationResult(ok, None if ok else "no recognizable Mermaid header")
        note = f"Converted {fmt} → Mermaid." if ok else "Produced Mermaid (unverified header)."
        return Transcript(ok, diagram, [Attempt(1, diagram, result)], note)

    def _convert_lean(self, text: str) -> Transcript:
        """PlantUML state diagram -> Lean 4, deterministic (no model, no renderer).
        An unsupported diagram is a failed result carrying the line, not an exception,
        so the UI can point at it; failing properties come back as warnings."""
        try:
            r = state_to_lean(text)
        except UnsupportedDiagram as exc:
            logger.error("Lean export rejected the diagram: %s", exc)
            res = ValidationResult(False, str(exc), exc.line or None)
            return Transcript(False, "", [Attempt(0, "", res)], f"Can't export to Lean: {exc}")
        proved = r.lean.count("\ntheorem ") - sum(f"\ntheorem {h} " in r.lean for h in HELPER_NAMES)
        mine = len(r.user_properties)
        note = (f"Converted to Lean 4: {proved} theorem(s) to check"
                + (f" ({mine} of your properties read)" if mine else "")
                + (f", {len(r.warnings)} warning(s)." if r.warnings else "."))
        return Transcript(True, r.lean, [Attempt(0, r.lean, ValidationResult(True))], note, r.warnings,
                          [f.as_dict() for f in r.fixes], r.fix_all)

    def lean_fix(self, source: str, should_stop=lambda: False) -> dict:
        """Model + Lean checker loop for a Lean file (lean/fix_loop.py). Raises
        AGENT_ERRORS / LeanCheckerError when a service is down (502)."""
        if not source or not source.strip():
            raise ValueError("lean_fix() requires non-empty Lean source")

        def ask(prompt: str) -> str | None:
            return extract_lean(self._call(prompt, self.s.lean_max_tokens))
        result = fix_lean(source, ask, lambda src: check_lean(src, self.s.lean_url), self.s.max_iters, should_stop)
        self._record("lean_fix", [a["ok"] for a in result["attempts"]])
        return result

    # -- internals -----------------------------------------------------------

    def _loop(self, *, seed: str, initial: ValidationResult, start_iter: int = 1) -> Transcript:
        current, result, best = seed, initial, seed
        attempts: list[Attempt] = []
        for i in range(start_iter, start_iter + self.s.max_iters):
            diagram = self._ask(prompts.fix_prompt(current, result),
                                prompts.opener_of_text(current))
            if diagram is None:
                attempts.append(Attempt(i, current, result))
                continue
            result, current, best = self._validate(diagram), diagram, diagram
            attempts.append(Attempt(i, diagram, result))
            if result.ok:
                return Transcript(True, diagram, attempts, f"Fixed after {i} attempt(s).")
        return Transcript(False, best, attempts,
                          f"Still invalid after {self.s.max_iters} attempt(s); "
                          "returning closest candidate.")

    def _ask(self, prompt: str, opener: str = "@startuml") -> str | None:
        """One model call. Reassembles the diagram using the primed `opener`.
        Propagates AGENT_ERRORS so outages surface (never silently empty)."""
        return diagram_from_primed(self._call(prompt, self.s.max_tokens), opener)

    def _call(self, prompt: str, max_tokens: int) -> str:
        started = time.monotonic()
        reply = self.client.generate(self.s.agent, prompt, temperature=self.s.temperature,
                                     max_tokens=max_tokens)
        model = getattr(self.client, "last_model", None) or self.s.agent
        self._calls.append((model, time.monotonic() - started))
        return reply

    def _recorded(self, task: str, transcript: Transcript) -> Transcript:
        self._record(task, [a.result.ok for a in transcript.attempts])
        return transcript

    def _record(self, task: str, verdicts: list[bool]) -> None:
        """Note which model did what. Mermaid is only header-checked here."""
        calls, self._calls = self._calls, []
        if calls:
            history.record_calls(load_config().history_path, task, calls, verdicts, task != "mermaid")

    def _validate(self, text: str) -> ValidationResult:
        return self.validator.validate(text)


__all__ = ["Corrector", "Settings", "Transcript", "Attempt", "MatrixSafeError", "EngineError", "AGENT_ERRORS"]
