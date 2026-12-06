"""Parser tests: PlantUML state diagram -> StateMachine (no Lean needed)."""
from __future__ import annotations

import unittest

from diagram_agent.lean.model import UnsupportedDiagram
from diagram_agent.lean.parse_state import parse_state_diagram

ESP32 = """@startuml
title ESP32 camera
' lean-goal: Broadcasting
[*] --> Off
Off --> Connecting : powerOn
Connecting --> Broadcasting : wifiUp
Connecting --> Connecting : wifiTimeout
Broadcasting --> Connecting : wifiLost
Broadcasting --> Restarting : streamInterrupted
Restarting --> Broadcasting : streamRestarted
@enduml"""


class ParseEsp32Test(unittest.TestCase):
    def setUp(self) -> None:
        self.m = parse_state_diagram(ESP32)

    def test_states_in_first_seen_order(self) -> None:
        self.assertEqual(self.m.states, ["Off", "Connecting", "Broadcasting", "Restarting"])

    def test_events_in_first_seen_order(self) -> None:
        self.assertEqual(self.m.events, ["powerOn", "wifiUp", "wifiTimeout", "wifiLost",
                                         "streamInterrupted", "streamRestarted"])

    def test_initial_title_goal(self) -> None:
        self.assertEqual(self.m.initial, "Off")
        self.assertEqual(self.m.title, "ESP32 camera")
        self.assertEqual(self.m.goal, "Broadcasting")
        self.assertEqual(self.m.finals, [])

    def test_transitions(self) -> None:
        t = self.m.transitions[0]
        self.assertEqual((t.src, t.dst, t.event, t.line), ("Off", "Connecting", "powerOn", 5))
        self.assertEqual(len(self.m.transitions), 6)
        self.assertEqual(self.m.warnings, [])


class ParseSyntaxTest(unittest.TestCase):
    def test_final_state_and_arrow_styles(self) -> None:
        m = parse_state_diagram("[*] -> A\nA -[#red,dashed]-> B : go\nB -down-> [*] : stop")
        self.assertEqual(m.finals, ["B"])
        self.assertEqual([(t.src, t.dst, t.event) for t in m.transitions],
                         [("A", "B", "go"), ("B", "[*]", "stop")])

    def test_reverse_arrow(self) -> None:
        m = parse_state_diagram("[*] --> A\nB <-- A : back")
        self.assertEqual((m.transitions[0].src, m.transitions[0].dst), ("A", "B"))

    def test_guard_and_action_split(self) -> None:
        m = parse_state_diagram("[*] --> A\nA --> B : retry [count < 3] / inc")
        t = m.transitions[0]
        self.assertEqual((t.event, t.guard), ("retry", "count < 3"))

    def test_long_name_alias_and_ignored_lines(self) -> None:
        m = parse_state_diagram(
            'state "Waiting for WiFi" as Wait\nstate Idle\nIdle : does nothing\n'
            "note right of Idle : hello\nnote left of Wait\n  multi\nend note\n"
            "skinparam monochrome true\nhide empty description\n"
            "[*] --> Idle\nIdle --> Wait : start")
        self.assertEqual(m.states, ["Wait", "Idle"])
        self.assertEqual(m.labels["Wait"], "Waiting for WiFi")

    def test_unlabelled_transition_is_tau_with_warning(self) -> None:
        m = parse_state_diagram("[*] --> A\nA --> B")
        self.assertEqual(m.transitions[0].event, "tau")
        self.assertTrue(any("line 2" in w for w in m.warnings))


class UnsupportedTest(unittest.TestCase):
    def assertUnsupported(self, text: str, line: int, word: str) -> None:
        with self.assertRaises(UnsupportedDiagram) as cm:
            parse_state_diagram(text)
        self.assertEqual(cm.exception.line, line)
        self.assertIn(word, str(cm.exception))

    def test_composite_state(self) -> None:
        self.assertUnsupported("[*] --> A\nstate A {\n[*] --> B\n}", 2, "composite")

    def test_concurrent_region(self) -> None:
        self.assertUnsupported("[*] --> A\n--\n[*] --> B", 2, "concurrent")

    def test_history(self) -> None:
        self.assertUnsupported("[*] --> A\nA --> [H]", 2, "history")

    def test_choice_stereotype(self) -> None:
        self.assertUnsupported("[*] --> A\nstate C <<choice>>", 2, "choice")

    def test_no_initial(self) -> None:
        self.assertUnsupported("A --> B : go", 0, "initial")

    def test_two_initials(self) -> None:
        self.assertUnsupported("[*] --> A\n[*] --> B", 2, "initial")

    def test_unknown_line(self) -> None:
        self.assertUnsupported("[*] --> A\nthis is not plantuml", 2, "not understood")

    def test_not_a_state_diagram(self) -> None:
        self.assertUnsupported("@startuml\nAlice -> Bob : hi\nBob -> Alice : yo\n@enduml", 0, "initial")


if __name__ == "__main__":
    unittest.main()
