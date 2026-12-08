"""The expected answer for the start and for every state, event and yes/no mix."""
from __future__ import annotations

from diagram_agent.codegen.compute.model import ERROR, Case, Move, Outcome, Reading, Table, Tables

CASE_CAP = 20_000


def _pick(table: Table, true: frozenset[int]) -> Outcome:
    return table.outcomes[sum(1 << i for i, c in enumerate(table.conds) if c in true)]


def run_step(r: Reading, tables: Tables, state: int, event: int, true: frozenset[int]) -> Move | None:
    """Where one step comes to rest, with its actions; None when it is an error."""
    actions: tuple[int, ...] = ()
    if state < 0:
        state = r.initial
    else:
        table = tables.moves.get((state, event))
        got = _pick(table, true) if table else None
        if got is None:
            return Move(state, ())
        if got == ERROR:
            return None
        state, actions = got.dst, got.actions
    for _ in range(len(r.states) + 1):
        table = tables.auto.get(state)
        got = _pick(table, true) if table else None
        if got is None:
            return Move(state, actions)
        if got == ERROR:
            return None
        state, actions = got.dst, actions + got.actions
    return None  # the automatic moves never settled


def _asked(tables: Tables, state: int, event: int, initial: int) -> list[int]:
    """The conditions one step can ask: its table plus every automatic table it can reach."""
    conds: set[int] = set()
    if state < 0:
        todo = [initial]
    else:
        table = tables.moves.get((state, event))
        if table is None:
            return []
        conds.update(table.conds)
        todo = [o.dst for o in table.outcomes if isinstance(o, Move)]
    seen: set[int] = set()
    while todo:
        s = todo.pop()
        if s in seen or s not in tables.auto:
            continue
        seen.add(s)
        conds.update(tables.auto[s].conds)
        todo += [o.dst for o in tables.auto[s].outcomes if isinstance(o, Move)]
    return sorted(conds)


def build_cases(r: Reading, tables: Tables, cap: int = CASE_CAP) -> list[Case] | None:
    """None when there are more than `cap` cases."""
    steps = [(-1, -1)] + [(s, e) for s in range(len(r.states)) for e in range(len(r.events))]
    asked = [(s, e, _asked(tables, s, e, r.initial)) for s, e in steps]
    if sum(1 << len(conds) for _, _, conds in asked) > cap:
        return None
    cases = []
    for state, event, conds in asked:
        for mask in range(1 << len(conds)):
            true = tuple(c for i, c in enumerate(conds) if mask >> i & 1)
            cases.append(Case(state, event, true, run_step(r, tables, state, event, frozenset(true))))
    return cases
