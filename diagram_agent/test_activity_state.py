"""Activity diagram -> state diagram (model-assisted, checked by the Lean parser).

The model is scripted here, so these run offline; the real model is exercised by
hand / LEAN_LIVE UI runs. What is tested is everything around it: the input
check, the prompt, the accept/retry loop, and the review notes.
"""
from __future__ import annotations

import unittest

from diagram_agent.activity_state import activity_to_state, review_notes
from diagram_agent.plantuml import ValidationResult

ESP32_ACTIVITY = """@startuml
start
:ESP32Cam powers on;
:Connect to 2.4GHz WiFi;
:Broadcasting starts;
:Loop {
:Check WiFi connection;
if (connection lost?) then (yes)
:Reconnect to WiFi;
endif
:If broadcasting interrupted {
:Restart broadcasting;
}
}
@enduml"""

GOOD_STATE = """@startuml
title ESP32 camera
' lean-goal: Broadcasting
[*] --> Off
Off --> Connecting : powerOn
Connecting --> Broadcasting : wifiUp
Broadcasting --> Connecting : wifiLost
Broadcasting --> Restarting : streamInterrupted
Restarting --> Broadcasting : streamRestarted
@enduml"""

NESTED_STATE = """@startuml
[*] --> Running
state Running {
  [*] --> Connecting
}
@enduml"""


class Script:
    """Stands in for Corrector._ask: returns canned answers, records the prompts."""

    def __init__(self, *answers: str | None) -> None:
        self.answers, self.prompts = list(answers), []

    def __call__(self, prompt: str) -> str | None:
        self.prompts.append(prompt)
        if not self.answers:
            raise AssertionError("model asked more often than scripted")
        return self.answers.pop(0)


def ok_render(_text: str) -> ValidationResult:
    return ValidationResult(True)


class ActivityToStateTest(unittest.TestCase):
    def test_good_answer_first_time(self) -> None:
        ask = Script(GOOD_STATE)
        t = activity_to_state(ESP32_ACTIVITY, ask, ok_render, max_iters=2)
        self.assertTrue(t.ok, t.note)
        self.assertEqual(t.diagram, GOOD_STATE)
        self.assertEqual(len(ask.prompts), 1)
        self.assertIn("repeat", ask.prompts[0])          # the `:Loop {` braces were repaired first
        self.assertIn("Made by the model", t.warnings[0])
        self.assertTrue(any("lean-goal" in w and "Broadcasting" in w for w in t.warnings))

    def test_rejected_answer_is_sent_back_with_the_parser_error(self) -> None:
        ask = Script(NESTED_STATE, GOOD_STATE)
        t = activity_to_state(ESP32_ACTIVITY, ask, ok_render, max_iters=2)
        self.assertTrue(t.ok)
        self.assertEqual(len(t.attempts), 2)
        self.assertFalse(t.attempts[0].result.ok)
        self.assertIn("composite", ask.prompts[1])
        self.assertIn("line 3", ask.prompts[1])

    def test_render_failure_also_retries(self) -> None:
        calls = []

        def render(text: str) -> ValidationResult:
            calls.append(text)
            return ValidationResult(len(calls) > 1, None if len(calls) > 1 else "Syntax Error?", 4)
        ask = Script(GOOD_STATE, GOOD_STATE)
        t = activity_to_state(ESP32_ACTIVITY, ask, render, max_iters=2)
        self.assertTrue(t.ok)
        self.assertIn("Syntax Error?", ask.prompts[1])

    def test_gives_up_loudly_with_the_closest_candidate(self) -> None:
        ask = Script(None, NESTED_STATE, NESTED_STATE)
        t = activity_to_state(ESP32_ACTIVITY, ask, ok_render, max_iters=2)
        self.assertFalse(t.ok)
        self.assertEqual(t.diagram, NESTED_STATE)
        self.assertIn("not accepted", t.note)
        self.assertIn("composite", t.last_error)

    def test_no_diagram_at_all(self) -> None:
        t = activity_to_state(ESP32_ACTIVITY, Script(None, None, None), ok_render, max_iters=2)
        self.assertFalse(t.ok)
        self.assertEqual(t.diagram, "")
        self.assertIn("did not return", t.note)

    def test_state_diagram_needs_no_model(self) -> None:
        ask = Script()
        t = activity_to_state(GOOD_STATE, ask, ok_render, max_iters=2)
        self.assertTrue(t.ok)
        self.assertEqual(t.diagram, GOOD_STATE)
        self.assertEqual(ask.prompts, [])
        self.assertIn("Already", t.note)

    def test_non_activity_input_is_refused_before_the_model(self) -> None:
        with self.assertRaises(ValueError) as cm:
            activity_to_state("@startuml\nAlice -> Bob : hi\n@enduml", Script(), ok_render, max_iters=2)
        self.assertIn("activity", str(cm.exception))


class ReviewNotesTest(unittest.TestCase):
    def test_uncovered_actions_are_listed(self) -> None:
        activity = ESP32_ACTIVITY.replace(":Check WiFi connection;", ":Check WiFi connection;\n:Blink status LED;")
        joined = "\n".join(review_notes(activity, GOOD_STATE))
        self.assertIn("'Blink status LED'", joined)         # nothing about blinking or LEDs
        self.assertNotIn("'Reconnect to WiFi'", joined)     # "wifi" appears in wifiUp / wifiLost

    def test_full_coverage_adds_no_note(self) -> None:
        self.assertFalse(any("no obvious" in n for n in review_notes(ESP32_ACTIVITY, GOOD_STATE)))

    def test_missing_goal_is_flagged(self) -> None:
        notes = review_notes(ESP32_ACTIVITY, GOOD_STATE.replace("' lean-goal: Broadcasting\n", ""))
        self.assertTrue(any("no `' lean-goal:`" in n for n in notes), notes)


if __name__ == "__main__":
    unittest.main()
