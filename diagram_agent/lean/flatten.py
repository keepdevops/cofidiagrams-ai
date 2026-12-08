"""Lower a hierarchical state diagram (StateMachine + Hierarchy) to a flat machine.

UML semantics, so the existing emitter, properties, witnesses and fixes prove it:
- A flat state is a *configuration*: the set of active leaves. Leaves are simple
  states, choices, and one `end` leaf per region that has an inner `X --> [*]`.
- Entering a composite enters each region's `[*]` start, or the child that holds
  the transition's target. A fork enters all its branch targets at once.
- A transition from a composite applies from every leaf inside it; an unlabeled
  one is a completion transition, enabled only when every region is at `end`.
- Inner transitions beat outer ones on the same event. Transitions in different
  concurrent regions fire together; conflicting ones give alternative successors.
- A guard may be false, so a guarded transition is optional: it never hides an
  outer one, and other regions may move without it.
- A join fires when all its sources are active. A fork may also be a start
  (`[*] --> f`); forked top-level branches run side by side (`A_B`).
Every flat transition keeps the source line it came from. Names: `Active_Running`,
concurrent `On_A_X`; labels `Active / Running`, `On / A | X`.
"""
from __future__ import annotations

import logging
from collections import deque
from diagram_agent.lean.flatten_tree import _T, _Tree, _end_leaf
from diagram_agent.lean.model import FINAL, Hierarchy, MissingStart, StateMachine, Transition, UnsupportedDiagram

logger = logging.getLogger(__name__)
_TAU = "tau"


