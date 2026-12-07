"""Regression tests for the final-review findings on flatten.py (guards, forks as
starts, top-level forks, out-of-region starts, name clashes)."""
from __future__ import annotations

import unittest

from diagram_agent.lean import state_to_lean
from diagram_agent.lean.model import UnsupportedDiagram
from diagram_agent.lean.parse_state import parse_state_diagram
from diagram_agent.lean.test_flatten import from_on


class GuardTest(unittest.TestCase):
    def test_guarded_inner_does_not_hide_outer(self) -> None:
        r = state_to_lean("' property: never Off\n[*] --> Active\nstate Active {\n  [*] --> A\n"
                          "  A --> B : e [ok]\n  B --> A : e\n}\nActive --> Off : e")
        self.assertEqual(from_on(r.machine, "Active_A", "e"), ["Active_B", "Off"])
        self.assertFalse(r.user_properties[0].holds)

    def test_unguarded_inner_still_wins(self) -> None:
        m = parse_state_diagram("[*] --> Active\nstate Active {\n  [*] --> A\n  A --> B : e\n}\n"
                                "Active --> Off : e")
        self.assertEqual(from_on(m, "Active_A", "e"), ["Active_B"])

    def test_guarded_concurrent_moves_are_optional(self) -> None:
        m = parse_state_diagram("[*] --> On\nstate On {\n  [*] --> A\n  A --> B : e [p]\n  --\n"
                                "  [*] --> X\n  X --> Y : e [q]\n}")
        self.assertEqual(from_on(m, "On_A_X", "e"), ["On_A_Y", "On_B_X", "On_B_Y"])


class ForkStartTest(unittest.TestCase):
    PLANTUML_DOCS = ("state fork_state <<fork>>\n[*] --> fork_state\nfork_state --> State2\n"
                     "fork_state --> State3\nstate join_state <<join>>\nState2 --> join_state\n"
                     "State3 --> join_state\njoin_state --> State4\nState4 --> [*]")

    def test_fork_as_initial_runs_branches_side_by_side(self) -> None:
        m = parse_state_diagram(self.PLANTUML_DOCS)
        self.assertEqual(m.initial, "State2_State3")
        self.assertEqual(from_on(m, "State2_State3", "tau"), ["State4"])
        self.assertEqual(m.finals, ["State4"])

    def test_fork_as_region_start(self) -> None:
        m = parse_state_diagram("[*] --> W\nstate W {\n  state P {\n    [*] --> A\n    --\n    [*] --> X\n  }\n"
                                "  state f <<fork>>\n  [*] --> f\n  f --> A\n  f --> X\n}\nW --> Off : stop")
        self.assertEqual(m.initial, "W_P_A_X")

    def test_fork_to_top_level_states_is_not_a_crash(self) -> None:
        m = parse_state_diagram("[*] --> S\nstate f <<fork>>\nS --> f : go\nf --> A\nf --> B\n"
                                "A --> A2 : a\nB --> B2 : b")
        self.assertEqual(from_on(m, "S", "go"), ["A_B"])
        self.assertEqual(from_on(m, "A_B", "a"), ["B_A2"])  # named in diagram order


class ScopeTest(unittest.TestCase):
    def test_region_start_outside_its_composite_is_an_error(self) -> None:
        with self.assertRaises(UnsupportedDiagram) as cm:
            parse_state_diagram("[*] --> Idle\nIdle --> Busy : go\nstate On {\n  [*] --> Busy\n  --\n"
                                "  [*] --> X\n}\nBusy --> On : x")
        self.assertEqual(cm.exception.line, 4)
        self.assertIn("outside On", str(cm.exception))

    def test_source_first_used_outside_warns(self) -> None:
        m = parse_state_diagram("[*] --> Idle\nIdle --> Running : go\nstate Active {\n  [*] --> Paused\n"
                                "  Running --> Paused : p\n}")
        self.assertTrue(any("Running" in w and "outside Active" in w for w in m.warnings), m.warnings)


class NameTest(unittest.TestCase):
    def test_diagram_name_wins_over_flattened_name(self) -> None:
        r = state_to_lean("' property: never A_B\n[*] --> A\nstate A {\n  [*] --> B\n}\nB --> A_B : x")
        self.assertIn("A_B", r.machine.states)
        self.assertEqual(r.machine.origin["A_B"], "A_B")
        self.assertEqual(r.user_properties[0].args[-1], "A_B")

    def test_concurrent_leaf_message(self) -> None:
        with self.assertRaises(UnsupportedDiagram) as cm:
            state_to_lean("[*] --> On\nstate On {\n  [*] --> A\n  A --> B : go\n  --\n  [*] --> X\n"
                          "  X --> Y : tick\n}\n' property: never Y")
        self.assertIn("concurrent", str(cm.exception))
        self.assertNotIn("states inside it", str(cm.exception))


if __name__ == "__main__":
    unittest.main()
