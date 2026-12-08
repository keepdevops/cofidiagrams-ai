"""The same real-toolchain tests for every language writer."""
from __future__ import annotations

import pathlib
import subprocess
import tempfile

from diagram_agent.codegen import WRITERS
from diagram_agent.codegen.compute.cases import build_cases
from diagram_agent.codegen.compute.reading import read
from diagram_agent.codegen.compute.rules import build_tables
from diagram_agent.codegen.data import run
from diagram_agent.codegen.tests.samples import SAMPLES


class Conformance:
    """Mix into unittest.TestCase and set `language`."""
    language = ""

    def emit(self, name: str):
        r = read(SAMPLES[name])
        t = build_tables(r)
        return r, t, WRITERS[self.language][0](r, t)

    def test_every_sample_is_checked(self) -> None:
        for name in SAMPLES:
            with self.subTest(name):
                r, t, code = self.emit(name)
                cases = build_cases(r, t)
                got = run.verify(self.language, code, r, cases)
                self.assertEqual((got.status, got.matched), ("checked", len(cases)), got.detail)

    def talk(self, name: str, stdin: str) -> subprocess.CompletedProcess:
        _, _, code = self.emit(name)
        with tempfile.TemporaryDirectory() as folder:
            argv = run.build(self.language, code, pathlib.Path(folder))
            done = subprocess.run(argv, input=stdin.encode(), capture_output=True, timeout=60,
                                  cwd=folder, env=run.environment(folder))
            self.assertEqual([p.name for p in pathlib.Path(folder).glob("PWNED*")], [])
            return done

    def test_interactive_unknown_event_and_an_answer(self) -> None:
        done = self.talk("condition", "nope\ngo\nmaybe\ny\n")
        self.assertEqual(done.returncode, 0, done.stderr.decode())
        self.assertEqual(done.stdout.decode(), "state: A\nready? [y/n]\nready? [y/n]\nstate: B\n")
        self.assertEqual(done.stderr.decode(), "unknown event: nope\n")

    def test_interactive_actions(self) -> None:
        done = self.talk("action", "go\nback\n")
        self.assertEqual(done.stdout.decode(),
                         "state: A\naction: beep\nstate: B\naction: log it\nstate: A\n")

    def test_interactive_error_exits_1(self) -> None:
        done = self.talk("two_conditions", "go\ny\ny\n")
        self.assertEqual(done.returncode, 1)
        self.assertIn("error", done.stderr.decode())

    def test_ordinary_names_are_readable_in_the_code(self) -> None:
        _, _, code = self.emit("composite")
        self.assertIn("Active_Running", code)
        _, _, code = self.emit("action")
        self.assertIn("log it", code)

    def test_hostile_text_runs_nothing(self) -> None:
        done = self.talk("hostile", "x $(touch PWNED)\n")
        self.assertEqual(done.returncode, 0, done.stderr.decode())
