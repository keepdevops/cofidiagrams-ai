"""Reading a diagram, and refusing what can't be coded faithfully."""
from __future__ import annotations

import unittest

from diagram_agent.codegen.compute.reading import read
from diagram_agent.codegen.tests.samples import SAMPLES
from diagram_agent.lean.model import UnsupportedDiagram


class ReadTest(unittest.TestCase):
    def test_every_sample_reads(self) -> None:
        for name, text in SAMPLES.items():
            with self.subTest(name):
                r = read(text)
                self.assertLess(r.initial, len(r.states))

    def test_automatic_arrows_are_not_events(self) -> None:
        r = read(SAMPLES["auto_chain"])
        self.assertEqual(r.events, ("go",))
        self.assertIn(r.states.index("B"), r.auto)

    def test_one_state_and_no_arrows(self) -> None:
        r = read(SAMPLES["lonely"])
        self.assertEqual((r.states, r.events, r.moves, r.auto), (("Only",), (), {}, {}))


class RefusalTest(unittest.TestCase):
    def test_unnamed_arrows_lists_every_line_to_name(self) -> None:
        text = "[*] --> Hub\nHub --> A\nA --> Hub\nHub --> B\nB --> Hub\nHub --> C"
        self.refuse(text, 6, "no event leave one state for different places (lines 2, 4, 6)")

    def refuse(self, text: str, line: int, words: str) -> None:
        with self.assertRaises(UnsupportedDiagram) as caught:
            read(text)
        self.assertEqual(caught.exception.line, line, str(caught.exception))
        self.assertIn(words, str(caught.exception))

    def test_two_plain_arrows_same_event(self) -> None:
        self.refuse("[*] --> A\nA --> B : go\nA --> C : go", 3, "two arrows")

    def test_plain_automatic_arrow_beside_event_arrows(self) -> None:
        self.refuse("[*] --> A\nA --> B : go\nA --> C", 3, "could never")

    def test_ring_of_automatic_arrows(self) -> None:
        self.refuse("[*] --> A\nA --> B\nB --> A", 2, "ring")

    def test_reader_blockers(self) -> None:
        self.refuse("[*] --> A : go", 1, "start arrow")
        self.refuse("[*] --> A\nA : entry / x", 2, "entry /")
        self.refuse("[*] --> A\nA --> B : tau", 2, "tau")

    def test_action_on_a_fork_or_join_arrow(self) -> None:
        self.refuse(SAMPLES["fork_join"].replace("f --> A1", "f --> A1 : / x"), 12, "fork or join")

    def test_condition_or_event_that_a_fork_or_join_would_drop(self) -> None:
        base = SAMPLES["fork_join"]
        self.refuse(base.replace("f --> A1", "f --> A1 : [x]"), 12, "fork or join")
        self.refuse(base.replace("A2 --> j", "A2 --> j : done [ok]").replace("B2 --> j", "B2 --> j : done"),
                    14, "fork or join")
        self.refuse(base.replace("j --> Done", "j --> Done : later"), 16, "fork or join")

    def test_condition_leaving_a_join_is_kept(self) -> None:
        self.assertEqual(read(SAMPLES["fork_join"].replace("j --> Done", "j --> Done : [ok]")).conditions, ("ok",))

    def test_else_is_not_a_condition(self) -> None:
        for word in ("else", "Otherwise"):
            self.refuse(f"[*] --> A\nA --> B : go [x]\nA --> C : go [{word}]", 3, "no condition")

    def test_an_arrow_that_can_never_be_taken_is_reported(self) -> None:
        got = read("[*] --> Busy\nstate Busy {\n[*] --> S1\nS1 --> S2 : next\n}\nBusy --> Done")
        self.assertTrue(any(w.startswith("line 6:") and "never" in w for w in got.warnings), got.warnings)

    def test_samples_have_no_never_taken_arrows(self) -> None:
        for name, text in SAMPLES.items():
            with self.subTest(name):
                self.assertEqual([w for w in read(text).warnings if "never be taken" in w], [])

    def test_control_character(self) -> None:
        self.refuse("[*] --> A\nA --> B : go\x00now", 2, "control character")
        self.refuse("[*] --> A\nA --> B : go [a\rb]", 2, "control character")
        self.refuse("[*] --> A\nA --> B : go \ud800", 2, "control character")

    def test_windows_line_endings_are_fine(self) -> None:
        self.assertEqual(read("[*] --> A\r\nA --> B : go\r\n").events, ("go",))

    def test_too_many_conditions(self) -> None:
        arrows = "\n".join(f"A --> S{i} : go [c{i}]" for i in range(11))
        self.refuse(f"[*] --> A\n{arrows}", 12, "conditions")

    def test_flowchart(self) -> None:
        self.refuse("flowchart TD\nA --> B", 1, "flowchart")


if __name__ == "__main__":
    unittest.main()
