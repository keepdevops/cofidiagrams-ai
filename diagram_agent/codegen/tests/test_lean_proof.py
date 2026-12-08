"""Lean works out the diagram's rules itself and confirms the expected answers.

The real-Lean classes use LEAN_URL if set; else a `lean` program (as CI has),
served by a temporary checker; else the checker on :8780:
docker compose -f docker-compose.yml -f docker-compose.lean-host.yml --profile lean up -d --wait lean
No quiet skips: set SKIP_LEAN=1 to skip them deliberately.
"""
from __future__ import annotations

import json
import os
import sys
import threading
import unittest
from dataclasses import replace
from unittest import mock

from diagram_agent.codegen.compute.cases import build_cases
from diagram_agent.codegen.compute.lean_proof import lean_source
from diagram_agent.codegen.compute.model import Move
from diagram_agent.codegen.compute.reading import read
from diagram_agent.codegen.compute.rules import build_tables
from diagram_agent.codegen.data import confirm as confirm_module
from diagram_agent.codegen.data.confirm import confirm
from diagram_agent.codegen.tests.samples import SAMPLES
from diagram_agent.lean.check import LeanCheckerError
from diagram_agent.lean.check_service import make_server
from diagram_agent.lean.test_lean_compiles import _LEAN, HAVE_LEAN

URL = os.environ.get("LEAN_URL", "http://127.0.0.1:8780")
SKIP = os.environ.get("SKIP_LEAN") == "1"
if SKIP:
    print("WARNING: SKIP_LEAN=1 — Lean is NOT confirming the codegen answers.", file=sys.stderr)


def setUpModule() -> None:
    global URL
    if SKIP or "LEAN_URL" in os.environ or not HAVE_LEAN:
        return
    server = make_server("127.0.0.1", 0, _LEAN, 120.0)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    unittest.addModuleCleanup(server.server_close)
    unittest.addModuleCleanup(server.shutdown)
    URL = f"http://127.0.0.1:{server.server_address[1]}"


def load(name):
    r = read(SAMPLES[name])
    return r, build_cases(r, build_tables(r))


@unittest.skipIf(SKIP, "SKIP_LEAN=1")
class RealLeanTest(unittest.TestCase):
    def test_every_sample_is_confirmed(self) -> None:
        for name in SAMPLES:
            with self.subTest(name):
                got = confirm(*load(name), URL)
                self.assertEqual(got.status, "confirmed", got.detail)

    def test_one_wrong_answer_is_rejected(self) -> None:
        r, cases = load("plain")
        wrong = replace(cases[-1], want=Move((cases[-1].want.dst + 1) % len(r.states), ()))
        got = confirm(r, cases[:-1] + [wrong], URL)
        self.assertEqual(got.status, "disagrees", got.detail)

    def test_claiming_the_outer_arrow_won_is_rejected(self) -> None:
        r, cases = load("inner_outer_conditions")
        x, z = r.states.index("S_X"), r.states.index("Z")
        i = next(i for i, c in enumerate(cases) if c.state == x and len(c.true) == 2)
        cases[i] = replace(cases[i], want=Move(z, ()))
        self.assertEqual(confirm(r, cases, URL).status, "disagrees")

    def test_claiming_success_where_it_is_an_error_is_rejected(self) -> None:
        r, cases = load("two_conditions")
        i = next(i for i, c in enumerate(cases) if c.want is None)
        cases[i] = replace(cases[i], want=Move(0, ()))
        self.assertEqual(confirm(r, cases, URL).status, "disagrees")


@unittest.skipIf(SKIP, "SKIP_LEAN=1")
class RealBatchTest(unittest.TestCase):
    def test_a_wrong_answer_in_a_later_batch_is_found(self) -> None:
        r, cases = load("plain")
        with mock.patch.object(confirm_module, "BATCH", 2):
            self.assertEqual(confirm(r, cases, URL).status, "confirmed")
            cases[-1] = replace(cases[-1], want=None)
            self.assertEqual(confirm(r, cases, URL).status, "disagrees")


