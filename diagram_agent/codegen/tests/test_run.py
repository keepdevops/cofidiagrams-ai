"""Compile-and-run verdicts: checked, failed, not checked."""
from __future__ import annotations

import os
import pathlib
import tempfile
import unittest
from dataclasses import replace
from unittest import mock

from diagram_agent import codegen
from diagram_agent.codegen import generate_code
from diagram_agent.codegen.compute.cases import build_cases
from diagram_agent.codegen.compute.reading import read
from diagram_agent.codegen.compute.rules import build_tables
from diagram_agent.codegen.data import run
from diagram_agent.codegen.tests.conformance import Conformance
from diagram_agent.codegen.tests.samples import SAMPLES
from diagram_agent.lean.model import UnsupportedDiagram


class PythonConformanceTest(Conformance, unittest.TestCase):
    language = "python"


class VerdictTest(unittest.TestCase):
    def setUp(self) -> None:
        self.reading = read(SAMPLES["plain"])
        tables = build_tables(self.reading)
        self.cases = build_cases(self.reading, tables)
        self.code = generate_code(SAMPLES["plain"], "python", "http://127.0.0.1:1")["code"]

    def verify(self, code=None, cases="same"):
        return run.verify("python", code or self.code, self.reading,
                          self.cases if cases == "same" else cases)

    def test_one_wrong_table_entry_is_failed_with_the_case_in_words(self) -> None:
        wrong = self.code.replace("(0, 0): ([], [(1, [])])", "(0, 0): ([], [(0, [])])")
        self.assertNotEqual(wrong, self.code)
        got = self.verify(wrong)
        self.assertEqual((got.status, got.matched), ("failed", len(self.cases) - 1))
        self.assertIn("from A on go", got.detail)
        self.assertIn("expected B", got.detail)

    def test_wrong_names_are_failed(self) -> None:
        self.assertEqual(self.verify(self.code.replace("'A', 'B'", "'A', 'Bee'")).status, "failed")

    def test_crash_is_failed(self) -> None:
        self.assertEqual(self.verify("raise SystemExit(3)").status, "failed")

    def test_too_many_cases(self) -> None:
        got = self.verify(cases=None)
        self.assertEqual(got.status, "not_checked")
        self.assertIn("20,000", got.detail)

    def test_missing_tool(self) -> None:
        tool = replace(run.TOOLS["python"], exe="no-such-compiler-here")
        with mock.patch.dict(run.TOOLS, {"python": tool}):
            got = self.verify()
        self.assertEqual(got.status, "not_checked")
        self.assertIn("not installed", got.detail)

    def test_tool_that_cannot_start_is_not_a_failure(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            shim = pathlib.Path(folder) / "shim"
            shim.write_text("#!/bin/sh\nexit 1\n")
            os.chmod(shim, 0o755)
            with mock.patch.dict(run.TOOLS, {"python": replace(run.TOOLS["python"], exe=str(shim))}):
                got = self.verify()
        self.assertEqual(got.status, "not_checked")
        self.assertIn("could not start", got.detail)

    def test_timeout_and_runaway_output_are_not_checked(self) -> None:
        with mock.patch.object(run, "RUN_SECONDS", 1):
            self.assertEqual(self.verify("import time\ntime.sleep(30)").status, "not_checked")
        with mock.patch.object(run, "OUTPUT_CAP", 1000):
            self.assertEqual(self.verify("while True:\n    print('x' * 100)").status, "not_checked")


class GenerateTest(unittest.TestCase):
    def test_reply_shape_and_filename(self) -> None:
        got = generate_code("title My Door!\n" + SAMPLES["plain"], "python", "http://127.0.0.1:1")
        self.assertEqual(sorted(got), ["check", "code", "filename", "language", "lean", "warnings"])
        self.assertEqual(got["filename"], "my_door.py")
        self.assertEqual(got["check"]["status"], "checked")
        self.assertEqual(sorted(got["check"]), ["detail", "matched", "status", "total"])

    def test_lean_verdict_is_reported(self) -> None:
        got = generate_code(SAMPLES["plain"], "python", "http://127.0.0.1:1")
        self.assertEqual(got["lean"]["status"], "not_confirmed")
        self.assertIn("not running", got["lean"]["detail"])

    def test_refusal_raises(self) -> None:
        with self.assertRaises(UnsupportedDiagram):
            generate_code("[*] --> A : x", "python", "http://127.0.0.1:1")

    def test_unknown_language(self) -> None:
        with self.assertRaises(ValueError):
            generate_code(SAMPLES["plain"], "cobol", "http://127.0.0.1:1")


class BusyAndStopTest(unittest.TestCase):
    def test_only_two_at_once(self) -> None:
        self.assertTrue(codegen.SLOTS.acquire(blocking=False))
        self.assertTrue(codegen.SLOTS.acquire(blocking=False))
        try:
            with self.assertRaises(codegen.Busy):
                generate_code(SAMPLES["plain"], "python", "http://127.0.0.1:1")
        finally:
            codegen.SLOTS.release()
            codegen.SLOTS.release()
        self.assertEqual(generate_code(SAMPLES["plain"], "python", "http://127.0.0.1:1")["check"]["status"],
                         "checked")

    def test_a_caller_who_left_gets_no_more_work(self) -> None:
        with mock.patch.object(run, "build") as build, \
             mock.patch("diagram_agent.codegen.data.confirm.check_lean") as lean:
            got = codegen.generate_code(SAMPLES["plain"], "python", "http://127.0.0.1:1", lambda: True)
        self.assertEqual((build.call_count, lean.call_count), (0, 0))
        self.assertEqual((got["check"]["status"], got["lean"]["status"]), ("not_checked", "not_confirmed"))


if __name__ == "__main__":
    unittest.main()
