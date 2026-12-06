"""Check the auto-generated properties of a StateMachine in Python.

The same properties are emitted as Lean theorems; computing them here first means
(a) only properties that hold become `theorem ... := by decide`, so the generated
file always compiles, and (b) the editor can warn about a broken machine
("Restarting has no way back to Broadcasting") without Lean installed.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

from diagram_agent.lean.model import FINAL, StateMachine


@dataclass(frozen=True)
class Property:
    name: str
    holds: bool
    detail: str   # what it means when it holds, or the counterexample when it doesn't


def successors(m: StateMachine) -> dict[str, list[str]]:
    """state -> targets in transition order (FINAL included), deduplicated."""
    out: dict[str, list[str]] = {s: [] for s in m.states}
    for t in m.transitions:
        if t.dst not in out[t.src]:
            out[t.src].append(t.dst)
    return out


def reachable(succ: dict[str, list[str]], start: str) -> list[str]:
    seen, frontier = [start], [start]
    while frontier:
        nxt = [t for s in frontier for t in succ.get(s, []) if t not in seen]
        nxt = list(dict.fromkeys(nxt))
        seen += nxt
        frontier = nxt
    return seen


def _deterministic(m: StateMachine) -> Property:
    targets: dict[tuple[str, str], list[str]] = defaultdict(list)
    for t in m.transitions:
        if t.dst not in targets[(t.src, t.event)]:
            targets[(t.src, t.event)].append(t.dst)
    clashes = [f"{s} on {e} → {', '.join(ds)}" for (s, e), ds in targets.items() if len(ds) > 1]
    if clashes:
        return Property("deterministic", False, "; ".join(clashes))
    return Property("deterministic", True, "each state reacts to each event in at most one way")


def _all_reachable(m: StateMachine, succ: dict[str, list[str]]) -> Property:
    reach = reachable(succ, m.initial)
    missing = [s for s in m.states if s not in reach]
    if missing:
        return Property("all_reachable", False, f"unreachable from {m.initial}: {', '.join(missing)}")
    return Property("all_reachable", True, f"every state can be reached from {m.initial}")


def _no_dead_ends(m: StateMachine, succ: dict[str, list[str]]) -> Property:
    stuck = [s for s in m.states if not succ[s]]
    if stuck:
        return Property("no_dead_ends", False,
                        f"no way out of: {', '.join(stuck)} (add a transition, or `S --> [*]` if it may stop)")
    return Property("no_dead_ends", True, "every state has a way out (or may stop via [*])")


def _recovers(m: StateMachine, succ: dict[str, list[str]], goal: str) -> Property:
    lost = [s for s in reachable(succ, m.initial)
            if s != FINAL and goal not in reachable(succ, s)]
    if lost:
        return Property("recovers", False, f"no way back to {goal} from: {', '.join(lost)}")
    return Property("recovers", True, f"from every reachable state the machine can get back to {goal}")


@dataclass(frozen=True)
class Witnesses:
    """Answers found here that Lean only has to *check*, which is far cheaper than
    having Lean search: replaying a path is linear, searching is ~n^4 under `decide`."""
    path_from_init: dict[str, list[str]]        # state (or FINAL) -> events from init
    reachable: list[str]                        # closed under successors; Lean checks that
    path_to_goal: dict[str, list[str]] | None   # reachable state -> events to the goal


def _paths_from(m: StateMachine, start: str) -> dict[str, list[str]]:
    """BFS over transitions: shortest event path from `start` to each reachable state."""
    paths: dict[str, list[str]] = {start: []}
    frontier = [start]
    while frontier:
        nxt = []
        for s in frontier:
            for t in m.transitions:
                if t.src == s and t.dst not in paths:
                    paths[t.dst] = paths[s] + [t.event]
                    nxt.append(t.dst)
        frontier = nxt
    return paths


def find_witnesses(m: StateMachine) -> Witnesses:
    from_init = _paths_from(m, m.initial)
    to_goal = None
    if m.goal:
        to_goal = {}
        for s in from_init:
            path = _paths_from(m, s).get(m.goal)
            if path is not None:
                to_goal[s] = path
    return Witnesses(from_init, list(from_init), to_goal)


def check_properties(m: StateMachine) -> list[Property]:
    succ = successors(m)
    props = [_deterministic(m), _all_reachable(m, succ), _no_dead_ends(m, succ)]
    if m.goal:
        props.append(_recovers(m, succ, m.goal))
    return props
