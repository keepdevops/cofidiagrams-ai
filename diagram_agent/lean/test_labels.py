"""Arrow labels, and the facts the reader records for code generation."""
from __future__ import annotations

import unittest

from diagram_agent.lean.labels import split_label
from diagram_agent.lean.parse_state import parse_hierarchy, parse_state_diagram


class SplitLabelTest(unittest.TestCase):
    def test_event_guard_action(self) -> None:
        self.assertEqual(split_label("retry [n < 3] / inc"), ("retry", "n < 3", "inc"))

    def test_slash_inside_a_condition_is_not_an_action(self) -> None:
        self.assertEqual(split_label("go [a/b > 1]"), ("go", "a/b > 1", None))

    def test_action_only(self) -> None:
        self.assertEqual(split_label("/ beep"), ("", None, "beep"))

    def test_no_label(self) -> None:
        self.assertEqual(split_label(None), ("", None, None))


class ReaderFactsTest(unittest.TestCase):
    def test_arrow_without_event_is_marked_automatic(self) -> None:
        t = parse_state_diagram("[*] --> A\nA --> B\n").transitions[0]
        self.assertEqual((t.auto, t.event, t.action), (True, "tau", None))

    def test_action_is_kept(self) -> None:
        t = parse_state_diagram("[*] --> A\nA --> B : go / beep\n").transitions[0]
        self.assertEqual((t.auto, t.action), (False, "beep"))

    def test_blockers_name_the_line(self) -> None:
        cases = {
            "[*] --> A : go": 1,
            "[*] --> S\nstate S {\n[*] --> X : / a\n}": 3,
            "[*] --> A\nA : entry / x": 2,
            "[*] --> A\nA : exit / x": 2,
            "[*] --> A\nA : do / x": 2,
            '[*] --> A\nstate "A" as A : entry / x': 2,
            "[*] --> A\nA --> B : tau": 2,
            "[*] --> A\nA --> B : e [a] [b]": 2,
            "[*] --> A\nA --> B : e []": 2,
        }
        for text, line in cases.items():
            with self.subTest(text):
                m, _ = parse_hierarchy(text)
                self.assertEqual([n for n, _ in m.blockers], [line])

    def test_plain_description_is_not_a_blocker(self) -> None:
        m, _ = parse_hierarchy("[*] --> A\nA : waiting for input\nA : do not disturb")
        self.assertEqual(m.blockers, [])


if __name__ == "__main__":
    unittest.main()
