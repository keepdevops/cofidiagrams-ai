"""Your own properties: `' property: …` comments in the state diagram.

Parsing and Python checking need nothing; the compile tests need Lean and FAIL
without it (no quiet skips) unless SKIP_LEAN=1, like test_lean_compiles.py.
"""
from __future__ import annotations

import unittest

from diagram_agent.lean import UnsupportedDiagram, state_to_lean
from diagram_agent.lean.test_check_service import _LeanTest
from diagram_agent.lean.test_lean_compiles import _compile
from diagram_agent.lean.test_parse_state import ESP32

GOOD_PROPS = """
' property: from Broadcasting never Off
' property: from Off can reach Restarting
' property: can always reach Connecting
' property: Broadcasting on wifiLost goes to Connecting
' property: Off ignores wifiLost
"""
BAD_PROPS = """
' property: never Restarting
' property: from Restarting never Connecting
' property: from Broadcasting can reach Off
' property: Restarting on streamRestarted goes to Off
' property: Broadcasting ignores wifiLost
"""


def _with(props: str) -> str:
    return ESP32.replace("@enduml", props.strip() + "\n@enduml")


def _by_text(result) -> dict:
    return {p.text: p for p in result.user_properties}


class ParseTest(unittest.TestCase):
    def test_all_forms_parse_and_hold(self) -> None:
        r = state_to_lean(_with(GOOD_PROPS))
        self.assertEqual(len(r.user_properties), 5)
        self.assertTrue(all(p.holds for p in r.user_properties), [p.detail for p in r.user_properties])
        self.assertEqual(r.warnings, [])

    def test_keywords_are_case_insensitive_and_names_quotable(self) -> None:
        text = ESP32.replace("@enduml", "' Property: FROM \"Broadcasting\" NEVER Off\n@enduml")
        self.assertTrue(state_to_lean(text).user_properties[0].holds)

    def test_unknown_form_is_an_error_with_its_line(self) -> None:
        text = _with("' property: Off is lovely")
        line = text.split("\n").index("' property: Off is lovely") + 1
        with self.assertRaises(UnsupportedDiagram) as cm:
            state_to_lean(text)
        self.assertEqual(cm.exception.line, line)
        self.assertIn("never S", str(cm.exception))  # lists the forms it understands

    def test_unknown_state_is_an_error(self) -> None:
        with self.assertRaises(UnsupportedDiagram) as cm:
            state_to_lean(_with("' property: never Sleeping"))
        self.assertIn("Sleeping", str(cm.exception))

    def test_event_on_no_arrow_is_ignored_but_warned(self) -> None:
        r = state_to_lean(_with("' property: Off ignores fly\n' property: Off on fly goes to Connecting"))
        self.assertEqual([p.holds for p in r.user_properties], [True, False])
        self.assertEqual(sum("'fly'" in w and "spelling" in w for w in r.warnings), 1)
        self.assertIn("  | fly\n", r.lean)

    def test_final_state_by_star(self) -> None:
        text = "[*] --> Idle\nIdle --> Run : start\nRun --> [*] : stop\n' property: never [*]"
        p = state_to_lean(text).user_properties[0]
        self.assertFalse(p.holds)
        self.assertIn("start, stop", p.detail)


class CounterexampleTest(unittest.TestCase):
    def test_failures_explain_themselves(self) -> None:
        r = state_to_lean(_with(BAD_PROPS))
        props = _by_text(r)
        self.assertFalse(any(p.holds for p in props.values()))
        self.assertIn("powerOn, wifiUp, streamInterrupted", props["never Restarting"].detail)
        self.assertIn("streamRestarted, wifiLost", props["from Restarting never Connecting"].detail)
        self.assertIn("no sequence of events", props["from Broadcasting can reach Off"].detail)
        self.assertIn("goes to Broadcasting", props["Restarting on streamRestarted goes to Off"].detail)
        self.assertIn("goes to Connecting", props["Broadcasting ignores wifiLost"].detail)
        self.assertEqual(len([w for w in r.warnings if w.startswith("property")]), 5)
        self.assertNotIn("\ntheorem never_restarting", r.lean)
        self.assertIn("-- ✗ never Restarting", r.lean)

    def test_always_reach_lists_the_stuck_states(self) -> None:
        text = "[*] --> A\nA --> B : go\nB --> C : go\nC --> C : spin\n' property: can always reach A"
        p = state_to_lean(text).user_properties[0]
        self.assertFalse(p.holds)
        self.assertIn("B, C", p.detail)


class CompileTest(_LeanTest):
    def test_good_properties_are_proved_by_lean(self) -> None:
        r = state_to_lean(_with(GOOD_PROPS))
        ok, out = _compile(r.lean)
        self.assertTrue(ok, out)
        self.assertEqual(r.lean.count("\ntheorem "), 4 + 5 + 4)  # built-in + yours + helper lemmas

    def test_failing_properties_still_compile(self) -> None:
        ok, out = _compile(state_to_lean(_with(BAD_PROPS)).lean)
        self.assertTrue(ok, out)

    def test_lean_rejects_a_never_property_on_a_changed_machine(self) -> None:
        """Proof the `never` theorem is not vacuous: add Broadcasting --> Off to the step
        function after export, and Lean must reject the very same theorem."""
        lean = state_to_lean(_with("' property: from Broadcasting never Off")).lean
        broken = lean.replace("  | .broadcasting, .wifiLost => some .connecting\n",
                              "  | .broadcasting, .wifiLost => some .off\n")
        self.assertNotEqual(broken, lean)
        ok, out = _compile(broken)
        self.assertFalse(ok)
        self.assertIn("error", out)

    def test_nondeterministic_machine(self) -> None:
        text = ("[*] --> A\nA --> B : go\nA --> C : go\nB --> A : back\nC --> A : back\n"
                "' property: A on go goes to C\n' property: B ignores go\n' property: from B can reach C\n"
                "' property: from B never B")
        r = state_to_lean(text)
        self.assertEqual([p.holds for p in r.user_properties], [True, True, True, False])
        ok, out = _compile(r.lean)
        self.assertTrue(ok, out)


if __name__ == "__main__":
    unittest.main()


HIER = """[*] --> Idle
state Active {
[*] --> Running
Running --> Paused : pause
Paused --> Running : resume
}
Idle --> Active : start
Active --> Idle : stop
"""


class HierarchicalNamesTest(unittest.TestCase):
    def test_property_names_inner_leaf(self) -> None:
        r = state_to_lean(HIER + "' property: from Idle can reach Paused")
        p = r.user_properties[0]
        self.assertTrue(p.holds)
        self.assertEqual(p.args[-1], "Active_Paused")

    def test_property_names_composite_errors(self) -> None:
        with self.assertRaises(UnsupportedDiagram) as cm:
            state_to_lean(HIER + "' property: never Active")
        self.assertEqual(cm.exception.line, 9)
        self.assertIn("active in several Lean states", str(cm.exception))
        self.assertIn("Active_Running, Active_Paused", str(cm.exception))

    def test_goal_inner_leaf(self) -> None:
        r = state_to_lean("' lean-goal: Running\n" + HIER)
        self.assertEqual(r.machine.goal, "Active_Running")

    def test_goal_composite_errors(self) -> None:
        with self.assertRaises(UnsupportedDiagram) as cm:
            state_to_lean("' lean-goal: Active\n" + HIER)
        self.assertEqual(cm.exception.line, 1)
        self.assertIn("active in several Lean states", str(cm.exception))
        self.assertIn("Active_Running, Active_Paused", str(cm.exception))
