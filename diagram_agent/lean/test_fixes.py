"""Suggested fixes for failing properties (fixes.py). No Lean needed: applying a
fix and re-exporting must make its warning go away, checked by the same Python
that produced the warning."""
from __future__ import annotations

import unittest

from diagram_agent.lean import state_to_lean
from diagram_agent.lean.fixes import EVENT_TOKEN
from diagram_agent.lean.test_parse_state import ESP32


def _apply(fix, event: str = "recover") -> str:
    return fix.diagram.replace(EVENT_TOKEN, event)


def _fixes_for(result, needle: str) -> list:
    return [f for f in result.fixes if needle in f.warning]


class FixesTest(unittest.TestCase):
    def assertFixClears(self, text: str, needle: str, title_part: str, event: str = "recover") -> str:
        r = state_to_lean(text)
        self.assertTrue(any(needle in w for w in r.warnings), r.warnings)
        fixes = [f for f in _fixes_for(r, needle) if title_part in f.title]
        self.assertTrue(fixes, [f.title for f in r.fixes])
        fixed = _apply(fixes[0], event)
        after = state_to_lean(fixed)
        self.assertFalse(any(needle in w for w in after.warnings), after.warnings)
        return fixed

    def test_no_way_back_adds_a_recovery_arrow(self) -> None:
        text = ESP32.replace("Restarting --> Broadcasting : streamRestarted\n", "")
        fixed = self.assertFixClears(text, "recovers", "Restarting --> Broadcasting", event="watchdog")
        self.assertIn("Restarting --> Broadcasting : watchdog\n@enduml", fixed)

    def test_dead_end_can_stop_or_recover(self) -> None:
        text = "[*] --> A\nA --> B : go\n' lean-goal: A"
        r = state_to_lean(text)
        titles = [f.title for f in _fixes_for(r, "no_dead_ends")]
        self.assertTrue(any("B --> [*]" in t for t in titles), titles)
        self.assertTrue(any("B --> A" in t for t in titles), titles)
        self.assertFixClears(text, "no_dead_ends", "B --> [*]", event="stop")

    def test_unreachable_state_gets_a_way_in(self) -> None:
        self.assertFixClears("[*] --> A\nA --> A : t\nC --> A : back", "all_reachable", "into C", event="enter")

    def test_nondeterminism_removes_the_extra_arrow(self) -> None:
        text = "[*] --> A\nA --> B : go\nA --> C : go\nB --> A : b\nC --> A : c"
        fixed = self.assertFixClears(text, "deterministic", "Remove A --> C : go (line 3)")
        self.assertNotIn("A --> C", fixed)

    def test_never_removes_the_last_arrow_of_the_counterexample(self) -> None:
        text = ESP32.replace("@enduml", "' property: never Restarting\n@enduml")
        fixed = self.assertFixClears(text, "never Restarting", "Remove Broadcasting --> Restarting")
        self.assertNotIn("streamInterrupted", fixed)

    def test_reach_and_always_reach(self) -> None:
        text = ESP32.replace("@enduml", "' property: from Broadcasting can reach Off\n@enduml")
        self.assertFixClears(text, "can reach Off", "Broadcasting --> Off", event="shutdown")
        text = "[*] --> A\nA --> B : go\nB --> B : spin\n' property: can always reach A"
        self.assertFixClears(text, "always reach A", "B --> A", event="reset")

    def test_on_rewrites_or_adds_the_arrow(self) -> None:
        text = ESP32.replace("@enduml", "' property: Broadcasting on wifiLost goes to Off\n@enduml")
        fixed = self.assertFixClears(text, "goes to Off", "Change line")
        self.assertIn("Broadcasting --> Off : wifiLost", fixed)
        r = state_to_lean(ESP32.replace("@enduml", "' property: Off on wifiLost goes to Off\n@enduml"))
        fix = _fixes_for(r, "Off on wifiLost")[0]
        self.assertFalse(fix.needs_event)  # the event is named by the property itself

    def test_ignores_removes_the_arrow(self) -> None:
        text = ESP32.replace("@enduml", "' property: Broadcasting ignores wifiLost\n@enduml")
        self.assertFixClears(text, "ignores wifiLost", "Remove")

    def test_fix_shape(self) -> None:
        text = ESP32.replace("Restarting --> Broadcasting : streamRestarted\n", "")
        fix = _fixes_for(state_to_lean(text), "recovers")[0]
        d = fix.as_dict()
        self.assertEqual(set(d), {"warning", "title", "diagram", "needs_event", "default_event"})
        self.assertTrue(d["needs_event"])
        self.assertIn(EVENT_TOKEN, d["diagram"])

    def test_no_warnings_no_fixes(self) -> None:
        self.assertEqual(state_to_lean(ESP32).fixes, [])

    def test_quoted_names_stay_quoted(self) -> None:
        text = '[*] --> "wifi lost"\n"wifi lost" --> B : go\n\' lean-goal: "wifi lost"'
        fix = _fixes_for(state_to_lean(text), "recovers")[0]
        self.assertIn('B --> "wifi lost" : ', fix.diagram)
        self.assertFalse(any("recovers" in w for w in state_to_lean(_apply(fix)).warnings))


if __name__ == "__main__":
    unittest.main()


class HierarchicalFixTest(unittest.TestCase):
    def test_fix_uses_diagram_names(self) -> None:
        text = ("[*] --> Idle\nstate Active {\n[*] --> Running\nRunning --> Paused : pause\n"
                "state Orphan\n}\nIdle --> Active : start\nActive --> Idle : stop")
        r = state_to_lean(text)
        self.assertTrue(r.fixes)
        for f in r.fixes:
            self.assertNotIn("Active_", f.diagram)
        self.assertTrue(any("--> Orphan" in f.diagram for f in r.fixes))

    def test_no_arrow_fix_for_product_state(self) -> None:
        text = ("[*] --> On\nstate On {\n[*] --> A\nA --> B : go\n--\n[*] --> X\nX --> Y : go\n}")
        r = state_to_lean(text)
        self.assertTrue(r.warnings)
        for f in r.fixes:
            self.assertNotIn("On_", f.diagram)
