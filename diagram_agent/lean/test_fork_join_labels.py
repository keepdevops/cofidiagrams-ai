"""A condition or event the flattener can't carry through a fork or join is
refused with its line, never dropped: otherwise Lean proves a different machine."""
from __future__ import annotations

import unittest

from diagram_agent.lean import state_to_lean
from diagram_agent.lean.model import UnsupportedDiagram
from diagram_agent.lean.test_flatten import FORK_JOIN
from diagram_agent.website import build_site

DROPPED = {  # name -> (diagram, line, words in the message)
    "condition on a fork branch": (FORK_JOIN.replace("fork1 --> A1", "fork1 --> A1 : [x]"), 12, "condition"),
    "condition into a join": (FORK_JOIN.replace("A2 --> join1", "A2 --> join1 : [ok]"), 14, "condition"),
    "event out of a join": (FORK_JOIN.replace("join1 --> Done", "join1 --> Done : later"), 16, "event"),
}


class ForkJoinLabelTest(unittest.TestCase):
    def test_lean_and_website_refuse_with_the_line(self) -> None:
        for name, (text, line, words) in DROPPED.items():
            for export in (state_to_lean, build_site):
                with self.subTest(name, export=export.__name__):
                    with self.assertRaises(UnsupportedDiagram) as caught:
                        export(text)
                    self.assertEqual(caught.exception.line, line, str(caught.exception))
                    self.assertIn(words, str(caught.exception))

    def test_what_is_carried_through_is_still_accepted(self) -> None:
        kept = FORK_JOIN.replace("join1 --> Done", "join1 --> Done : [ok]")
        kept = kept.replace("Idle --> fork1 : begin", "Idle --> fork1 : begin [ready]")
        guards = {t.guard for t in state_to_lean(kept).machine.transitions}
        self.assertLessEqual({"ok", "ready"}, guards)


if __name__ == "__main__":
    unittest.main()
