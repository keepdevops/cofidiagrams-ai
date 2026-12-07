"""A local record of model calls: one JSON line each, no diagram or Lean text.

The file is plain text so it can be read and deleted by hand.
"""
from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone

logger = logging.getLogger("diagram_agent.engine.history")


def record(path: str, entry: dict) -> None:
    """Append one line. A history that cannot be written never fails a request."""
    try:
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps(entry) + "\n")
    except OSError as exc:
        logger.error("could not record the attempt in %s: %s", path, exc)


def record_calls(path: str, task: str, calls: list[tuple[str, float]],
                 verdicts: list[bool], checked: bool) -> None:
    """One line per (model, seconds) call. `verdicts` are the attempts' results,
    newest last; attempts made without a model come first, and a call with no
    attempt (the model gave nothing usable) counts as failed."""
    if not calls:
        return
    matched = ([False] * len(calls) + verdicts)[-len(calls):]
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    for (model, seconds), ok in zip(calls, matched):
        record(path, {"ts": now, "task": task, "model": model, "ok": ok,
                      "checked": checked, "seconds": round(seconds, 2)})
