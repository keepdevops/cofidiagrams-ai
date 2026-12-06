"""Tests for the Lean checker service (diagram_agent/lean/check_service.py).

Parsing tests need nothing. Tests that run Lean need a `lean` binary and FAIL
without one (no quiet skips) unless SKIP_LEAN=1; see test_lean_compiles.py.
"""
from __future__ import annotations

import json
import threading
import unittest
import urllib.error
import urllib.request

from diagram_agent.lean import check_service as cs
from diagram_agent.lean.test_lean_compiles import HAVE_LEAN, SKIP_LEAN, _LEAN, _MISSING

LEAN_OUT = """/tmp/x/Machine.lean:96:92: error: Tactic `decide` proved that the proposition
  (allStates.all fun s => isFinal s || !(succ s).isEmpty) = true
is false
/tmp/x/Machine.lean:3:0: warning: unused variable `x`
/tmp/x/Machine.lean:5:2: error(lean.unknownIdentifier): Unknown identifier `foo`
"""

GOOD = "theorem two : 1 + 1 = 2 := by decide\n"
BAD = "theorem two : 1 + 1 = 3 := by decide\n"


class ParseTest(unittest.TestCase):
    def test_multiline_messages_and_severities(self) -> None:
        msgs = cs.parse_lean_output(LEAN_OUT, "/tmp/x/Machine.lean")
        self.assertEqual([(m["line"], m["col"], m["severity"]) for m in msgs],
                         [(96, 92, "error"), (3, 0, "warning"), (5, 2, "error")])
        self.assertIn("is false", msgs[0]["message"])
        self.assertTrue(msgs[0]["message"].startswith("Tactic `decide`"))
        self.assertEqual(msgs[2]["message"], "Unknown identifier `foo`")

    def test_unattributed_output_is_kept(self) -> None:
        msgs = cs.parse_lean_output("uncaught exception: out of memory\n", "/tmp/x/Machine.lean")
        self.assertEqual(msgs, [{"line": 0, "col": 0, "severity": "error",
                                 "message": "uncaught exception: out of memory"}])

    def test_empty(self) -> None:
        self.assertEqual(cs.parse_lean_output("", "/tmp/x/Machine.lean"), [])


class _LeanTest(unittest.TestCase):
    def setUp(self) -> None:
        if SKIP_LEAN:
            self.skipTest("SKIP_LEAN=1 set")
        if not HAVE_LEAN:
            self.fail(_MISSING)


class RunLeanTest(_LeanTest):
    def test_good_and_bad(self) -> None:
        good = cs.run_lean(GOOD, _LEAN, timeout=120)
        self.assertTrue(good["ok"], good)
        bad = cs.run_lean(BAD, _LEAN, timeout=120)
        self.assertFalse(bad["ok"])
        self.assertEqual(bad["messages"][0]["line"], 1)

    def test_timeout_is_reported(self) -> None:
        r = cs.run_lean(GOOD, _LEAN, timeout=0.001)
        self.assertFalse(r["ok"])
        self.assertTrue(r["timed_out"])
        self.assertIn("timed out", r["messages"][0]["message"])


class ServiceHttpTest(_LeanTest):
    def setUp(self) -> None:
        super().setUp()
        self.httpd = cs.make_server("127.0.0.1", 0, _LEAN, timeout=120)
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()

    def _post(self, body: object) -> tuple[int, dict]:
        req = urllib.request.Request(self.base + "/check", json.dumps(body).encode(),
                                     {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=150) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read())

    def test_health_reports_version(self) -> None:
        with urllib.request.urlopen(self.base + "/health", timeout=30) as r:
            body = json.loads(r.read())
        self.assertTrue(body["ok"])
        self.assertIn("Lean", body["lean"])

    def test_check(self) -> None:
        status, body = self._post({"source": BAD})
        self.assertEqual(status, 200)
        self.assertFalse(body["ok"])
        self.assertEqual(body["messages"][0]["severity"], "error")

    def test_bad_requests(self) -> None:
        self.assertEqual(self._post({"source": ""})[0], 400)
        self.assertEqual(self._post({"src": GOOD})[0], 400)
        self.assertEqual(self._post(["not", "an", "object"])[0], 400)


if __name__ == "__main__":
    unittest.main()
