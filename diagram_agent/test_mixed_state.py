"""A component diagram with state syntax in it is repaired without the model."""
from __future__ import annotations

import unittest
from unittest import mock

from diagram_agent.corrector import Corrector, Settings
from diagram_agent.mixed_state import as_state
from diagram_agent.plantuml import ValidationResult

MIXED = '@startuml\nrectangle "Net" as Net {\n  component "Up" as Up\n  Up --> [*]\n}\n[*] --> Net\n@enduml'


class AsStateTest(unittest.TestCase):
    def test_boxes_become_states(self) -> None:
        self.assertEqual(
            as_state(MIXED),
            '@startuml\nstate "Net" as Net {\n  state "Up" as Up\n  Up --> [*]\n}\n[*] --> Net\n@enduml')

    def test_only_a_mix_is_touched(self) -> None:
        self.assertIsNone(as_state('@startuml\nrectangle A\ncomponent B\nA --> B\n@enduml'))
        self.assertIsNone(as_state('@startuml\n[*] --> A\n@enduml'))

    def test_fix_uses_it_before_any_model_call(self) -> None:
        corrector = Corrector(Settings(engine="builtin"))

        def validate(text: str) -> ValidationResult:
            return ValidationResult("rectangle" not in text, None if "rectangle" not in text else "Syntax Error?")

        with mock.patch.object(corrector, "_validate", validate), \
                mock.patch.object(corrector, "_call", side_effect=AssertionError("the model was asked")):
            got = corrector.fix(MIXED)
        self.assertTrue(got.ok)
        self.assertIn('state "Up" as Up', got.diagram)
        self.assertIn("state", got.note)


if __name__ == "__main__":
    unittest.main()
