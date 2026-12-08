"""Any diagram -> a code draft from the model. Nothing here checks the code: the
reply says so (`checked: false`), unlike /api/code, which compiles and proves."""
from __future__ import annotations

import logging
import re
import time

from diagram_agent.codegen import SLOTS, Busy
from diagram_agent.corrector import Corrector, Settings
from diagram_agent.engine.client import load_config
from diagram_agent.engine.data import history

logger = logging.getLogger("diagram_agent.code_draft")

_NAMES = {"python": ("Python", "py"), "cpp": ("C++", "cpp"), "rust": ("Rust", "rs"),
          "go": ("Go", "go"), "bash": ("Bash", "sh"),
          "lean": ("Lean 4", "lean")}
_FENCE_RE = re.compile(r"```[^\n]*\n(.*?)(?:```|\Z)", re.DOTALL)


class NoCode(RuntimeError):
    """The model answered without any code."""


def extract_code(reply: str) -> str:
    """The first fenced block, or the whole reply when it has no fence."""
    found = _FENCE_RE.search(reply)
    code = (found.group(1) if found else reply).strip("\n")
    return f"{code}\n" if code.strip() and code.strip() != "```" else ""


def _prompt(source: str, language: str) -> str:
    extra = "Use core Lean 4 only (no Mathlib). " if language == "lean" else ""
    return (f"{extra}Write {_NAMES[language][0]} code that carries out the diagram below.\n"
            "Rules: use the names in the diagram; one function or type for each part of it; "
            "where the diagram does not say how something is done, leave a TODO comment instead "
            "of inventing it. Reply with one code block and nothing else.\n\n"
            f"Diagram:\n{source}")


def draft_code(source: str, language: str, settings: Settings) -> dict:
    """The /api/code/draft reply. Raises Busy, NoCode, or the model's own errors."""
    if not SLOTS.acquire(blocking=False):
        raise Busy("the bridge is busy with other code: try again in a moment")
    try:
        client = Corrector(settings).client
        started = time.monotonic()
        reply = client.generate(settings.agent, _prompt(source, language),
                                temperature=settings.temperature, max_tokens=settings.lean_max_tokens)
        model = getattr(client, "last_model", None) or settings.agent
        code = extract_code(reply)
        history.record_calls(load_config().history_path, "code_draft",
                             [(model, time.monotonic() - started)], [bool(code)], False)
        if not code:
            logger.error("%s returned no code for a %s draft", model, language)
            raise NoCode(f"the model ({model}) returned no code: try again")
        return {"code": code, "filename": f"draft.{_NAMES[language][1]}", "language": language,
                "checked": False, "model": model}
    finally:
        SLOTS.release()