class _Flattener:
    def __init__(self, m: StateMachine, h: Hierarchy, cap: int) -> None:
        self.m, self.h, self.cap = m, h, cap
        self.t = _Tree(m, h)
        self.trans = self._lower_transitions()

    # ---- transitions -------------------------------------------------------
    def _refuse_dropped_labels(self) -> None:
        """Lowering keeps a fork's targets, a join's incoming event and its outgoing
        condition. Anything else on those arrows would vanish, so refuse it."""
        for t in self.m.transitions:
            source, target = self.h.pseudo.get(t.src), self.h.pseudo.get(t.dst)
            if t.guard and (source == "fork" or target == "join"):
                raise UnsupportedDiagram(t.line, "a condition here on a fork or join arrow isn't supported: "
                                                 "put it on the arrow into the fork or out of the join")
            if source == "join" and not t.auto:
                raise UnsupportedDiagram(t.line, "an event on the arrow out of a fork or join isn't supported: "
                                                 "put it on the arrows into the join")

    def _lower_transitions(self) -> list[_T]:
        kind = self.h.pseudo
        dst_of = lambda t: _end_leaf(*self.h.final_scope[t.line]) if t.line in self.h.final_scope else t.dst
        self._refuse_dropped_labels()
        forks: dict[str, list[str]] = {}
        for t in self.m.transitions:
            if kind.get(t.src) == "fork":
                if t.event != _TAU:
                    raise UnsupportedDiagram(t.line, f"a fork's branches can't carry events ({t.event!r})")
                forks.setdefault(t.src, []).append(dst_of(t))
        self.forks = forks
        spread = lambda d: tuple(forks.get(d, [d])) if kind.get(d) == "fork" else (d,)
        out: list[_T] = []
        for t in self.m.transitions:
            if kind.get(t.src) in ("fork", "join") or kind.get(t.dst) == "join":
                continue
            dst = dst_of(t)
            if kind.get(dst) == "fork" and dst not in forks:
                raise UnsupportedDiagram(t.line, f"fork {dst} has no outgoing branches")
            completion = t.event == _TAU and t.src in self.h.composites
            actions = (t.action,) if t.action else ()
            out.append(_T((t.src,), spread(dst), t.event, t.guard, t.line, completion, actions))
        for j in (n for n, k in kind.items() if k == "join"):
            ins = [t for t in self.m.transitions if t.dst == j]
            outs = [t for t in self.m.transitions if t.src == j]
            if not ins or not outs:
                raise UnsupportedDiagram(min((t.line for t in ins + outs), default=0),
                                         f"join {j} needs arrows in and out")
            events = {t.event for t in ins}
            if len(events) > 1:
                raise UnsupportedDiagram(ins[0].line, f"arrows into join {j} carry different events: "
                                                      f"{', '.join(sorted(events))}")
            event = ins[0].event
            for o in outs:
                out.append(_T(tuple(t.src for t in ins), spread(dst_of(o)), event, o.guard,
                              min(t.line for t in ins + [o])))
        return out

    # ---- entering ----------------------------------------------------------
    def enter(self, node: str, forced: frozenset[str]) -> frozenset[str]:
        if node not in self.h.composites:
            return frozenset([node])
        leaves: set[str] = set()
        nregions = self.h.regions[node]
        for r in range(nregions):
            picks = {self.t.scope_of(f, (node, r)) for f in forced
                     if (node, r) in self.t.regions_of(f)}
            if len(picks) > 1:
                raise UnsupportedDiagram(self.h.composites[node], f"one transition enters two states in the "
                                                                  f"same region of {node}: {', '.join(sorted(picks))}")
            if picks:
                leaves |= self.enter(picks.pop(), forced)
                continue
            start = self.h.initials.get((node, r))
            if start is None:
                where = f" region {r + 1}" if nregions > 1 else ""
                raise MissingStart(self.h.composites[node], f"composite {node}{where} has no [*] start, "
                                                            f"but it is entered without a target inside it", node, r)
            leaves |= self.enter_start(start[0], (node, r), forced)
        return frozenset(leaves)

    def enter_start(self, node: str, region, forced: frozenset[str]) -> frozenset[str]:
        """Enter a `[*] --> node` start; a fork start enters all its branches."""
        if self.h.pseudo.get(node) == "fork":
            if node not in self.forks:
                raise UnsupportedDiagram(0, f"fork {node} has no outgoing branches")
            return self.enter_target(tuple(self.forks[node]), region)
        return self.enter(node, forced)

    def enter_target(self, dsts: tuple[str, ...], region) -> frozenset[str]:
        leaves: set[str] = set()
        for entry in dict.fromkeys(self.t.scope_of(d, region) for d in dsts):
            leaves |= self.enter(entry, frozenset(dsts))
        return frozenset(leaves)

    # ---- stepping ----------------------------------------------------------
    def active(self, k: frozenset[str]) -> set[str]:
        return {a for leaf in k for a in self.t.chain(leaf)}

    def _enabled(self, k: frozenset[str], event: str) -> list[_T]:
        act = self.active(k)
        cands = [t for t in self.trans if t.event == event and all(s in act for s in t.srcs)
                 and (not t.completion or all(_end_leaf(t.srcs[0], r) in k
                                              for r in range(self.h.regions[t.srcs[0]])))]
        deeper = lambda a, b: any(self.t.inside(x, y) and x != y for x in a.srcs for y in b.srcs)
        # Only an unguarded inner transition is sure to fire, so only it hides outer ones.
        return [t for t in cands if not any(u.guard is None and deeper(u, t) for u in cands)]

    def _region(self, t: _T):
        chains = [self.t.regions_of(n) for n in t.srcs + t.dsts if n != FINAL] + ([[None]] if FINAL in t.dsts else [])
        common = None
        for level in zip(*chains):
            if len(set(level)) != 1:
                break
            common = level[0]
        if t.srcs == t.dsts or any(s == d for s in t.srcs for d in t.dsts) or any(
                self.t.inside(d, s) for s in t.srcs for d in t.dsts if d != FINAL):
            # self-loop or into its own inside: exit and re-enter the source itself
            common = self.t.parent.get(t.srcs[0])
        return common

    def _exits(self, t: _T) -> set[str]:
        region = self._region(t)
        return {self.t.scope_of(s, region) for s in t.srcs}

    def successors(self, k: frozenset[str], event: str) -> list[tuple[frozenset[str] | None, list[_T]]]:
        cands = self._enabled(k, event)
        exits = {t: self._exits(t) for t in cands}
        clash = lambda a, b: any(self.t.inside(x, y) or self.t.inside(y, x) for x in exits[a] for y in exits[b])
        picks: list[list[_T]] = []

        def go(i: int, chosen: list[_T]) -> None:
            if i == len(cands):
                # Guarded transitions are optional; unguarded ones fire unless blocked.
                if chosen and all(any(clash(c, u) for u in chosen) for c in cands
                                  if c not in chosen and c.guard is None):
                    picks.append(chosen)
                return
            if not any(clash(cands[i], u) for u in chosen):
                go(i + 1, chosen + [cands[i]])
            go(i + 1, chosen)

        go(0, [])
        out = []
        for chosen in picks:
            if any(FINAL in t.dsts for t in chosen):
                out.append((None, chosen))
                continue
            leaves = {x for x in k if not any(self.t.inside(x, e) for t in chosen for e in exits[t])}
            for t in chosen:
                leaves |= self.enter_target(t.dsts, self._region(t))
            out.append((frozenset(leaves), chosen))
        return out

    # ---- naming ------------------------------------------------------------
    def _render(self, node: str, k: frozenset[str], sep: str, rsep: str, label: bool) -> str:
        if node not in self.h.composites:
            if "/[*]" in node:
                return "end"
            return self.m.labels.get(node, node) if label else node
        act = self.active(k)
        kids = [next((x for x in act if self.t.parent.get(x) == (node, r)), "?")
                for r in range(self.h.regions[node])]
        head = self.m.labels.get(node, node) if label else node
        return head + sep + rsep.join(self._render(x, k, sep, rsep, label) for x in kids)

    def tops(self, k: frozenset[str]) -> list[str]:
        """Active top-level states in diagram order (several after a top-level fork)."""
        found = {self.t.chain(leaf)[0] for leaf in k}
        return sorted(found, key=lambda s: self.m.states.index(s) if s in self.m.states else len(self.m.states))

    def name(self, k: frozenset[str]) -> str:
        return "_".join(self._render(t, k, "_", "_", False) for t in self.tops(k))

    def label(self, k: frozenset[str]) -> str | None:
        tops = self.tops(k)
        if len(tops) == 1 and tops[0] not in self.h.composites:
            return self.m.labels.get(tops[0])
        return " | ".join(self._render(t, k, " / ", " | ", True) for t in tops)


