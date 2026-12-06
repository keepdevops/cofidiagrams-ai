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


if __name__ == "__main__":
    unittest.main()
