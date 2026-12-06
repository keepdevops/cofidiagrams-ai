"""AI fix loop for a Lean file: Lean's errors go to the model, every draft passes
the guards (guard.py) before Lean sees it, and success means Lean itself accepts
the file with every theorem proved (no `sorry`). Nothing here talks to a network:
`ask` (prompt -> Lean text or None) and `check` (source -> check_lean() result)
are passed in, so the loop is tested with scripted stand-ins.

Result: {ok, source, candidate, attempts: [{iteration, ok, rejected, errors}],
note, warnings}. On failure `source` is the original, untouched; `candidate` is
the closest draft Lean saw, for the user to inspect, never applied silently.
"""
from __future__ import annotations

import logging
from typing import Callable

from diagram_agent import prompts
from diagram_agent.lean.guard import check_candidate

logger = logging.getLogger("diagram_agent.lean.fix_loop")
_MAX_ERRORS = 8


def extract_lean(completion: str | None) -> str | None:
    """The Lean file from a completion primed with "```lean\\n" (or fenced itself)."""
    if not completion:
        return None
    text = completion
    if text.lstrip().startswith("```"):
        text = text.lstrip().split("\n", 1)[1] if "\n" in text.lstrip() else ""
    text = text.split("```", 1)[0]
    return text if text.strip() else None


def accepted(result: dict) -> bool:
    """Lean exits clean AND no theorem is unproved (a `sorry` is only a warning)."""
    return bool(result.get("ok")) and all(t.get("ok") is not False for t in result.get("theorems", []))


def error_lines(result: dict) -> list[str]:
    if result.get("timed_out"):
        return ["Lean timed out: simplify the proofs (prefer `by decide +kernel` on small lists)"]
    out = [f"line {m.get('line', 0)}: {m.get('message', '').strip()}" for m in result.get("messages", [])
           if m.get("severity") == "error" or "sorry" in m.get("message", "")]
    out += [f"theorem `{t['name']}` (line {t['line']}): {t.get('message') or 'not proved'}"
            for t in result.get("theorems", []) if t.get("ok") is False
            and not any(f"line {t['line']}" in e for e in out)]
    return out[:_MAX_ERRORS] or ["Lean did not accept the file"]


def fix_lean(source: str, ask: Callable[[str], "str | None"], check: Callable[[str], dict],
             max_iters: int, should_stop: Callable[[], bool] = lambda: False) -> dict:
    """`should_stop` is asked before each model call: True (the user cancelled)
    ends the loop early with the original file, so no model time is wasted."""
    first = check(source)
    if accepted(first):
        return {"ok": True, "source": source, "candidate": None, "attempts": [], "warnings": [],
                "note": "Lean already accepts this file; nothing to fix."}
    current, errors = source, error_lines(first)
    attempts: list[dict] = []
    candidate, warnings = None, []
    for i in range(1, max_iters + 1):
        if should_stop():
            logger.warning("lean fix stopped before attempt %d: the client went away", i)
            return {"ok": False, "source": source, "candidate": candidate, "attempts": attempts,
                    "warnings": [], "cancelled": True,
                    "note": "Lean fix cancelled; your file is unchanged."}
        draft = ask(prompts.lean_fix_prompt(current, errors))
        if draft is None:
            logger.error("lean fix attempt %d: model returned no Lean code", i)
            attempts.append({"iteration": i, "ok": False, "rejected": False, "errors": ["model returned no Lean code"]})
            continue
        problems, notes = check_candidate(source, draft)
        if problems:
            logger.error("lean fix attempt %d rejected by the guards: %s", i, problems)
            attempts.append({"iteration": i, "ok": False, "rejected": True, "errors": problems})
            errors = ["Your previous answer was rejected: " + p for p in problems]
            continue
        result = check(draft)
        ok = accepted(result)
        attempts.append({"iteration": i, "ok": ok, "rejected": False, "errors": [] if ok else error_lines(result)})
        current, candidate, warnings = draft, draft, notes
        if ok:
            return {"ok": True, "source": draft, "candidate": None, "attempts": attempts, "warnings": warnings,
                    "note": f"Fixed after {i} model call(s): Lean accepts the file and proves every theorem."}
        errors = error_lines(result)
        logger.error("lean fix attempt %d still failing: %s", i, errors[:2])
    warnings = [f"Closest draft (not applied): {w}" for w in warnings]
    return {"ok": False, "source": source, "candidate": candidate, "attempts": attempts, "warnings": warnings,
            "note": f"Lean fix: not fixed after {len(attempts)} attempt(s); your file is unchanged. "
                    "The remaining errors are listed; fix them by hand or try again."}
