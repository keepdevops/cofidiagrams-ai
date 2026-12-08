"""Expected answers for whole steps."""
from __future__ import annotations

import unittest

from diagram_agent.codegen.compute.cases import build_cases, run_step, walk_step
from diagram_agent.codegen.compute.model import Move
from diagram_agent.codegen.compute.protocol import case_lines, expected_lines, name_lines
from diagram_agent.codegen.compute.reading import read
from diagram_agent.codegen.compute.rules import build_tables
from diagram_agent.codegen.tests.samples import SAMPLES


def load(name):
    r = read(SAMPLES[name])
    return r, build_tables(r)


class WalkStepTest(unittest.TestCase):
    def test_the_way_through_states_that_are_left_at_once(self) -> None:
        r, t = load("auto_chain")
        walk = walk_step(r, t, r.states.index("A"), r.events.index("go"), {})
        self.assertEqual([r.states[s] for s in walk.path], ["B", "C", "D"])

    def test_asks_only_when_it_gets_there(self) -> None:
        r, t = load("condition")
        a, go = r.states.index("A"), r.events.index("go")
        self.assertEqual(r.conditions[walk_step(r, t, a, go, {}).need], "ready")
        self.assertEqual(walk_step(r, t, a, go, {0: False}).path, (a,))

    def test_active_drawn_states(self) -> None:
        r, _ = load("concurrent")
        self.assertEqual(r.active[r.initial], ("A", "X"))
        r, t = load("composite")
        walk = walk_step(r, t, r.initial, r.events.index("start"), {})
        self.assertEqual(r.active[walk.path[-1]], ("Running",))


class RunStepTest(unittest.TestCase):
    def step(self, name, state, event, *true):
        r, t = load(name)
        got = run_step(r, t, r.states.index(state), r.events.index(event),
                       frozenset(r.conditions.index(c) for c in true))
        return got and (r.states[got.dst], tuple(r.actions[a] for a in got.actions))

    def test_ignored_event_changes_nothing(self) -> None:
        self.assertEqual(self.step("ignored", "A", "reset"), ("A", ()))

    def test_automatic_chain_rests_at_the_end_with_actions_in_order(self) -> None:
        self.assertEqual(self.step("auto_chain", "A", "go"), ("D", ("one", "two", "three")))

    def test_automatic_loop_behind_a_condition_is_an_error(self) -> None:
        self.assertIsNone(self.step("auto_loop_behind_condition", "A", "go", "x"))
        self.assertEqual(self.step("auto_loop_behind_condition", "A", "go"), ("B", ()))


class BuildCasesTest(unittest.TestCase):
    def test_one_state_machine_has_just_the_start(self) -> None:
        r, t = load("lonely")
        cases = build_cases(r, t)
        self.assertEqual([(c.state, c.event, c.true, c.want) for c in cases], [(-1, -1, (), Move(0, ()))])

    def test_every_mix_of_the_conditions_a_step_can_ask(self) -> None:
        r, t = load("two_conditions")
        a = r.states.index("A")
        self.assertEqual(sorted(c.true for c in build_cases(r, t) if c.state == a), [(), (0,), (0, 1), (1,)])

    def test_conditions_behind_automatic_moves_are_mixed_too(self) -> None:
        r, t = load("auto_loop_behind_condition")
        a = r.states.index("A")
        self.assertEqual(sorted(c.true for c in build_cases(r, t) if c.state == a), [(), (0,)])

    def test_too_many_cases(self) -> None:
        self.assertIsNone(build_cases(*load("two_conditions"), cap=4))


class ProtocolTest(unittest.TestCase):
    def test_lines(self) -> None:
        r, t = load("action")
        cases = build_cases(r, t)
        self.assertEqual(case_lines(cases).split("\n")[0], "-1 -1 -")
        self.assertEqual(expected_lines(cases)[0], "0 -")
        self.assertEqual(name_lines(r), ["S A", "S B", "E go", "E back", "A beep", "A log it"])


if __name__ == "__main__":
    unittest.main()
