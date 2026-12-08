"""Everything wrong with a diagram at once, and the fixes that need no model.

The scan patches the parsed machine past each problem it understands (never the
text, so line numbers stay as written) and carries on. A line it can't parse
still ends the scan. A fix is offered only if the fixed text really is ready.
"""
from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field

from diagram_agent.codegen.compute.reading import (
    assemble, read, refuse_arrows, slash_warnings, to_plantuml)
from diagram_agent.codegen.compute.rules import build_tables
from diagram_agent.lean.fixes import _ref, name_unlabeled
from diagram_agent.lean.mermaid_state import mermaid_kind
from diagram_agent.lean.model import Hierarchy, MissingStart, StateMachine, UnsupportedDiagram
from diagram_agent.lean.parse_state import START_LABEL, parse_hierarchy

logger = logging.getLogger(__name__)


@dataclass
class Scan:
    problems: list[tuple[int, str]] = field(default_factory=list)  # (line, message), by line
    warnings: tuple[str, ...] = ()
    labels: list[int] = field(default_factory=list)                # lines of labelled [*] arrows
    starts: list[tuple[str, str, int]] = field(default_factory=list)  # (composite, child, its line)
    empty: list[tuple[str, int]] = field(default_factory=list)     # (composite with no states, line)


def _first_child(m: StateMachine, h: Hierarchy, region: tuple[str, int]) -> str | None:
    """The state a region most likely starts in: the first one no sibling leads to."""
    kids = [s for s in m.states if h.parent.get(s) == region and h.pseudo.get(s) != "join"]
    led_to = {t.dst for t in m.transitions if t.src in kids and t.src != t.dst}
    return next((s for s in kids if s not in led_to), kids[0] if kids else None)


def _read_on(m: StateMachine, h: Hierarchy, found: Scan) -> None:
    """Read the patched machine, repairing missing starts one at a time."""
    while True:
        try:
            build_tables(assemble(m, h, []))
            return
        except MissingStart as exc:
            logger.info("scan patches past: %s", exc)
            found.problems.append((exc.line, str(exc)))
            child = _first_child(m, h, (exc.composite, exc.region))
            if child is not None:
                found.starts.append((exc.composite, child, h.mentioned[child]))
                h.initials[(exc.composite, exc.region)] = (child, exc.line)
            elif not any(parent == exc.composite for parent, _ in h.parent.values()):
                found.empty.append((exc.composite, exc.line))
                del h.composites[exc.composite]
            else:
                return
        except UnsupportedDiagram as exc:
            logger.info("scan stops here: %s", exc)
            found.problems.append((exc.line, str(exc)))
            return


def scan(source: str) -> Scan:
    found = Scan()
    try:
        m, h = parse_hierarchy(to_plantuml(source))
        found.warnings = slash_warnings(m)
        found.problems = [(line, f"line {line}: {why}") for line, why in m.blockers]
        found.labels = [line for line, why in m.blockers if why == START_LABEL]
        refuse_arrows(m, h)
        if m.initial is not None:
            _read_on(m, h, found)
    except UnsupportedDiagram as exc:
        logger.info("scan stops here: %s", exc)
        found.problems.append((exc.line, str(exc)))
    found.problems.sort(key=lambda p: p[0])
    return found


def _own_body(lines: list[str], name: str, header: int) -> int | None:
    """Index of the `}` closing a block that holds only the state's own text."""
    own = re.compile(rf'^\s*({re.escape(_ref(name))}\s*:.*|\'.*)?\s*$')
    for i in range(header, len(lines)):
        if lines[i].strip() == "}":
            return i
        if not own.match(lines[i]):
            return None
    return None


def _edit(source: str, found: Scan) -> tuple[str, list[str]]:
    eol = "\r\n" if "\r\n" in source else "\n"
    lines = source.split(eol)
    changes: list[str] = []
    for n in found.labels:
        head, _, label = lines[n - 1].partition(":")
        lines[n - 1] = head.rstrip()
        changes.append(f"line {n}: remove the label '{label.strip()}' from the [*] arrow")
    drop: list[int] = []
    for name, n in found.empty:
        close = _own_body(lines, name, n)
        if close is None:
            continue
        lines[n - 1] = lines[n - 1].rstrip().removesuffix("{").rstrip()
        drop.append(close)
        changes.append(f"line {n}: remove the {{ }} around {name}, which holds no states")
    inserts: dict[int, list[str]] = {}
    for composite, child, n in found.starts:
        indent = re.match(r"\s*", lines[n - 1]).group(0)
        inserts.setdefault(n - 1, []).append(f"{indent}[*] --> {_ref(child)}")
        changes.append(f"{composite}: start in {child} (adds [*] --> {_ref(child)})")
    out: list[str] = []
    for i, line in enumerate(lines):
        out.extend(inserts.get(i, []))
        if i not in drop:
            out.append(line)
    return eol.join(out), changes


def suggest(source: str, found: Scan) -> tuple[str | None, list[str]]:
    """(fixed text, what changed), or (None, []) when it would not end up ready."""
    if mermaid_kind(source):
        text, changes = source, []
    else:
        text, changes = _edit(source, found)
    text, named = name_unlabeled(text)
    if named:
        changes.append(f"name the unlabeled arrows: {', '.join(named)}")
    if not changes:
        return None, []
    try:
        build_tables(read(text))
    except UnsupportedDiagram as exc:
        logger.info("the mechanical fixes are not enough: %s", exc)
        return None, []
    return text, changes
