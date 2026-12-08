"""'Fix all': every unnamed arrow gets an event; none is removed."""
from __future__ import annotations

import unittest

from diagram_agent.lean import state_to_lean as to_lean

DIAGRAM = """@startuml
[*] --> Booting
Booting --> MainLoop
MainLoop --> Idle : toIdle
Idle --> MainLoop : [calm] / rest
@enduml"""


def unnamed(warnings: list[str]) -> list[str]:
    return [w for w in warnings if "no event label" in w]


class FixAllTest(unittest.TestCase):
    def test_names_every_unnamed_arrow_and_keeps_them_all(self) -> None:
        result = to_lean(DIAGRAM)
        self.assertTrue(unnamed(result.warnings))
        fixed = result.fix_all
        self.assertIn("Booting --> MainLoop : toMainLoop", fixed)
        self.assertIn("Idle --> MainLoop : toMainLoop [calm] / rest", fixed)
        self.assertEqual(fixed.count("-->"), DIAGRAM.count("-->"))
        self.assertEqual(unnamed(to_lean(fixed).warnings), [])

    def test_nothing_to_name(self) -> None:
        self.assertIsNone(to_lean("@startuml\n[*] --> A\nA --> B : go\n@enduml").fix_all)

    def test_not_offered_for_mermaid(self) -> None:
        self.assertIsNone(to_lean("stateDiagram-v2\n  [*] --> A\n  A --> B\n").fix_all)


if __name__ == "__main__":
    unittest.main()
