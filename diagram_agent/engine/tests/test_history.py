"""Every model call leaves one line: task, model, whether it passed, how long."""
from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from diagram_agent.corrector import Corrector, Settings
from diagram_agent.engine.data import history
from diagram_agent.engine.tests.fake_llama import FakeLlama
from diagram_agent.plantuml import ValidationResult

BROKEN = "@startuml\nAlice -> Bob : hi\nnot valid ((\n@enduml"
SECRET = "Alice -> SecretName : hi"


class _Script:
    def __init__(self, *verdicts: bool):
        self.verdicts = list(verdicts)

    def validate(self, text: str) -> ValidationResult:
        return ValidationResult(self.verdicts.pop(0), "Syntax Error")


class HistoryTest(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name
        self.path = Path(self.dir, "sub", "history.jsonl")

    def run_with(self, action, reply=(SECRET + "\n@enduml",), history_path=None):
        env = {"LLAMA_RUN_DIR": self.dir, "DIAGRAM_HISTORY": str(history_path or self.path)}
        with FakeLlama(["only"], list(reply)) as llama, \
                mock.patch.dict(os.environ, {**env, "LLAMA_URL": llama.url}):
            return action(Corrector(Settings()))

    def lines(self) -> list[dict]:
        return [json.loads(line) for line in self.path.read_text().splitlines()]

    def test_record_appends_json_lines(self) -> None:
        history.record(str(self.path), {"task": "fix"})
        history.record(str(self.path), {"task": "generate"})
        self.assertEqual([e["task"] for e in self.lines()], ["fix", "generate"])

    def test_fix_that_passes_on_the_second_call_writes_two_lines(self) -> None:
        def action(c):
            c.validator = _Script(False, False, True)
            return c.fix(BROKEN)
        self.assertTrue(self.run_with(action).ok)
        first, second = self.lines()
        self.assertEqual((first["ok"], second["ok"]), (False, True))
        self.assertEqual((second["task"], second["model"], second["checked"]), ("fix", "only", True))
        self.assertEqual(set(second), {"ts", "task", "model", "ok", "checked", "seconds"})
        self.assertNotIn("SecretName", self.path.read_text())  # no diagram text is stored

    def test_no_model_call_writes_nothing(self) -> None:
        def action(c):
            c.validator = _Script(True)
            return c.fix(BROKEN)
        self.run_with(action)
        self.assertFalse(self.path.exists())

    def test_mermaid_is_marked_unchecked(self) -> None:
        self.run_with(lambda c: c.convert("notes", target="mermaid", fmt="text"),
                      reply=("flowchart TD\n A-->B\n",))
        self.assertEqual([(e["task"], e["ok"], e["checked"]) for e in self.lines()],
                         [("mermaid", True, False)])

    def test_an_unusable_answer_counts_as_a_failure(self) -> None:
        self.run_with(lambda c: c.generate("a flow"), reply=())
        self.assertEqual([(e["task"], e["ok"]) for e in self.lines()], [("generate", False)])

    def test_lean_attempts_are_recorded(self) -> None:
        bad = {"ok": False, "theorems": [], "messages": [{"severity": "error", "line": 1, "message": "no"}]}
        good = {"ok": True, "theorems": [], "messages": []}
        with mock.patch("diagram_agent.corrector.check_lean", side_effect=[bad, good]):
            self.run_with(lambda c: c.lean_fix("theorem t : 1 = 1 := by simp"),
                          reply=("theorem t : 1 = 1 := rfl\n",))
        self.assertEqual([(e["task"], e["ok"]) for e in self.lines()], [("lean_fix", True)])

    def test_unwritable_history_is_logged_and_the_request_still_succeeds(self) -> None:
        def action(c):
            c.validator = _Script(False, True)
            return c.fix(BROKEN)
        blocker = Path(self.dir, "a-file")
        blocker.write_text("x")
        with self.assertLogs("diagram_agent.engine.history", "ERROR"):
            self.assertTrue(self.run_with(action, history_path=blocker / "history.jsonl").ok)


if __name__ == "__main__":
    unittest.main()
