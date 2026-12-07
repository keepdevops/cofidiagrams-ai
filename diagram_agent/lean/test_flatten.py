"""Flattening hierarchical state diagrams (flatten.py) into the flat machine the
Lean emitter proves. Uses UML semantics; see the module docstring."""
from __future__ import annotations

import unittest

from diagram_agent.lean import state_to_lean
from diagram_agent.lean.model import FINAL, UnsupportedDiagram
from diagram_agent.lean.parse_state import parse_state_diagram

ACTIVE = """[*] --> Idle
state Active {
[*] --> Running
Running --> Paused : pause
Paused --> Running : resume
}
Idle --> Active : start
Active --> Idle : stop"""

CONCURRENT = """[*] --> On
state On {
  [*] --> A
  A --> B : go
  --
  [*] --> X
  X --> Y : go
}
On --> Off : off"""

FORK_JOIN = """[*] --> Idle
state fork1 <<fork>>
state join1 <<join>>
state Work {
  [*] --> A1
  A1 --> A2 : a
  --
  [*] --> B1
  B1 --> B2 : b
}
Idle --> fork1 : begin
fork1 --> A1
fork1 --> B1
A2 --> join1
B2 --> join1
join1 --> Done"""


def triples(m):
    return {(t.src, t.dst, t.event) for t in m.transitions}


def from_on(m, src, event):
    return sorted(t.dst for t in m.transitions if t.src == src and t.event == event)


class CompositeTest(unittest.TestCase):
    def test_composite_entry_and_exit(self) -> None:
        m = parse_state_diagram(ACTIVE)
        self.assertEqual(m.states, ["Idle", "Active_Running", "Active_Paused"])
        self.assertEqual(m.initial, "Idle")
        self.assertIn(("Idle", "Active_Running", "start"), triples(m))
        self.assertIn(("Active_Running", "Idle", "stop"), triples(m))
        self.assertIn(("Active_Paused", "Idle", "stop"), triples(m))
        self.assertEqual(m.labels["Active_Running"], "Active / Running")

    def test_inner_beats_outer(self) -> None:
        m = parse_state_diagram(ACTIVE + "\nRunning --> Paused : stop")
        self.assertEqual(from_on(m, "Active_Running", "stop"), ["Active_Paused"])
        self.assertEqual(from_on(m, "Active_Paused", "stop"), ["Idle"])

    def test_direct_entry_into_inner(self) -> None:
        m = parse_state_diagram(ACTIVE + "\nIdle --> Paused : jump")
        self.assertEqual(from_on(m, "Idle", "jump"), ["Active_Paused"])

    def test_nested_composite(self) -> None:
        m = parse_state_diagram("[*] --> Outer\nstate Outer {\n[*] --> Sub\nstate Sub {\n"
                                "[*] --> L1\nL1 --> L2 : x\n}\n}")
        self.assertEqual(m.initial, "Outer_Sub_L1")
        self.assertEqual(from_on(m, "Outer_Sub_L1", "x"), ["Outer_Sub_L2"])

    def test_completion_transition(self) -> None:
        m = parse_state_diagram("[*] --> Idle\nstate Active {\n[*] --> Running\n"
                                "Running --> Paused : pause\nPaused --> [*]\n}\n"
                                "Idle --> Active : start\nActive --> Done")
        self.assertEqual(from_on(m, "Active_Paused", "tau"), ["Active_end"])
        self.assertEqual(from_on(m, "Active_end", "tau"), ["Done"])
        self.assertEqual(from_on(m, "Active_Running", "tau"), [])

    def test_choice_inside_composite(self) -> None:
        m = parse_state_diagram("[*] --> P\nstate P {\n[*] --> W\nstate c <<choice>>\nW --> c : submit\n"
                                "c --> Ok : [good]\nc --> Bad : [poor]\n}")
        guards = sorted(t.guard for t in m.transitions if t.src == "P_c")
        self.assertEqual(guards, ["good", "poor"])
        self.assertEqual(from_on(m, "P_c", "tau"), ["P_Bad", "P_Ok"])

    def test_missing_region_start(self) -> None:
        with self.assertRaises(UnsupportedDiagram) as cm:
            parse_state_diagram("[*] --> Idle\nstate Active {\nRunning --> Paused : pause\n}\n"
                                "Idle --> Active : start")
        self.assertEqual(cm.exception.line, 2)
        self.assertIn("[*]", str(cm.exception))

    def test_lines_preserved(self) -> None:
        m = parse_state_diagram(ACTIVE)
        self.assertTrue({t.line for t in m.transitions} <= {4, 5, 7, 8})

    def test_origin_and_members(self) -> None:
        m = parse_state_diagram(ACTIVE)
        self.assertEqual(m.origin["Active_Running"], "Running")
        self.assertEqual(m.origin["Idle"], "Idle")
        self.assertEqual(m.members["Active"], ["Active_Running", "Active_Paused"])


class ConcurrentTest(unittest.TestCase):
    def test_concurrent_product(self) -> None:
        m = parse_state_diagram(CONCURRENT)
        self.assertEqual(m.initial, "On_A_X")
        self.assertEqual(from_on(m, "On_A_X", "go"), ["On_B_Y"])
        self.assertEqual(m.states, ["On_A_X", "On_B_Y", "Off"])  # no unreachable mixes like On_B_X
        self.assertEqual(from_on(m, "On_B_Y", "off"), ["Off"])
        self.assertEqual(m.labels["On_A_X"], "On / A | X")
        self.assertNotIn("On_A_X", m.origin)

    def test_unreachable_diagram_state_still_present(self) -> None:
        m = parse_state_diagram(CONCURRENT + "\nstate Lost\nLost --> Off : x")
        self.assertIn("Lost", m.states)
        self.assertNotIn("Lost", [t.dst for t in m.transitions])

    def test_fork_join(self) -> None:
        m = parse_state_diagram(FORK_JOIN)
        self.assertEqual(from_on(m, "Idle", "begin"), ["Work_A1_B1"])
        self.assertEqual(from_on(m, "Work_A2_B2", "tau"), ["Done"])
        self.assertEqual(from_on(m, "Work_A2_B1", "tau"), [])
        self.assertNotIn("fork1", m.states)

    def test_cap(self) -> None:
        regions = []
        for r in "abc":
            lines = [f"[*] --> {r}0"] + [f"{r}{i} --> {r}{(i + 1) % 7} : t{r}" for i in range(7)]
            regions.append("\n".join(lines))
        text = "[*] --> P\nstate P {\n" + "\n--\n".join(regions) + "\n}"
        with self.assertRaises(UnsupportedDiagram) as cm:
            parse_state_diagram(text)
        self.assertEqual(cm.exception.line, 2)
        self.assertIn("256", str(cm.exception))

    def test_top_level_final_from_composite(self) -> None:
        m = parse_state_diagram(CONCURRENT + "\nOff --> [*]")
        self.assertIn(("Off", FINAL, "tau"), triples(m))
        self.assertEqual(m.finals, ["Off"])


class MermaidTest(unittest.TestCase):
    def test_mermaid_nested_exports(self) -> None:
        r = state_to_lean("stateDiagram-v2\n    [*] --> Off\n    Off --> On : power\n    state On {\n"
                          "        [*] --> Low\n        Low --> High : boost\n        High --> Low : calm\n"
                          "    }\n    On --> Off : power\n")
        self.assertEqual(r.machine.states, ["Off", "On_Low", "On_High"])
        self.assertIn("inductive State", r.lean)


if __name__ == "__main__":
    unittest.main()
