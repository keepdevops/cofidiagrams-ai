"""Parser tests for the hierarchy record (composite states, regions, pseudo-states).
The flattening itself is tested in test_flatten.py."""
from __future__ import annotations

import unittest

from diagram_agent.lean.mermaid_state import mermaid_state_to_plantuml
from diagram_agent.lean.model import UnsupportedDiagram
from diagram_agent.lean.parse_state import parse_hierarchy

COMPOSITE = """[*] --> Idle
state Active {
[*] --> Running
Running --> Paused : pause
Paused --> [*]
}
Idle --> Active : start"""

CONCURRENT = """[*] --> On
state On {
  [*] --> A
  A --> B : go
  --
  [*] --> X
  X --> Y : go
}"""


class HierarchyRecordTest(unittest.TestCase):
    def test_composite_records_parent_and_initial(self) -> None:
        m, h = parse_hierarchy(COMPOSITE)
        self.assertEqual(h.composites, {"Active": 2})
        self.assertEqual(h.parent["Running"], ("Active", 0))
        self.assertEqual(h.initials[("Active", 0)], ("Running", 3))
        self.assertEqual(m.initial, "Idle")
        self.assertNotIn("Running", m.finals)
        self.assertNotIn("Idle", h.parent)

    def test_concurrent_regions_counted(self) -> None:
        _, h = parse_hierarchy(CONCURRENT)
        self.assertEqual(h.regions["On"], 2)
        self.assertEqual(h.parent["A"], ("On", 0))
        self.assertEqual(h.parent["X"], ("On", 1))
        self.assertEqual(h.initials[("On", 1)], ("X", 6))

    def test_inner_final_scoped(self) -> None:
        m, h = parse_hierarchy(COMPOSITE)
        self.assertEqual(h.final_scope[5], ("Active", 0))
        self.assertEqual(m.finals, [])

    def test_pseudo_kinds(self) -> None:
        _, h = parse_hierarchy("[*] --> A\nstate c <<choice>>\nstate f <<fork>>\nstate j <<join>>\nA --> c")
        self.assertEqual(h.pseudo, {"c": "choice", "f": "fork", "j": "join"})
        self.assertFalse(h.is_flat())

    def test_choice_only_is_flat(self) -> None:
        _, h = parse_hierarchy("[*] --> A\nstate c <<choice>>\nA --> c\nc --> B : [ok]")
        self.assertTrue(h.is_flat())

    def test_flat_diagram_is_flat(self) -> None:
        _, h = parse_hierarchy("[*] --> A\nA --> B : go")
        self.assertTrue(h.is_flat())


class HierarchyRejectTest(unittest.TestCase):
    def assertUnsupported(self, text: str, line: int, word: str) -> None:
        with self.assertRaises(UnsupportedDiagram) as cm:
            parse_hierarchy(text)
        self.assertEqual(cm.exception.line, line)
        self.assertIn(word, str(cm.exception))

    def test_concurrency_outside_composite_rejected(self) -> None:
        self.assertUnsupported("[*] --> A\n--", 2, "enclosing composite")

    def test_stray_closing_brace(self) -> None:
        self.assertUnsupported("[*] --> A\n}", 2, "}")

    def test_unclosed_composite(self) -> None:
        self.assertUnsupported("[*] --> A\nstate A {\n[*] --> B", 2, "never closed")

    def test_two_starts_in_one_region(self) -> None:
        self.assertUnsupported("[*] --> A\nstate A {\n[*] --> B\n[*] --> C\n}", 4, "initial")

    def test_history_still_rejected(self) -> None:
        self.assertUnsupported("[*] --> A\nA --> [H]", 2, "history")

    def test_other_stereotype_rejected(self) -> None:
        self.assertUnsupported("[*] --> A\nstate e <<entryPoint>>", 2, "entryPoint")

    def test_hyphen_name_hint(self) -> None:
        with self.assertRaises(UnsupportedDiagram) as cm:
            parse_hierarchy("[*] --> idle-state")
        self.assertIn('"idle-state"', str(cm.exception))
        self.assertIn("idle_state", str(cm.exception))


class MermaidHierarchyTest(unittest.TestCase):
    def test_mermaid_braces_pass_through(self) -> None:
        text = "stateDiagram-v2\n  [*] --> On\n  state On {\n    [*] --> A\n    --\n    [*] --> X\n  }\n"
        puml = mermaid_state_to_plantuml(text).split("\n")
        self.assertEqual(puml[2].strip(), "state On {")
        self.assertEqual(puml[4].strip(), "--")
        self.assertEqual(puml[6].strip(), "}")
        _, h = parse_hierarchy("\n".join(puml))
        self.assertEqual(h.regions["On"], 2)


if __name__ == "__main__":
    unittest.main()