class BatchTest(unittest.TestCase):
    PASS = {"ok": True, "timed_out": False, "theorems": [{"name": "ok0", "ok": True}], "messages": []}

    def run_batches(self, replies, seconds=150.0):
        r, cases = load("plain")
        with mock.patch.object(confirm_module, "BATCH", 2), mock.patch.object(confirm_module, "SECONDS", seconds), \
             mock.patch.object(confirm_module, "check_lean", side_effect=replies) as checker:
            return confirm(r, cases, URL), checker.call_count, len(cases)

    def test_every_batch_must_pass(self) -> None:
        got, calls, total = self.run_batches([self.PASS] * 10)
        self.assertEqual((got.status, calls), ("confirmed", (total + 1) // 2))

    def test_one_batch_timing_out_says_how_far_it_got(self) -> None:
        late = {"ok": False, "timed_out": True, "theorems": [], "messages": []}
        got, calls, total = self.run_batches([self.PASS, late])
        self.assertEqual((got.status, calls), ("not_confirmed", 2))
        self.assertIn(f"2 of {total}", got.detail)

    def test_stops_between_batches_when_the_caller_has_left(self) -> None:
        r, cases = load("plain")
        left = iter([False, True])
        with mock.patch.object(confirm_module, "BATCH", 2), \
             mock.patch.object(confirm_module, "check_lean", return_value=self.PASS) as checker:
            got = confirm(r, cases, URL, lambda: next(left))
        self.assertEqual((got.status, checker.call_count), ("not_confirmed", 1))

    def test_the_time_budget_covers_all_batches(self) -> None:
        got, calls, _ = self.run_batches([self.PASS] * 10, seconds=0.0)
        self.assertEqual((got.status, calls), ("not_confirmed", 0))


class SourceTest(unittest.TestCase):
    def test_no_diagram_text_reaches_lean(self) -> None:
        source = lean_source(*load("hostile"))
        self.assertTrue(source.isascii())
        self.assertNotIn("PWNED", source)


class VerdictTest(unittest.TestCase):
    def verdict(self, reply=None, error=None, cases="same"):
        r, built = load("plain")
        with mock.patch.object(confirm_module, "check_lean", side_effect=error, return_value=reply):
            return confirm(r, built if cases == "same" else cases, URL)

    def test_unreachable_is_not_confirmed(self) -> None:
        got = confirm(*load("plain"), "http://127.0.0.1:1")
        self.assertEqual(got.status, "not_confirmed")
        self.assertIn("not running", got.detail)
        self.assertEqual(self.verdict(error=LeanCheckerError("boom")).status, "not_confirmed")

    def test_timeout_is_never_a_pass(self) -> None:
        got = self.verdict({"ok": False, "timed_out": True, "theorems": [], "messages": []})
        self.assertEqual((got.status, "timed out" in got.detail), ("not_confirmed", True))

    def test_other_lean_errors_are_not_a_disagreement(self) -> None:
        reply = {"ok": False, "timed_out": False, "theorems": [{"name": "ok0", "ok": False, "message": "x"}],
                 "messages": [{"severity": "error", "message": "unknown identifier"}]}
        self.assertEqual(self.verdict(reply).status, "not_confirmed")

    def test_no_theorems_is_not_a_pass(self) -> None:
        reply = {"ok": True, "timed_out": False, "theorems": [], "messages": []}
        self.assertEqual(self.verdict(reply).status, "not_confirmed")

    def test_too_many_cases_or_too_large(self) -> None:
        self.assertEqual(self.verdict(cases=None).status, "not_confirmed")
        with mock.patch.object(confirm_module, "MAX_REQUEST", 100):
            got = confirm(*load("plain"), URL)
        self.assertEqual((got.status, "too large" in got.detail), ("not_confirmed", True))


if __name__ == "__main__":
    unittest.main()
