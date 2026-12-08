"""Ask the Lean checker to confirm the expected answers. Anything short of a proof
is "not confirmed"; only a proof that an answer is wrong is "disagrees"."""
from __future__ import annotations

import json
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass

from diagram_agent.codegen.compute.cases import CASE_CAP
from diagram_agent.codegen.compute.lean_proof import lean_source
from diagram_agent.codegen.compute.model import Case, Reading
from diagram_agent.lean.check import LeanCheckerError, check_lean

logger = logging.getLogger(__name__)
MAX_REQUEST = 1_000_000  # the checker refuses bodies over 1 MiB
SECONDS = 150.0          # for all batches together
BATCH = 4000             # cases per file


@dataclass(frozen=True)
class Confirmation:
    status: str  # "confirmed" | "not_confirmed" | "disagrees"
    detail: str


def _not(detail: str) -> Confirmation:
    logger.warning("Lean did not confirm: %s", detail)
    return Confirmation("not_confirmed", detail)


def _batch(reading: Reading, cases: list[Case], lean_url: str, seconds: float) -> Confirmation:
    source = lean_source(reading, cases)
    if len(json.dumps({"source": source})) > MAX_REQUEST:
        return Confirmation("not_confirmed", "the proof is too large for the checker")
    try:
        result = check_lean(source, lean_url, timeout=seconds)
    except LeanCheckerError as exc:
        logger.error("Lean checker unavailable: %s", exc)
        return Confirmation("not_confirmed", f"the Lean checker is not running or did not answer ({lean_url})")
    if result.get("timed_out"):
        return Confirmation("not_confirmed", "Lean timed out")
    theorems = result.get("theorems") or []
    if result.get("ok") and theorems and all(t["ok"] is True for t in theorems):
        return Confirmation("confirmed", "")
    errors = [m["message"] for m in result.get("messages", []) if m.get("severity") == "error"]
    wrong = next((t for t in theorems if t["ok"] is False and "is false" in (t.get("message") or "")), None)
    if wrong:
        logger.error("Lean disagrees: %s", wrong["message"])
        return Confirmation("disagrees", "Lean computes a different result for at least one case")
    return Confirmation("not_confirmed",
                        f"Lean could not check the proof: {(errors or ['no theorem was proved'])[0][:300]}")


def confirm(reading: Reading, cases: list[Case] | None, lean_url: str,
            should_stop: Callable[[], bool] = lambda: False) -> Confirmation:
    """In batches: one file holding every case can run the checker out of memory."""
    if cases is None:
        return _not(f"too many cases (more than {CASE_CAP:,})")
    deadline = time.monotonic() + SECONDS
    for start in range(0, len(cases), BATCH):
        so_far = f" (proved {start} of {len(cases)})" if start else ""
        if should_stop():
            return _not(f"cancelled{so_far}")
        left = deadline - time.monotonic()
        if left <= 0:
            return _not(f"Lean ran out of time{so_far}")
        got = _batch(reading, cases[start:start + BATCH], lean_url, left)
        if got.status == "disagrees":
            return got
        if got.status != "confirmed":
            return _not(got.detail + so_far)
    return Confirmation("confirmed", f"Lean proved all {len(cases)} expected answers")
