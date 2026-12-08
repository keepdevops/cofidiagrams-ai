"""The Python writer, run for real."""
from __future__ import annotations

import pathlib
import subprocess
import sys
import tempfile
import unittest

from diagram_agent.codegen.compute import emit_python
from diagram_agent.codegen.compute.cases import build_cases
from diagram_agent.codegen.compute.protocol import case_lines, expected_lines, name_lines
from diagram_agent.codegen.compute.reading import read
from diagram_agent.codegen.compute.rules import build_tables
from diagram_agent.codegen.tests.samples import SAMPLES


class EmitPythonTest(unittest.TestCase):
    def run_program(self, code: str, folder: str, arg: str, stdin: str = "") -> list[str]:
        path = pathlib.Path(folder) / "prog.py"
        path.write_text(code, encoding="utf-8")
        done = subprocess.run([sys.executable, "-I", str(path), arg], input=stdin.encode(),
                              capture_output=True, timeout=60, cwd=folder)
        self.assertEqual(done.returncode, 0, done.stderr.decode())
        return done.stdout.decode("utf-8").removesuffix("\n").split("\n")

    def test_every_sample_answers_every_case(self) -> None:
        for name, text in SAMPLES.items():
            with self.subTest(name), tempfile.TemporaryDirectory() as folder:
                r = read(text)
                t = build_tables(r)
                code, cases = emit_python.emit(r, t), build_cases(r, t)
                self.assertEqual(self.run_program(code, folder, "--names"), name_lines(r))
                self.assertEqual(self.run_program(code, folder, "--check", case_lines(cases) + "\n"),
                                 expected_lines(cases))
                self.assertEqual(sorted(p.name for p in pathlib.Path(folder).iterdir()), ["prog.py"])

    def test_diagram_text_is_only_in_ascii_literals(self) -> None:
        r = read(SAMPLES["hostile"])
        code = emit_python.emit(r, build_tables(r))
        self.assertTrue(code.isascii())
        self.assertEqual([ln for ln in code.split("\n") if ln.startswith("#") and "PWNED" in ln], [])


if __name__ == "__main__":
    unittest.main()
