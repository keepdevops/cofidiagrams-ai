"""Bridge side of Lean checking: per-theorem results, the client, and /api/lean/check."""
from __future__ import annotations

import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

from diagram_agent.corrector import Settings
from diagram_agent.lean import check_service
from diagram_agent.lean.check import LeanCheckerError, check_lean, theorem_results
from diagram_agent.lean.test_check_service import _LeanTest
from diagram_agent.lean.test_lean_compiles import _LEAN
from diagram_agent.server import Handler

SRC = """def x := 1

/-- first -/
theorem a : x = 1 := by decide

theorem b : x = 2 := by decide
-- ✗ c does not hold
theorem d : x + 0 = 1 := by decide
"""
DEAD_URL = "http://127.0.0.1:9"  # nothing listens on the discard port


class TheoremResultsTest(unittest.TestCase):
    def test_errors_map_to_their_theorem(self) -> None:
        msgs = [{"line": 6, "col": 21, "severity": "error", "message": "decide proved it is false"},
                {"line": 4, "col": 0, "severity": "warning", "message": "just a warning"}]
        res = theorem_results(SRC, msgs, timed_out=False)
        self.assertEqual([(t["name"], t["line"], t["ok"]) for t in res],
                         [("a", 4, True), ("b", 6, False), ("d", 8, True)])
        self.assertIn("false", res[1]["message"])
        self.assertFalse(any(t["helper"] for t in res))

    def test_helper_lemmas_are_marked(self) -> None:
        res = theorem_results("theorem stays : True := trivial\ntheorem never_off : True := trivial\n", [], False)
        self.assertEqual([t["helper"] for t in res], [True, False])

    def test_timeout_leaves_theorems_unknown(self) -> None:
        res = theorem_results(SRC, [], timed_out=True)
        self.assertTrue(all(t["ok"] is None for t in res))


class ClientTest(unittest.TestCase):
    def test_unreachable_checker_raises(self) -> None:
        with self.assertRaises(LeanCheckerError) as cm:
            check_lean("theorem t : True := trivial", DEAD_URL, timeout=3)
        self.assertIn("--profile lean", str(cm.exception))


class _Bridge:
    """The real bridge Handler on an ephemeral port, pointed at `lean_url`."""

    def __init__(self, lean_url: str) -> None:
        handler = type("H", (Handler,), {"settings": Settings(lean_url=lean_url)})
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def post(self, body: dict, path: str = "/api/lean/check") -> tuple[int, dict]:
        req = urllib.request.Request(self.base + path, json.dumps(body).encode(),
                                     {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=150) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read())

    def close(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()


class RouteWithoutCheckerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.bridge = _Bridge(DEAD_URL)

    def tearDown(self) -> None:
        self.bridge.close()

    def test_checker_down_is_502(self) -> None:
        status, body = self.bridge.post({"source": "theorem t : True := trivial"})
        self.assertEqual(status, 502)
        self.assertIn("Lean checker", body["error"])

    def test_missing_source_is_400(self) -> None:
        self.assertEqual(self.bridge.post({"text": "x"})[0], 400)

    def test_fix_with_checker_down_is_502(self) -> None:
        status, body = self.bridge.post({"source": "theorem t : True := trivial"}, "/api/lean/fix")
        self.assertEqual(status, 502)
        self.assertIn("Lean checker", body["error"])

    def test_fix_missing_source_is_400(self) -> None:
        self.assertEqual(self.bridge.post({"text": "x"}, "/api/lean/fix")[0], 400)


class RouteWithCheckerTest(_LeanTest):
    def setUp(self) -> None:
        super().setUp()
        self.svc = check_service.make_server("127.0.0.1", 0, _LEAN, timeout=120)
        threading.Thread(target=self.svc.serve_forever, daemon=True).start()
        self.bridge = _Bridge(f"http://127.0.0.1:{self.svc.server_address[1]}")

    def tearDown(self) -> None:
        self.bridge.close()
        self.svc.shutdown()
        self.svc.server_close()

    def test_per_theorem_results(self) -> None:
        status, body = self.bridge.post({"source": SRC})
        self.assertEqual(status, 200)
        self.assertFalse(body["ok"])
        self.assertEqual({t["name"]: t["ok"] for t in body["theorems"]}, {"a": True, "b": False, "d": True})


if __name__ == "__main__":
    unittest.main()