def flatten(m: StateMachine, h: Hierarchy, cap: int = 256) -> StateMachine:
    """The flat machine for a hierarchical diagram. Raises UnsupportedDiagram."""
    f = _Flattener(m, h, cap)
    out = StateMachine(title=m.title, goal=m.goal, goal_line=m.goal_line,
                       property_lines=list(m.property_lines), warnings=list(m.warnings))
    names: dict[frozenset[str], str] = {}
    reserved = set(m.states)
    queue: deque[frozenset[str]] = deque()
    concurrent = [c for c in h.composites if h.regions[c] > 1]
    cap_line = h.composites[concurrent[0]] if concurrent else next(iter(h.composites.values()), 0)

    def visit(k: frozenset[str]) -> str:
        if k in names:
            return names[k]
        name = base = f.name(k)
        n = 2
        # A diagram state's own name stays its own: generated names step aside.
        while name in names.values() or (name in reserved and k != frozenset([name])):
            name, n = f"{base}_{n}", n + 1
        if name != base:
            out.warnings.append(f"flattened state {base!r} clashes with another state; renamed to {name}")
        names[k] = name
        if len(names) > cap:
            raise UnsupportedDiagram(cap_line, f"this diagram flattens to more than {cap} states (concurrent "
                                               f"regions multiply); split it into smaller machines")
        out.add_state(name)
        label = f.label(k)
        if label:
            out.labels[name] = label
        queue.append(k)
        return name

    def drain() -> None:
        while queue:
            k = queue.popleft()
            src = names[k]
            for event in m.events:
                for nxt, fired in f.successors(k, event):
                    dst = FINAL if nxt is None else visit(nxt)
                    guards = [t.guard for t in fired if t.guard]
                    if any(x.src == src and x.dst == dst and x.event == event for x in out.transitions):
                        continue
                    out.add_event(event)
                    out.transitions.append(Transition(src, dst, event, " ∧ ".join(guards) or None,
                                                      min(t.line for t in fired)))
                    if dst == FINAL and src not in out.finals:
                        out.finals.append(src)

    out.initial = visit(f.enter_start(m.initial, None, frozenset()))
    drain()
    # A diagram state never active in a reached configuration still gets one, so the
    # reachability property flags it; reached states get no extra (unreachable) mixes.
    for s in m.states:
        if h.pseudo.get(s) in ("fork", "join") or any(s in f.active(k) for k in names):
            continue
        try:
            visit(f.enter(f.t.chain(s)[0], frozenset([s])))
        except UnsupportedDiagram as exc:
            logger.info("not seeding %s (only reachable configurations matter): %s", s, exc)
        drain()
    for k, name in names.items():
        for a in sorted(f.active(k), key=lambda x: len(f.t.chain(x))):
            if "/[*]" not in a:
                out.members.setdefault(a, []).append(name)
        real = [x for x in k if "/[*]" not in x]
        if len(real) == 1 and not any(h.regions.get(a, 1) > 1 for a in f.active(k)):
            out.origin[name] = real[0]
    return out
