"""Repair code-style brace blocks in activity diagrams.

Local models sometimes write activity diagrams like code:

    :Loop {                      :If broadcasting interrupted {
    :Check WiFi;                 :Restart broadcasting;
    }                            }

PlantUML has no such blocks ("Cannot find group"), and the model rarely fixes
it in the fix loop, so rewrite them deterministically:

    :If <cond> {      ->  if (<cond>?) then (yes) ... endif
    :Loop {           ->  repeat ... repeat while (Continue?)
    :While <cond> {   ->  repeat ... repeat while (<cond>?)
    :<other> {        ->  partition "<other>" { ... }   (partitions DO use braces)

Only lines of the form ``:label {`` (no ``;``) open a repaired block, so class
bodies, real partitions and labels like ``:map = {;`` are left alone.
"""
from __future__ import annotations

import logging
import re

logger = logging.getLogger("diagram_agent.activity_braces")

_BRACE_ACTION_RE = re.compile(r"^(\s*):\s*([^;{}]*?)\s*\{\s*$")
_CLOSE_RE = re.compile(r"^(\s*)\}\s*$")
_NATIVE_OPEN_RE = re.compile(r"\{\s*$")
_END_RE = re.compile(r"^\s*@end\w+\b", re.IGNORECASE)
_LOOP_RE = re.compile(r"^(?:loop|while|repeat|forever)\b\s*(.*)$", re.IGNORECASE)
_IF_RE = re.compile(r"^if\b\s*(.*)$", re.IGNORECASE)

_NATIVE = None  # stack marker: a real brace block whose '}' stays as written


def _cond(text: str, default: str) -> str:
    text = text.strip().rstrip("?").strip() or default
    return text.replace("(", "[").replace(")", "]") + "?"


def _open(label: str) -> tuple[str, str]:
    """Return (opening line, closing line) for a ``:label {`` block."""
    m = _IF_RE.match(label)
    if m:
        return f"if ({_cond(m.group(1), 'condition')}) then (yes)", "endif"
    m = _LOOP_RE.match(label)
    if m:
        return "repeat", f"repeat while ({_cond(m.group(1), 'Continue')})"
    name = label.replace('"', "'") or "Block"
    return f'partition "{name}" {{', "}"


def repair_activity_braces(text: str) -> str:
    """Rewrite ``:label {`` ... ``}`` blocks into valid activity syntax.
    Returns `text` unchanged when it has no such block. Idempotent."""
    if not text:
        return text
    lines = text.split("\n")
    if not any(_BRACE_ACTION_RE.match(ln) for ln in lines):
        return text

    out: list[str] = []
    stack: list[tuple[str, str] | None] = []  # (indent, closer) or _NATIVE
    for line in lines:
        m = _BRACE_ACTION_RE.match(line)
        if m:
            indent, label = m.group(1), m.group(2)
            opener, closer = _open(label)
            out.append(indent + opener)
            stack.append((indent, closer))
            continue
        c = _CLOSE_RE.match(line)
        if c and stack:
            top = stack.pop()
            out.append(line if top is _NATIVE else c.group(1) + top[1])
            continue
        if _END_RE.match(line) and stack:
            out.extend(_close_rest(stack))
        elif _NATIVE_OPEN_RE.search(line):
            stack.append(_NATIVE)
        out.append(line)
    out.extend(_close_rest(stack))

    repaired = "\n".join(out)
    logger.info("Repaired code-style brace blocks in activity diagram")
    return repaired


def _close_rest(stack: list[tuple[str, str] | None]) -> list[str]:
    """Close blocks the model left open (truncated output), innermost first."""
    closers: list[str] = []
    while stack:
        top = stack.pop()
        if top is not _NATIVE:
            closers.append(top[0] + top[1])
    return closers
