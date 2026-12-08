"""Every problem at once, a Fix for the mechanical ones, and the stray '/' warning."""
from __future__ import annotations

import unittest

from diagram_agent.codegen import check_diagram

TWO_COMPOSITES = """[*] --> On : boot
state On {
  state "Net Up" as Net
  state App
  Net --> App : ready
}
On --> Off : cut
state "Powered off" as Off {
  Off : no battery
}
Off --> Setup : restored
state Setup {
  Later --> Last : next
  First --> Later : go
}
"""


class AllProblemsTest(unittest.TestCase):
    def test_lists_every_problem_with_the_lines_as_written(self) -> None:
        got = check_diagram(TWO_COMPOSITES)
        self.assertEqual([p["line"] for p in got["problems"]], [1, 2, 8, 12], got["problems"])
        self.assertEqual(got["problem"], got["problems"][0])

    def test_a_later_problem_of_another_kind_is_listed_too(self) -> None:
        got = check_diagram("[*] --> A : x\nA --> B : go\nA --> C : go")
        self.assertEqual([p["line"] for p in got["problems"]], [1, 3], got["problems"])
        self.assertIsNone(got["fixed"])
        self.assertEqual(got["changes"], [])

    def test_a_ready_diagram_has_none(self) -> None:
        got = check_diagram("[*] --> A\nA --> B : go")
        self.assertEqual((got["problems"], got["changes"]), ([], []))


class FixTest(unittest.TestCase):
    def test_fix_makes_it_ready_and_says_what_it_did(self) -> None:
        got = check_diagram(TWO_COMPOSITES)
        self.assertIsNotNone(got["fixed"], got)
        after = check_diagram(got["fixed"])
        self.assertTrue(after["ready"], (got["fixed"], after["problem"]))
        said = "\n".join(got["changes"])
        for words in ("boot", "[*] --> Net", "[*] --> First", "Off"):
            self.assertIn(words, said)
        self.assertIn("  [*] --> Net\n", got["fixed"])
        self.assertIn("Off : no battery", got["fixed"])

    def test_each_concurrent_region_gets_its_own_start(self) -> None:
        got = check_diagram("[*] --> P\nstate P {\n  A --> A2 : a\n  --\n  B --> B2 : b\n}")
        self.assertTrue(check_diagram(got["fixed"])["ready"], got)

    def test_windows_line_endings_survive(self) -> None:
        got = check_diagram("[*] --> P : x\r\nstate P {\r\n  A --> B : a\r\n}\r\n")
        self.assertTrue(got["fixed"].endswith("}\r\n"), repr(got["fixed"]))
        self.assertEqual(got["fixed"].count("\r\n"), got["fixed"].count("\n"))

    def test_mermaid_problems_are_not_rewritten(self) -> None:
        got = check_diagram("stateDiagram-v2\n[*] --> A : x\nA --> B : go")
        self.assertIsNone(got["fixed"])


class SlashWarningTest(unittest.TestCase):
    def test_warns_when_the_slash_looks_accidental(self) -> None:
        for label in ("Crash / Drop [restart]", "Launch /opt/app/run"):
            with self.subTest(label):
                got = check_diagram(f"[*] --> A\nA --> B : {label}")
                self.assertTrue(any(w.startswith("line 2:") and "'/'" in w for w in got["warnings"]), got)

    def test_an_ordinary_action_is_quiet(self) -> None:
        for label in ("go [ok] / beep", "go / arr[0] = 1", "go / ratio = a/b", "go / total[i] += 1"):
            with self.subTest(label):
                self.assertEqual(check_diagram(f"[*] --> A\nA --> B : {label}")["warnings"], [])

    def test_warned_even_while_not_ready(self) -> None:
        got = check_diagram("[*] --> A : x\nA --> B : Launch /opt/app/run")
        self.assertTrue(got["warnings"], got)


if __name__ == "__main__":
    unittest.main()
