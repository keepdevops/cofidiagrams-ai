"""What each arrow means: reading + decision tables."""
from __future__ import annotations

import unittest

from diagram_agent.codegen.compute.model import ERROR, Move
from diagram_agent.codegen.compute.reading import read
from diagram_agent.codegen.compute.rules import build_tables, select
from diagram_agent.codegen.tests.samples import SAMPLES


def outcome(name: str, state: str, event: str, *true: str):
    """The move as (state name, action names), None (stay) or ERROR."""
    r = read(SAMPLES[name])
    key = (r.states.index(state), r.events.index(event))
    got = select(r.moves.get(key, ()), frozenset(r.conditions.index(c) for c in true), r.arrows)
    if isinstance(got, Move):
        return r.states[got.dst], tuple(r.actions[a] for a in got.actions)
    return got


class SelectTest(unittest.TestCase):
    def test_plain(self) -> None:
        self.assertEqual(outcome("plain", "A", "go"), ("B", ()))

    def test_no_arrow_stays(self) -> None:
        self.assertIsNone(outcome("ignored", "A", "reset"))

    def test_condition(self) -> None:
        self.assertEqual(outcome("condition", "A", "go", "ready"), ("B", ()))
        self.assertIsNone(outcome("condition", "A", "go"))

    def test_two_conditions_both_true_is_an_error(self) -> None:
        self.assertEqual(outcome("two_conditions", "A", "go", "x", "y"), ERROR)
        self.assertEqual(outcome("two_conditions", "A", "go", "y"), ("C", ()))

    def test_plain_arrow_means_otherwise(self) -> None:
        self.assertEqual(outcome("otherwise", "A", "go", "x"), ("B", ()))
        self.assertEqual(outcome("otherwise", "A", "go"), ("C", ()))

    def test_inner_wins(self) -> None:
        self.assertEqual(outcome("inner_outer", "S_X", "e"), ("S_Y", ()))
        self.assertEqual(outcome("inner_outer", "S_Y", "e"), ("Z", ()))

    def test_inner_wins_when_both_are_conditional(self) -> None:
        self.assertEqual(outcome("inner_outer_conditions", "S_X", "e", "in", "out"), ("S_Y", ()))
        self.assertEqual(outcome("inner_outer_conditions", "S_X", "e", "out"), ("Z", ()))
        self.assertEqual(outcome("inner_outer_conditions", "S_X", "e", "in"), ("S_Y", ()))

    def test_concurrent_regions_move_together_actions_in_line_order(self) -> None:
        self.assertEqual(outcome("concurrent", "On_A_X", "go"), ("On_B_Y", ("left", "right")))

    def test_final_is_a_state(self) -> None:
        self.assertEqual(outcome("final", "A", "stop"), ("[*]", ("bye",)))


class TablesTest(unittest.TestCase):
    def test_table_is_indexed_by_condition_bits(self) -> None:
        r = read(SAMPLES["two_conditions"])
        table = build_tables(r).moves[(r.states.index("A"), r.events.index("go"))]
        self.assertEqual(table.conds, (0, 1))
        self.assertEqual(table.outcomes[0], None)
        self.assertEqual(table.outcomes[1], Move(r.states.index("B"), ()))
        self.assertEqual(table.outcomes[3], ERROR)

    def test_choice_with_no_true_branch_is_an_error(self) -> None:
        r = read(SAMPLES["choice"])
        c = r.states.index("c")
        self.assertIn(c, r.must_move)
        self.assertEqual(build_tables(r).auto[c].outcomes[0], ERROR)


if __name__ == "__main__":
    unittest.main()
