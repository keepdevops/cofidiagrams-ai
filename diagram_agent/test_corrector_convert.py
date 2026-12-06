"""Corrector.convert must report the real validation result (no silent ok=True)."""
from __future__ import annotations

import unittest

from diagram_agent.corrector import Corrector, Settings
from diagram_agent.plantuml import ValidationResult


class _FakeValidator:
    def __init__(self, ok: bool) -> None:
        self.ok = ok

    def validate(self, text: str) -> ValidationResult:
        return ValidationResult(self.ok, None if self.ok else "Syntax Error?", None if self.ok else 2)


class PlantumlPassthroughTest(unittest.TestCase):
    def _convert(self, valid: bool):
        c = Corrector(Settings())
        c.validator = _FakeValidator(valid)
        return c.convert("@startuml\nA -> \n@enduml")

    def test_invalid_plantuml_is_not_ok(self) -> None:
        t = self._convert(valid=False)
        self.assertFalse(t.ok)
        self.assertEqual(t.last_error, "Syntax Error?")

    def test_valid_plantuml_is_ok(self) -> None:
        self.assertTrue(self._convert(valid=True).ok)


ESP32 = """@startuml
title ESP32 camera
' lean-goal: Broadcasting
[*] --> Off
Off --> Connecting : powerOn
Connecting --> Broadcasting : wifiUp
Broadcasting --> Connecting : wifiLost
@enduml"""


class LeanTargetTest(unittest.TestCase):
    def setUp(self) -> None:
        self.c = Corrector(Settings())
        self.c.validator = _FakeValidator(False)  # must not be consulted for Lean

    def test_state_diagram_to_lean(self) -> None:
        t = self.c.convert(ESP32, target="lean4")
        self.assertTrue(t.ok)
        self.assertIn("namespace ESP32Camera", t.diagram)
        self.assertIn("theorem recovers", t.diagram)
        self.assertEqual(t.warnings, [])
        self.assertIn("theorem", t.note)

    def test_failing_property_is_a_warning_not_an_error(self) -> None:
        t = self.c.convert("[*] --> A\nA --> B : go", target="lean4")
        self.assertTrue(t.ok)
        self.assertTrue(any(w.startswith("no_dead_ends") for w in t.warnings))

    def test_unsupported_reports_line(self) -> None:
        t = self.c.convert("@startuml\n[*] --> A\nstate A {\n}\n@enduml", target="lean4")
        self.assertFalse(t.ok)
        self.assertEqual(t.diagram, "")
        self.assertIn("composite", t.last_error)
        self.assertEqual(t.attempts[0].result.error_line, 3)


if __name__ == "__main__":
    unittest.main()
