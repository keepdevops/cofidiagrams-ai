"""Bridge-side client for the Lean checker service (check_service.py).

`check_lean(source, url)` posts the Lean text to the service and adds a per-theorem
verdict, so the UI can show ✅/❌ next to each property. An unreachable checker is a
LeanCheckerError (the bridge answers 502), never a silent pass.
"""
from __future__ import annotations

import json
import logging
import re
import urllib.error
import urllib.request

from diagram_agent.lean.emit_user_props import HELPER_NAMES

logger = logging.getLogger("diagram_agent.lean.check")

_THEOREM_RE = re.compile(r"^theorem\s+(\S+)")


class LeanCheckerError(RuntimeError):
    """The Lean checker service could not be reached or answered badly."""


def theorem_results(source: str, messages: list[dict], timed_out: bool) -> list[dict]:
    """[{name, line, ok, message, helper}] for every top-level `theorem`; helper marks the
    supporting lemmas emitted for `never` properties (not a property themselves). An error belongs to
    a theorem when it falls between the theorem's line and the next top-level line.
    ok is None when Lean timed out (no verdict, not a pass)."""
    lines = source.split("\n")
    tops = [i + 1 for i, ln in enumerate(lines) if ln and not ln[0].isspace()]
    out = []
    for i, ln in enumerate(lines):
        m = _THEOREM_RE.match(ln)
        if not m:
            continue
        start = i + 1
        end = next((t for t in tops if t > start), len(lines) + 1)
        # An error, or a `sorry` warning: Lean accepts a sorry, but it proves nothing.
        errs = [e for e in messages if start <= e.get("line", 0) < end
                and (e.get("severity") == "error" or "sorry" in e.get("message", ""))]
        ok = None if timed_out else not errs
        out.append({"name": m.group(1), "line": start, "ok": ok,
                    "message": errs[0]["message"] if errs else None,
                    "helper": m.group(1) in HELPER_NAMES})
    return out


def check_lean(source: str, url: str, timeout: float = 150.0) -> dict:
    """POST to the checker; returns {ok, messages, theorems, seconds, timed_out}."""
    req = urllib.request.Request(f"{url.rstrip('/')}/check", json.dumps({"source": source}).encode(),
                                 {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            result = json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        logger.error("Lean checker HTTP %s: %s", exc.code, detail)
        raise LeanCheckerError(f"Lean checker at {url} answered HTTP {exc.code}: {detail}") from exc
    except (OSError, json.JSONDecodeError) as exc:
        logger.error("Lean checker unreachable at %s: %s", url, exc)
        raise LeanCheckerError(
            f"Lean checker unreachable at {url} ({exc}). Start it with "
            "`docker compose --profile lean up -d` (or scripts/docker-up.sh --lean).") from exc
    result["theorems"] = theorem_results(source, result.get("messages", []), result.get("timed_out", False))
    if any(t["ok"] is False for t in result["theorems"]):
        result["ok"] = False  # e.g. a `sorry`: compiles, but not proved
    return result
