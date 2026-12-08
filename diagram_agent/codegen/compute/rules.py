"""Which arrows win, and the decision table for each state and event."""
from __future__ import annotations

from diagram_agent.codegen.compute.model import ERROR, Arrow, Candidate, Move, Outcome, Reading, Table, Tables


def _outranks(a: Arrow, b: Arrow) -> bool:
    """Deeper source beats outer; from the same source a condition beats 'otherwise'."""
    inside = any(outer[-1] in inner[:-1] for inner in a.sources for outer in b.sources)
    return inside or (a.sources == b.sources and a.conditional and not b.conditional)


def beats(p: Candidate, q: Candidate, arrows: tuple[Arrow, ...]) -> bool:
    """p covers every arrow of q with the same arrow or one that outranks it."""
    return p.fired != q.fired and all(
        any(i == j or _outranks(arrows[i], arrows[j]) for i in p.fired) for j in q.fired)


def select(cands: tuple[Candidate, ...], true: frozenset[int], arrows: tuple[Arrow, ...]) -> Outcome:
    enabled = [c for c in cands if true.issuperset(c.needs)]
    winners = {Move(c.dst, c.actions) for c in enabled
               if not any(beats(o, c, arrows) for o in enabled)}
    if not winners:
        return ERROR if enabled else None  # arrows that all beat each other decide nothing
    return winners.pop() if len(winners) == 1 else ERROR


def _table(cands: tuple[Candidate, ...], arrows: tuple[Arrow, ...], must_move: bool) -> Table:
    conds = tuple(sorted({n for c in cands for n in c.needs}))
    outcomes = []
    for mask in range(1 << len(conds)):
        got = select(cands, frozenset(c for i, c in enumerate(conds) if mask >> i & 1), arrows)
        outcomes.append(ERROR if got is None and must_move else got)
    return Table(conds, tuple(outcomes))


def build_tables(r: Reading) -> Tables:
    auto = {s: _table(c, r.arrows, s in r.must_move) for s, c in r.auto.items()}
    for s in r.must_move - r.auto.keys():  # a choice with no way out at all
        auto[s] = Table((), (ERROR,))
    return Tables({k: _table(c, r.arrows, False) for k, c in r.moves.items()}, auto)
