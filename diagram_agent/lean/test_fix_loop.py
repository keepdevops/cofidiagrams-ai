"""AI fix loop for Lean files (fix_loop.py) and its guards (guard.py).

The model and the checker are scripted, so these run offline. The guards are the
point: a "fix" may change proofs, never what a theorem states, and may not cheat
with sorry / axiom / native_decide.
"""
from __future__ import annotations

import unittest

from diagram_agent.lean.check import theorem_results
from diagram_agent.lean.fix_loop import extract_lean, fix_lean
from diagram_agent.lean.guard import check_candidate, theorem_statements

GOOD = """namespace M

inductive State where
  | a
  | b
  deriving DecidableEq, Repr

def init : State := .a

/-- two is two -/
theorem two : 1 + 1 = 2 := by decide

theorem init_is_a :
    init = .a := by decide

end M
"""
BROKEN = GOOD.replace("theorem two : 1 + 1 = 2 := by decide", "theorem two : 1 + 1 = 2 := by simpp")


def lean_result(ok: bool, line: int = 0, msg: str = "") -> dict:
    msgs = [] if ok else [{"line": line, "col": 0, "severity": "error", "message": msg}]
    return {"ok": ok, "messages": msgs, "theorems": [], "seconds": 0.1, "timed_out": False}


class Checker:
    """Scripted Lean checker: answers by whether the source matches GOOD."""

    def __init__(self) -> None:
        self.seen: list[str] = []

    def __call__(self, source: str) -> dict:
        self.seen.append(source)
        return lean_result(source == GOOD, 10, "unknown tactic 'simpp'")


class Script:
    def __init__(self, *answers: str | None) -> None:
        self.answers, self.prompts = list(answers), []

    def __call__(self, prompt: str) -> str | None:
        self.prompts.append(prompt)
        if not self.answers:
            raise AssertionError("model asked more often than scripted")
        return self.answers.pop(0)


class GuardTest(unittest.TestCase):
    def test_statements_are_read_across_lines(self) -> None:
        st = theorem_statements(GOOD)
        self.assertEqual(st, {"two": "1 + 1 = 2", "init_is_a": "init = .a"})

    def test_proof_changes_are_fine(self) -> None:
        problems, notes = check_candidate(BROKEN, GOOD)
        self.assertEqual((problems, notes), ([], []))

    def test_changed_or_removed_statement_is_rejected(self) -> None:
        weaker = GOOD.replace("1 + 1 = 2", "True").replace("by decide\n\ntheorem init", "trivial\n\ntheorem init")
        problems, _ = check_candidate(BROKEN, weaker)
        self.assertTrue(any("two" in p and "statement" in p for p in problems), problems)
        gone = GOOD.replace("/-- two is two -/\ntheorem two : 1 + 1 = 2 := by decide\n", "")
        problems, _ = check_candidate(BROKEN, gone)
        self.assertTrue(any("removed" in p and "two" in p for p in problems), problems)

    def test_cheats_are_rejected(self) -> None:
        for cheat in ("sorry", "admit", "native_decide"):
            with self.subTest(cheat):
                problems, _ = check_candidate(BROKEN, BROKEN.replace("by simpp", f"by {cheat}"))
                self.assertTrue(any(cheat in p for p in problems), problems)
        problems, _ = check_candidate(BROKEN, GOOD.replace("def init", "axiom cheat : False\n\ndef init"))
        self.assertTrue(any("axiom" in p for p in problems), problems)

    def test_changed_definition_is_allowed_but_noted(self) -> None:
        problems, notes = check_candidate(BROKEN, GOOD.replace("def init : State := .a", "def init : State := .b"))
        self.assertEqual(problems, [])
        self.assertTrue(any("init" in n and "definition" in n for n in notes), notes)


class FixLoopTest(unittest.TestCase):
    def test_already_fine_needs_no_model(self) -> None:
        r = fix_lean(GOOD, Script(), Checker(), max_iters=3)
        self.assertTrue(r["ok"])
        self.assertEqual(r["attempts"], [])
        self.assertIn("nothing to fix", r["note"])

    def test_fixed_on_first_try(self) -> None:
        ask = Script(GOOD)
        r = fix_lean(BROKEN, ask, Checker(), max_iters=3)
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["source"], GOOD)
        self.assertIn("simpp", ask.prompts[0])        # Lean's error went to the model
        self.assertIn("line 10", ask.prompts[0])

    def test_cheating_answer_is_rejected_and_explained_to_the_model(self) -> None:
        cheat = BROKEN.replace("by simpp", "by sorry")
        ask = Script(cheat, GOOD)
        checker = Checker()
        r = fix_lean(BROKEN, ask, checker, max_iters=3)
        self.assertTrue(r["ok"])
        self.assertNotIn(cheat, checker.seen)          # a rejected draft never reaches Lean
        self.assertTrue(r["attempts"][0]["rejected"])
        self.assertIn("sorry", ask.prompts[1])

    def test_gives_up_loudly_and_keeps_the_original(self) -> None:
        r = fix_lean(BROKEN, Script(None, BROKEN, BROKEN), Checker(), max_iters=3)
        self.assertFalse(r["ok"])
        self.assertEqual(r["source"], BROKEN)
        self.assertEqual(len(r["attempts"]), 3)
        self.assertIn("not fixed", r["note"])

    def test_definition_change_comes_back_as_a_warning(self) -> None:
        moved = GOOD.replace("def init : State := .a", "def init : State := (.a : State)")
        r = fix_lean(BROKEN, Script(moved), lambda src: lean_result(src != BROKEN), max_iters=1)
        self.assertTrue(r["ok"])
        self.assertTrue(any("init" in w for w in r["warnings"]), r["warnings"])

    def test_extract_lean(self) -> None:
        self.assertEqual(extract_lean("namespace M\nend M\n```\nextra prose"), "namespace M\nend M\n")
        self.assertEqual(extract_lean("```lean\nnamespace M\n```"), "namespace M\n")
        self.assertIsNone(extract_lean("   \n```"))


class SorryIsNotProvedTest(unittest.TestCase):
    def test_sorry_warning_fails_its_theorem(self) -> None:
        src = "theorem t : 1 = 1 := by sorry\n"
        msgs = [{"line": 1, "col": 8, "severity": "warning", "message": "declaration uses 'sorry'"}]
        (t,) = theorem_results(src, msgs, timed_out=False)
        self.assertFalse(t["ok"])
        self.assertIn("sorry", t["message"])


if __name__ == "__main__":
    unittest.main()


class CancelAndLabelsTest(unittest.TestCase):
    def test_cancel_stops_before_the_next_model_call(self) -> None:
        ask = Script(BROKEN)  # one answer; a second call would fail the test
        calls = iter([False, True])
        r = fix_lean(BROKEN, ask, Checker(), max_iters=4, should_stop=lambda: next(calls))
        self.assertFalse(r["ok"])
        self.assertTrue(r["cancelled"])
        self.assertEqual(r["source"], BROKEN)
        self.assertEqual(len(ask.prompts), 1)

    def test_failed_fix_notes_are_about_the_draft(self) -> None:
        moved = BROKEN.replace("def init : State := .a", "def init : State := (.a : State)")
        r = fix_lean(BROKEN, Script(moved), Checker(), max_iters=1)
        self.assertFalse(r["ok"])
        self.assertTrue(r["warnings"])
        self.assertTrue(all(w.startswith("Closest draft (not applied):") for w in r["warnings"]), r["warnings"])
        self.assertFalse(any("diagram describes" in w for w in r["warnings"]))
