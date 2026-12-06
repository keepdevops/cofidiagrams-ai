"""Emitter + property tests: StateMachine -> Lean 4 source (core Lean, no Mathlib)."""
from __future__ import annotations

import pathlib
import unittest

from diagram_agent.lean import state_to_lean
from diagram_agent.lean.emit_lean import lean_ident, namespace_for
from diagram_agent.lean.properties import check_properties
from diagram_agent.lean.parse_state import parse_state_diagram
from diagram_agent.lean.test_parse_state import ESP32

FIXTURE = pathlib.Path(__file__).with_name("fixtures") / "esp32.lean"


class IdentTest(unittest.TestCase):
    def test_lower_camel(self) -> None:
        self.assertEqual(lean_ident("Off"), "off")
        self.assertEqual(lean_ident("Waiting for WiFi"), "waitingForWiFi")
        self.assertEqual(lean_ident("ESP32Cam"), "esp32Cam")
        self.assertEqual(lean_ident("wifi-lost"), "wifiLost")

    def test_digit_reserved_empty(self) -> None:
        self.assertEqual(lean_ident("2fast"), "s2fast")
        self.assertEqual(lean_ident("end"), "«end»")
        self.assertEqual(lean_ident("!!"), "x")

    def test_namespace(self) -> None:
        self.assertEqual(namespace_for("ESP32 camera"), "ESP32Camera")
        self.assertEqual(namespace_for(None), "StateMachine")
        self.assertEqual(namespace_for("3 things"), "M3Things")


class PropertiesTest(unittest.TestCase):
    def test_esp32_all_hold(self) -> None:
        props = {p.name: p for p in check_properties(parse_state_diagram(ESP32))}
        self.assertEqual(set(props), {"deterministic", "all_reachable", "no_dead_ends", "recovers"})
        self.assertTrue(all(p.holds for p in props.values()), props)

    def test_failures_are_explained(self) -> None:
        m = parse_state_diagram("[*] --> A\nA --> B : go\nA --> C : go\nD --> A : back\n' lean-goal: A")
        props = {p.name: p for p in check_properties(m)}
        self.assertFalse(props["deterministic"].holds)
        self.assertIn("A on go", props["deterministic"].detail)
        self.assertFalse(props["all_reachable"].holds)
        self.assertIn("D", props["all_reachable"].detail)
        self.assertFalse(props["no_dead_ends"].holds)
        self.assertIn("B", props["no_dead_ends"].detail)
        self.assertFalse(props["recovers"].holds)

    def test_no_goal_no_recovers(self) -> None:
        names = [p.name for p in check_properties(parse_state_diagram("[*] --> A\nA --> [*] : stop"))]
        self.assertNotIn("recovers", names)


class EmitTest(unittest.TestCase):
    def test_esp32_matches_golden_file(self) -> None:
        self.assertEqual(state_to_lean(ESP32).lean, FIXTURE.read_text())

    def test_failing_property_is_commented_out_and_warned(self) -> None:
        r = state_to_lean("[*] --> A\nA --> B : go\nC --> A : back")
        self.assertIn("-- ✗ all_reachable", r.lean)
        self.assertNotIn("\ntheorem all_reachable", r.lean)  # only the commented-out form
        self.assertTrue(any("all_reachable" in w for w in r.warnings))

    def test_nondeterministic_uses_list_step(self) -> None:
        r = state_to_lean("[*] --> A\nA --> B : go\nA --> C : go")
        self.assertIn("def step : State → Event → List State", r.lean)
        self.assertIn("| .a, .go => [.b, .c]", r.lean)

    def test_final_state_adds_done(self) -> None:
        r = state_to_lean("[*] --> A\nA --> [*] : stop")
        self.assertIn("| done", r.lean)
        self.assertIn("| .a, .stop => some .done", r.lean)
        self.assertIn("| .done => true", r.lean)

    def test_no_wildcard_when_step_is_total(self) -> None:
        r = state_to_lean("[*] --> A\nA --> A : tick")
        self.assertNotIn("| _, _ =>", r.lean)

    def test_long_names_documented(self) -> None:
        r = state_to_lean('state "Waiting for WiFi" as Wait\n[*] --> Wait')
        self.assertIn("/-- Waiting for WiFi -/", r.lean)


if __name__ == "__main__":
    unittest.main()
