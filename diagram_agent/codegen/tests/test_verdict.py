"""check_diagram says what the generator would: ready exactly when it can read it."""
from __future__ import annotations

import unittest

from diagram_agent.codegen import check_diagram, step_diagram
from diagram_agent.codegen.compute.cases import build_cases
from diagram_agent.codegen.compute.reading import read
from diagram_agent.codegen.compute.rules import build_tables
from diagram_agent.codegen.tests.samples import SAMPLES

EVENTS = ("toIdle", "toStreaming", "toError", "toRebooting")


def mainloop(named: bool = True) -> str:
    tail = {n: f" : {n}" if named else "" for n in EVENTS}
    return ("@startuml\ntop to bottom direction\n[*] --> Booting\n\nBooting --> MainLoop\n"
            f"MainLoop --> Idle{tail['toIdle']}\nIdle --> Capturing\nCapturing --> MainLoop\n"
            f"MainLoop --> Streaming{tail['toStreaming']}\nStreaming --> MainLoop\n"
            f"MainLoop --> Error{tail['toError']}\nError --> MainLoop\n"
            f"MainLoop --> Rebooting{tail['toRebooting']}\nRebooting --> Booting\n@enduml")


def _generator_accepts(text: str) -> bool:
    try:
        build_tables(read(text))
    except ValueError:
        return False
    return True


class VerdictTest(unittest.TestCase):
    def test_ready_matches_generation(self) -> None:
        extra = ["[*] --> A\nA --> B : go\nA --> C : go", "not a diagram", "", mainloop(False)]
        for text in [*SAMPLES.values(), *extra]:
            with self.subTest(text[:60]):
                got = check_diagram(text)
                self.assertEqual(got["ready"], _generator_accepts(text), got)
                self.assertEqual(set(got), {"ready", "problem", "problems", "warnings", "waits_in",
                                            "events", "fixed", "changes"})
                self.assertEqual(got["problem"] is None, got["ready"])

    def test_booting_diagram(self) -> None:
        got = check_diagram(mainloop())
        self.assertTrue(got["ready"], got)
        self.assertEqual(got["waits_in"], ["MainLoop"])
        self.assertEqual(got["events"], list(EVENTS))

    def test_nothing_to_wait_for(self) -> None:
        self.assertEqual(check_diagram("[*] --> Only")["waits_in"], [])

    def test_conditional_way_out_still_waits(self) -> None:
        got = check_diagram("[*] --> A\nA --> B : go\nB --> A : [x]\nB --> C : stay\nC --> A : back")
        self.assertIn("B", got["waits_in"])

    def test_fix_offered_only_when_it_works(self) -> None:
        got = check_diagram(mainloop(False))
        self.assertFalse(got["ready"])
        self.assertIn("lines 6, 9, 11, 13", got["problem"]["message"])
        self.assertEqual(got["problem"]["line"], 13)
        self.assertTrue(check_diagram(got["fixed"])["ready"])
        self.assertIsNone(check_diagram("[*] --> A\nA --> B : go\nA --> C : go")["fixed"])


class StepTest(unittest.TestCase):
    def test_every_case_agrees(self) -> None:
        for name, text in SAMPLES.items():
            r = read(text)
            for case in build_cases(r, build_tables(r)) or []:
                state = None if case.state < 0 else r.states[case.state]
                event = None if case.event < 0 else r.events[case.event]
                answers = {c: i in case.true for i, c in enumerate(r.conditions)}
                got = step_diagram(text, state, event, answers)
                with self.subTest(name, state=state, event=event, true=case.true):
                    if case.want is None:
                        self.assertIn("stuck", got)
                    else:
                        self.assertEqual((got["state"], got["actions"]),
                                         (r.states[case.want.dst], [r.actions[a] for a in case.want.actions]))

    def test_shows_the_way_and_the_next_events(self) -> None:
        got = step_diagram(mainloop(), "MainLoop", "toStreaming", {})
        self.assertEqual(got["path"], ["Streaming", "MainLoop"])
        self.assertEqual((got["state"], got["active"], got["events"]), ("MainLoop", ["MainLoop"], list(EVENTS)))

    def test_start_and_unknown_names(self) -> None:
        self.assertEqual(step_diagram(mainloop(), None, None, {})["path"], ["Booting", "MainLoop"])
        for bad in (("Nowhere", "toIdle", {}), ("MainLoop", "fly", {}), ("MainLoop", "toIdle", {"sunny": True})):
            with self.assertRaises(ValueError):
                step_diagram(mainloop(), *bad)


if __name__ == "__main__":
    unittest.main()
