"""Tests for the deterministic repair of code-style brace blocks in activity diagrams."""
from __future__ import annotations

import unittest

from diagram_agent.activity_braces import repair_activity_braces
from diagram_agent.extract import normalize_plantuml

ESP32 = """@startuml
start
:ESP32Cam powers on;
:Loop {
:Check WiFi connection;
if (connection lost?) then (yes)
:Reconnect to WiFi;
endif
:If broadcasting interrupted {
:Restart broadcasting;
}
}
stop
@enduml"""


class RepairActivityBracesTest(unittest.TestCase):
    def test_esp32_loop_and_if(self) -> None:
        out = repair_activity_braces(ESP32)
        self.assertEqual(out, """@startuml
start
:ESP32Cam powers on;
repeat
:Check WiFi connection;
if (connection lost?) then (yes)
:Reconnect to WiFi;
endif
if (broadcasting interrupted?) then (yes)
:Restart broadcasting;
endif
repeat while (Continue?)
stop
@enduml""")

    def test_while_with_condition(self) -> None:
        out = repair_activity_braces(":While connected {\n:Send frame;\n}")
        self.assertEqual(out, "repeat\n:Send frame;\nrepeat while (connected?)")

    def test_other_label_becomes_partition(self) -> None:
        out = repair_activity_braces('  :Setup "camera" {\n  :Init;\n  }')
        self.assertEqual(out, "  partition \"Setup 'camera'\" {\n  :Init;\n  }")

    def test_condition_question_mark_not_doubled(self) -> None:
        out = repair_activity_braces(":If lost? {\n:Retry;\n}")
        self.assertEqual(out, "if (lost?) then (yes)\n:Retry;\nendif")

    def test_unclosed_block_is_closed_at_end(self) -> None:
        out = repair_activity_braces("@startuml\n:Loop {\n:Tick;\n@enduml")
        self.assertEqual(out, "@startuml\nrepeat\n:Tick;\nrepeat while (Continue?)\n@enduml")

    def test_unclosed_block_without_enduml(self) -> None:
        out = repair_activity_braces(":If x {\n:A;")
        self.assertEqual(out, "if (x?) then (yes)\n:A;\nendif")

    def test_leaves_valid_braces_alone(self) -> None:
        for text in ("class A {\n  +id: int\n}",
                     'partition "P" {\n:A;\n}',
                     ":map = {;\n:B;",
                     "@startuml\nA -> B : hi {\n@enduml"):
            self.assertEqual(repair_activity_braces(text), text)

    def test_stray_closing_brace_left_alone(self) -> None:
        text = ":A;\n}"
        self.assertEqual(repair_activity_braces(text), text)

    def test_idempotent(self) -> None:
        once = repair_activity_braces(ESP32)
        self.assertEqual(repair_activity_braces(once), once)

    def test_wired_into_normalize(self) -> None:
        out = normalize_plantuml(ESP32)
        self.assertIn("repeat while (Continue?)", out)
        self.assertNotIn(":Loop {", out)


if __name__ == "__main__":
    unittest.main()
