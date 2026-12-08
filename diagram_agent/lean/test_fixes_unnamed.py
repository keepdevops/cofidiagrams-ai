"""Arrows with no event all read as 'tau', so several from one state look like a
clash. The fix is to name them; offering to delete them would break the machine."""
from __future__ import annotations

import unittest

from diagram_agent.lean import state_to_lean
from diagram_agent.lean.fixes import EVENT_TOKEN

HUB = ("@startuml\n[*] --> Boot\nBoot --> Loop\nLoop --> Idle\nIdle --> Loop\n"
       "Loop --> Error\nError --> Loop\n@enduml")


def _clash_fixes(result) -> list:
    return [f for f in result.fixes if "deterministic" in f.warning]


class UnnamedArrowFixTest(unittest.TestCase):
    def test_offers_to_name_each_arrow_and_never_to_remove(self) -> None:
        fixes = _clash_fixes(state_to_lean(HUB))
        self.assertEqual([f.title for f in fixes], ["Name the event on line 4: Loop --> Idle",
                                                    "Name the event on line 6: Loop --> Error"])
        self.assertTrue(all(f.needs_event for f in fixes))
        self.assertEqual([f.default_event for f in fixes], ["toIdle", "toError"])
        self.assertIn(f"Loop --> Idle : {EVENT_TOKEN}\nIdle --> Loop\n", fixes[0].diagram)

    def test_applying_clears_the_warning_and_keeps_every_state(self) -> None:
        fix = _clash_fixes(state_to_lean(HUB))[0]
        after = state_to_lean(fix.diagram.replace(EVENT_TOKEN, "idle"))
        self.assertFalse([w for w in after.warnings if "deterministic" in w or "unreachable" in w], after.warnings)
        self.assertEqual(len(after.fixes), 0)

    def test_condition_and_action_are_kept(self) -> None:
        text = "[*] --> A\nA --> B : [ready] / beep\n  A -down-> C :\nB --> A : b\nC --> A : c"
        first, second = _clash_fixes(state_to_lean(text))
        self.assertIn(f"\nA --> B : {EVENT_TOKEN} [ready] / beep\n", first.diagram)
        self.assertIn(f"\n  A -down-> C : {EVENT_TOKEN}\n", second.diagram)

    def test_inside_a_composite_state(self) -> None:
        text = "[*] --> On\nstate On {\n[*] --> A\nA --> B\nA --> C\nB --> A : b\nC --> A : c\n}"
        fixes = _clash_fixes(state_to_lean(text))
        self.assertEqual([f.title for f in fixes], ["Name the event on line 4: A --> B",
                                                    "Name the event on line 5: A --> C"])

    def test_mermaid_source_stays_mermaid(self) -> None:
        text = "stateDiagram-v2\n    [*] --> A\n    A --> B\n    A --> C\n    B --> A : b\n    C --> A : c\n"
        fix = _clash_fixes(state_to_lean(text))[0]
        self.assertIn(f"    A --> B : {EVENT_TOKEN}\n", fix.diagram)
        self.assertTrue(fix.diagram.startswith("stateDiagram-v2"))


if __name__ == "__main__":
    unittest.main()
