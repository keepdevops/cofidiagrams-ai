"""Compile generated Lean with a real `lean` binary.

No quiet skips: if Lean isn't installed these tests FAIL with install instructions.
To skip on purpose, set SKIP_LEAN=1 (a warning is printed). Install:
https://github.com/leanprover/elan (puts `lean` in ~/.elan/bin), or point LEAN at it.
Proves the emitter's output type-checks, that its theorems really are proved, and
that Lean rejects a theorem when the machine is broken (so they aren't vacuous).
"""
from __future__ import annotations

import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
import unittest

from diagram_agent.lean import state_to_lean
from diagram_agent.lean.test_flatten import ACTIVE, CONCURRENT, FORK_JOIN
from diagram_agent.lean.test_parse_state import ESP32

FIXTURE = pathlib.Path(__file__).with_name("fixtures") / "esp32.lean"
_LEAN = os.environ.get("LEAN") or shutil.which("lean") or str(pathlib.Path.home() / ".elan/bin/lean")
HAVE_LEAN = pathlib.Path(_LEAN).is_file()
SKIP_LEAN = os.environ.get("SKIP_LEAN") == "1"
_MISSING = (f"lean not found (looked for {_LEAN}). Install elan: curl -sSf "
            "https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh | sh, "
            "or set SKIP_LEAN=1 to skip these tests deliberately.")
if SKIP_LEAN:
    print("WARNING: SKIP_LEAN=1 — generated Lean is NOT being compiled.", file=sys.stderr)


def _compile(source: str) -> tuple[bool, str]:
    """Compile `source` as a standalone file: (exit status 0, Lean's output)."""
    with tempfile.TemporaryDirectory() as tmp:
        path = pathlib.Path(tmp) / "Machine.lean"
        path.write_text(source)
        r = subprocess.run([_LEAN, str(path)], capture_output=True, text=True, timeout=300)
    return r.returncode == 0, r.stdout + r.stderr


def _ring(n: int) -> str:
    body = "\n".join(f"S{i} --> S{(i + 1) % n} : next\nS{i} --> S0 : reset" for i in range(n))
    return f"[*] --> S0\n{body}\n' lean-goal: S0"


CASES = {
    "nondeterministic": "[*] --> A\nA --> B : go\nA --> C : go\nB --> A : back\nC --> A : back\n' lean-goal: A",
    "final_state": "[*] --> Idle\nIdle --> Run : start\nRun --> [*] : stop\nRun --> Idle : pause\n' lean-goal: Idle",
    "failing_properties": "[*] --> A\nA --> B : go\nC --> A : back\n' lean-goal: A",
    "labels_and_keywords": 'state "Waiting for WiFi" as Wait\nstate end\n[*] --> Wait\nWait --> end : match\nend --> Wait : def',
    "tau_and_name_clash": '[*] --> "wifi-lost"\n"wifi-lost" --> wifiLost\nwifiLost --> "wifi-lost" : x',
    "total_step": "[*] --> A\nA --> A : tick",
    "done_clash": "[*] --> done\ndone --> [*] : finish",
    "ring_100_states": _ring(100),
    "mermaid_state": ("---\ntitle: ESP32\n---\nstateDiagram-v2\n  direction LR\n  %% lean-goal: Up\n"
                      "  [*] --> Off\n  Off --> Up : powerOn\n  Up --> Off : crash\n  Up:::ok\n"
                      "  classDef ok fill:green\n  %% property: from Off can reach Up"),
    "ring_100_never": _ring(100) + "\nQ --> S0 : x\n' property: never Q\n' property: from S3 never Q",
}

# Hierarchical diagrams, lowered by flatten.py, with goals and properties on inner states.
HIER_CASES = {
    "composite": ACTIVE + "\n' lean-goal: Paused\n' property: from Idle can reach Paused",
    "nested_composite": ("[*] --> Outer\nstate Outer {\n[*] --> Sub\nstate Sub {\n[*] --> L1\n"
                         "L1 --> L2 : x\nL2 --> L1 : y\n}\n}\n' lean-goal: L2"),
    "concurrent": CONCURRENT + "\nOff --> On : on\n' property: can always reach Off",
    "choice": ("[*] --> P\nstate P {\n[*] --> W\nstate c <<choice>>\nW --> c : submit\n"
               "c --> Ok : [good]\nc --> Bad : [poor]\nBad --> W : retry\n}\n' property: from W can reach Ok"),
    "fork_join": FORK_JOIN + "\nDone --> Idle : again\n' lean-goal: Done",
    "mermaid_nested": ("stateDiagram-v2\n    [*] --> Off\n    Off --> On : power\n    state On {\n"
                       "        [*] --> Low\n        Low --> High : boost\n        High --> Low : calm\n"
                       "    }\n    On --> Off : power\n    %% lean-goal: High"),
}


@unittest.skipIf(SKIP_LEAN, "SKIP_LEAN=1 set: Lean compile checks deliberately skipped")
class LeanCompilesTest(unittest.TestCase):
    def setUp(self) -> None:
        if not HAVE_LEAN:
            self.fail(_MISSING)

    def _lean(self, source: str) -> subprocess.CompletedProcess:
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "Machine.lean"
            path.write_text(source)
            return subprocess.run([_LEAN, str(path)], capture_output=True, text=True, timeout=300)

    def test_esp32_fixture_compiles(self) -> None:
        r = self._lean(FIXTURE.read_text())
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_variants_compile(self) -> None:
        for name, src in CASES.items():
            with self.subTest(name):
                r = self._lean(state_to_lean(src).lean)
                self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_hierarchical_variants_compile(self) -> None:
        for name, src in HIER_CASES.items():
            with self.subTest(name):
                result = state_to_lean(src)
                self.assertIn("theorem", result.lean)
                r = self._lean(result.lean)
                self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_broken_machine_fails_its_theorems(self) -> None:
        broken = state_to_lean(ESP32).lean.replace(
            "  | .restarting, .streamRestarted => some .broadcasting\n", "")
        r = self._lean(broken)
        self.assertNotEqual(r.returncode, 0)
        out = r.stdout + r.stderr
        self.assertIn("isFinal s || !(succ s).isEmpty", out)        # no_dead_ends
        self.assertIn("pathToGoal", out)                             # recovers


if __name__ == "__main__":
    unittest.main()
