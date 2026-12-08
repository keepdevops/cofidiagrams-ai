"""Can this diagram become code, and what does one step of it do? The generator's
own reading and walker, without writing, running or proving anything."""
from __future__ import annotations

import logging

from diagram_agent.codegen.compute.cases import walk_step
from diagram_agent.codegen.compute.model import Move, Reading, Tables
from diagram_agent.codegen.compute.reading import read
from diagram_agent.codegen.compute.rules import build_tables
from diagram_agent.lean.fixes import name_unlabeled
from diagram_agent.lean.model import UnsupportedDiagram

logger = logging.getLogger(__name__)


def _waits_in(r: Reading, tables: Tables) -> list[str]:
    """Reachable states where the program stops for an event."""
    seen, todo = {r.initial}, [r.initial]
    while todo:
        s = todo.pop()
        found = [t for (src, _), t in tables.moves.items() if src == s]
        if s in tables.auto:
            found.append(tables.auto[s])
        for table in found:
            for o in table.outcomes:
                if isinstance(o, Move) and o.dst not in seen:
                    seen.add(o.dst)
                    todo.append(o.dst)

    def left_at_once(s: int) -> bool:
        return s in tables.auto and all(isinstance(o, Move) for o in tables.auto[s].outcomes)

    waiting = {src for src, _ in tables.moves}
    return [r.states[s] for s in sorted(seen) if s in waiting and not left_at_once(s)]


def check_diagram(source: str) -> dict:
    """The /api/code/check reply. A refusal is part of the answer, not an error."""
    try:
        r = read(source)
        tables = build_tables(r)
    except UnsupportedDiagram as exc:
        logger.info("not ready for code: %s", exc)
        return {"ready": False, "problem": {"line": exc.line, "message": str(exc)},
                "warnings": [], "waits_in": [], "events": [], "fixed": _fixed(source)}
    return {"ready": True, "problem": None, "warnings": list(r.warnings),
            "waits_in": _waits_in(r, tables), "events": list(r.events), "fixed": None}


def _fixed(source: str) -> str | None:
    """The diagram with its ambiguous arrows named, only if that makes it ready."""
    text, named = name_unlabeled(source)
    if not named:
        return None
    try:
        build_tables(read(text))
    except UnsupportedDiagram as exc:
        logger.info("naming arrows is not enough: %s", exc)
        return None
    return text


def _index(names: tuple[str, ...], name: str, what: str) -> int:
    if name not in names:
        raise ValueError(f"unknown {what} {name!r}")
    return names.index(name)


def step_diagram(source: str, state: str | None, event: str | None, answers: dict[str, bool]) -> dict:
    """The /api/code/step reply; state and event None is the start. Raises ValueError."""
    r = read(source)
    tables = build_tables(r)
    walk = walk_step(r, tables,
                     -1 if state is None else _index(r.states, state, "state"),
                     -1 if event is None else _index(r.events, event, "event"),
                     {_index(r.conditions, c, "condition"): v for c, v in answers.items()})
    if walk.need is not None:
        return {"need": r.conditions[walk.need]}
    if walk.error:
        return {"stuck": "the diagram does not say what happens here"}
    rest = walk.path[-1]
    return {"path": [r.states[s] for s in walk.path], "actions": [r.actions[a] for a in walk.actions],
            "state": r.states[rest], "active": list(r.active[rest]),
            "events": [r.events[e] for (src, e), t in sorted(tables.moves.items())
                       if src == rest and any(o is not None for o in t.outcomes)]}
