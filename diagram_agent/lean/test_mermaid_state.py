"""Mermaid input for the Lean export (mermaid_state.py), and Mermaid flowcharts in
the activity → state draft. Offline: the model is scripted."""
from __future__ import annotations

import unittest

from diagram_agent.activity_state import activity_to_state, review_notes
from diagram_agent.lean import state_to_lean
from diagram_agent.lean.fixes import EVENT_TOKEN
from diagram_agent.lean.mermaid_state import (flowchart_has_stop, flowchart_steps, mermaid_kind,
                                              mermaid_state_to_plantuml, plantuml_state_to_mermaid)
from diagram_agent.lean.model import UnsupportedDiagram
from diagram_agent.plantuml import ValidationResult

MERMAID = """---
title: ESP32 camera
---
stateDiagram-v2
    direction LR
    %% lean-goal: Broadcasting
    %% just a note to self
    [*] --> Off
    Off --> Connecting : powerOn
    Connecting --> Broadcasting : wifiUp
    Broadcasting --> Connecting : wifiLost
    Broadcasting --> Restarting : streamInterrupted
    Restarting:::bad
    classDef bad fill:#f00
"""
FLOWCHART = """flowchart TD
    A([Power on]) --> B[Connect to WiFi]
    B --> C{Connected?}
    C -- no --> B
    C -- yes --> D[Broadcast video]
    D --> E{WiFi lost?}
    E -- yes --> F[Reconnect to WiFi]
    F --> D
"""
DRAFT = """@startuml
title ESP32 camera
' lean-goal: Broadcasting
[*] --> PoweringOn
PoweringOn --> Connecting : powerOn
Connecting --> Connecting : connectTimeout
Connecting --> Broadcasting : wifiUp
Broadcasting --> Reconnecting : wifiLost
Reconnecting --> Broadcasting : wifiUp
@enduml"""


class TranslateTest(unittest.TestCase):
    def test_kinds(self) -> None:
        self.assertEqual(mermaid_kind(MERMAID), "state")
        self.assertEqual(mermaid_kind(FLOWCHART), "flowchart")
        self.assertEqual(mermaid_kind("%% c\ngraph LR\nA-->B"), "flowchart")
        self.assertIsNone(mermaid_kind("@startuml\n[*] --> A\n@enduml"))

    def test_line_for_line(self) -> None:
        puml = mermaid_state_to_plantuml(MERMAID).split("\n")
        src = MERMAID.split("\n")
        self.assertEqual(puml[1], "title ESP32 camera")
        self.assertEqual(puml[src.index("stateDiagram-v2")], "@startuml")
        self.assertEqual(puml[5].strip(), "' lean-goal: Broadcasting")
        self.assertEqual(puml[6], "")                       # other %% comments dropped
        self.assertEqual(puml[12].strip(), "state Restarting")  # bare name, style stripped
        self.assertNotIn("classDef", "\n".join(puml))         # dropped

    def test_errors_name_the_mermaid_line(self) -> None:
        bad = MERMAID.replace("    Off --> Connecting : powerOn", "    state Grp {")
        with self.assertRaises(UnsupportedDiagram) as cm:
            state_to_lean(bad)
        self.assertEqual(cm.exception.line, MERMAID.split("\n").index("    Off --> Connecting : powerOn") + 1)

    def test_export_matches_the_plantuml_version(self) -> None:
        r = state_to_lean(MERMAID)
        self.assertIn("inductive State", r.lean)
        self.assertTrue(any("Restarting" in w for w in r.warnings), r.warnings)
        self.assertEqual(r.lean, state_to_lean(mermaid_state_to_plantuml(MERMAID)).lean)

    def test_fixes_stay_mermaid(self) -> None:
        r = state_to_lean(MERMAID)
        self.assertTrue(r.fixes)
        for f in r.fixes:
            with self.subTest(f.title):
                self.assertNotIn("@startuml", f.diagram)
                self.assertIn("stateDiagram-v2", f.diagram)
                self.assertIn("classDef bad fill:#f00", f.diagram)   # the user's lines are kept
                fixed = f.diagram.replace(EVENT_TOKEN, "recover")
                self.assertEqual(mermaid_kind(fixed), "state")
                state_to_lean(fixed)                                   # and still exports

    def test_flowchart_is_refused_with_directions(self) -> None:
        with self.assertRaises(UnsupportedDiagram) as cm:
            state_to_lean(FLOWCHART)
        self.assertIn("Activity → State", str(cm.exception))

    def test_back_to_mermaid(self) -> None:
        m = plantuml_state_to_mermaid(DRAFT)
        self.assertTrue(m.startswith("---\ntitle: ESP32 camera\n---\nstateDiagram-v2\n"))
        self.assertIn("%% lean-goal: Broadcasting", m)
        self.assertEqual(mermaid_state_to_plantuml(m).count("-->"), DRAFT.count("-->"))
        state_to_lean(m)


class FlowchartDraftTest(unittest.TestCase):
    def test_steps_and_stops(self) -> None:
        self.assertEqual(flowchart_steps(FLOWCHART),
                         ["Power on", "Connect to WiFi", "Broadcast video", "Reconnect to WiFi"])
        self.assertFalse(flowchart_has_stop(FLOWCHART))
        self.assertTrue(flowchart_has_stop(FLOWCHART + "    D --> Z([Stop])\n"))

    def test_mermaid_flowchart_is_drafted_and_answered_in_mermaid(self) -> None:
        prompts: list[str] = []
        t = activity_to_state(FLOWCHART, lambda p: prompts.append(p) or DRAFT,
                              lambda _: ValidationResult(True), max_iters=2)
        self.assertTrue(t.ok, t.note)
        self.assertIn("Mermaid flowchart", prompts[0])
        self.assertIn("```mermaid", prompts[0])
        self.assertEqual(mermaid_kind(t.diagram), "state")
        state_to_lean(t.diagram)

    def test_review_notes_read_mermaid_steps(self) -> None:
        flow = FLOWCHART + "    D --> G[Blink the LED]\n"
        notes = review_notes(flow, DRAFT.replace("Broadcasting --> Reconnecting : wifiLost\n"
                                                      "Reconnecting --> Broadcasting : wifiUp\n", "")
                             .replace("@enduml", "Broadcasting --> [*] : halt\n@enduml"))
        joined = " ".join(notes)
        self.assertIn("'Blink the LED'", joined)
        self.assertIn("never stops", joined)

    def test_mermaid_state_diagram_needs_no_model(self) -> None:
        def no_model(_p: str) -> None:
            raise AssertionError("model called for a state diagram")
        t = activity_to_state(MERMAID, no_model, lambda _: ValidationResult(True), max_iters=1)
        self.assertTrue(t.ok)
        self.assertEqual(t.diagram, MERMAID)


if __name__ == "__main__":
    unittest.main()
