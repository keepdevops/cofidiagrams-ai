"""Fix ✦ on a valid state diagram names arrows with no event that leave one state
for different places: nothing could choose between them. Arrows that are right
without a name (a lone one, a fork, a choice, ones with conditions) stay."""
from __future__ import annotations

import unittest

from diagram_agent.corrector import Corrector, Settings
from diagram_agent.lean.fixes import name_unlabeled
from diagram_agent.plantuml import ValidationResult

HUB = ("@startuml\n[*] --> Booting\nBooting --> MainLoop\nMainLoop --> Idle\nIdle --> MainLoop\n"
       "MainLoop --> Error\nError --> MainLoop\n@enduml")


class NameUnlabeledTest(unittest.TestCase):
    def test_names_every_clashing_arrow_and_nothing_else(self) -> None:
        text, named = name_unlabeled(HUB)
        self.assertEqual(text, HUB.replace("MainLoop --> Idle", "MainLoop --> Idle : toIdle")
                                  .replace("MainLoop --> Error", "MainLoop --> Error : toError"))
        self.assertEqual(named, ["line 4: toIdle", "line 6: toError"])

    def test_does_not_reuse_an_event_of_that_state(self) -> None:
        text, _ = name_unlabeled("[*] --> A\nA --> A : toB\nA --> B\nA --> C : / beep")
        self.assertIn("A --> B : toB2\n", text)
        self.assertIn("A --> C : toC / beep", text)

    def test_leaves_arrows_that_are_right_without_a_name(self) -> None:
        for text in ("[*] --> A\nA --> B\nB --> A : go",
                     "[*] --> A\nA --> B : [ready]\nA --> C : [busy]",
                     "[*] --> A\nA --> B : [ready]\nA --> C",
                     "[*] --> A\nstate f <<fork>>\nA --> f : go\nf --> B\nf --> C",
                     "[*] --> A\nstate c <<choice>>\nA --> c : go\nc --> B\nc --> C",
                     "Alice -> Bob : hi\nAlice -> Carol",
                     "class A\nA --> B\nA --> C"):
            with self.subTest(text):
                self.assertEqual(name_unlabeled(text), (text, []))


class FixButtonTest(unittest.TestCase):
    def setUp(self) -> None:
        self.corrector = Corrector(Settings())
        self.corrector._validate = lambda text: ValidationResult(True)

    def test_fix_names_the_arrows_without_a_model(self) -> None:
        got = self.corrector.fix(HUB)
        self.assertTrue(got.ok)
        self.assertIn("MainLoop --> Idle : toIdle", got.diagram)
        self.assertIn("line 4: toIdle, line 6: toError", got.note)

    def test_fix_leaves_a_good_diagram_alone(self) -> None:
        good = "@startuml\n[*] --> A\nA --> B : go\n@enduml"
        got = self.corrector.fix(good)
        self.assertEqual((got.diagram, got.note), (good, "Already valid; no fix needed."))


if __name__ == "__main__":
    unittest.main()
