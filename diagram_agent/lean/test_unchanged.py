"""The Lean export and Website output stay byte-identical while the reader grows
to serve code generation. Regenerate the fixture only for an intended change:
python3 -m diagram_agent.lean.test_unchanged --write
"""
from __future__ import annotations

import json
import pathlib
import sys
import unittest

from diagram_agent.lean import state_to_lean
from diagram_agent.lean.test_flatten import ACTIVE, CONCURRENT, FORK_JOIN
from diagram_agent.lean.test_lean_compiles import CASES
from diagram_agent.lean.test_parse_state import ESP32
from diagram_agent.website import build_site

FIXTURE = pathlib.Path(__file__).with_name("fixtures") / "unchanged.json"
ACTIONS = ("[*] --> Idle\nIdle --> Run : start [ready] / beep\nRun --> Idle : stop / log it\n"
           "Run : busy working\n")
SAMPLES = {"esp32": ESP32, "active": ACTIVE, "concurrent": CONCURRENT, "fork_join": FORK_JOIN,
           "actions": ACTIONS, **CASES}


def outputs() -> dict:
    return {name: {"lean": state_to_lean(text).lean, "site": build_site(text).files}
            for name, text in SAMPLES.items()}


class UnchangedTest(unittest.TestCase):
    def test_lean_and_site_output_is_unchanged(self) -> None:
        expected = json.loads(FIXTURE.read_text(encoding="utf-8"))
        actual = outputs()
        self.assertEqual(sorted(actual), sorted(expected))
        for name in expected:
            with self.subTest(name):
                self.assertEqual(actual[name], expected[name])


if __name__ == "__main__":
    if "--write" in sys.argv:
        FIXTURE.write_text(json.dumps(outputs(), indent=1, sort_keys=True), encoding="utf-8")
    else:
        unittest.main()
