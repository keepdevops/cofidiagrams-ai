"""Route-level checks for the bridge's input validation (no model, no renderer).

Runs the real Handler on an ephemeral port in-process; every case here must be
rejected before the Corrector would touch matrix-safe or the render server.
"""
from __future__ import annotations

import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

from diagram_agent.codegen import Busy
from diagram_agent.corrector import Settings
from diagram_agent.server import Handler


class ConvertValidationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        Handler.settings = Settings()
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def _post(self, path: str, body: dict) -> tuple[int, dict]:
        req = urllib.request.Request(
            self.base + path, json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read())
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read())

    def test_unknown_target_is_400(self) -> None:
        status, body = self._post("/api/convert", {"text": "a: 1", "target": "cobol"})
        self.assertEqual(status, 400)
        self.assertIn("target", body["error"])

    def test_unknown_format_is_400(self) -> None:
        status, body = self._post("/api/convert", {"text": "a: 1", "format": "docx"})
        self.assertEqual(status, 400)
        self.assertIn("format", body["error"])

    def test_non_string_type_on_generate_is_400(self) -> None:
        status, body = self._post("/api/generate", {"description": "x", "type": 5})
        self.assertEqual(status, 400)
        self.assertIn("type", body["error"])

    def test_lean4_target(self) -> None:
        status, body = self._post("/api/convert", {
            "text": "[*] --> A\nA --> B : go\nB --> A : back", "target": "lean4"})
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["target"], "lean4")
        self.assertIn("inductive State", body["diagram"])
        self.assertEqual(body["warnings"], [])
        self.assertEqual(body["fixes"], [])

    def test_lean4_fixes(self) -> None:
        status, body = self._post("/api/convert", {
            "text": "[*] --> A\nA --> B : go\n' lean-goal: A", "target": "lean4"})
        self.assertEqual(status, 200)
        fixes = body["fixes"]
        self.assertTrue(fixes)
        self.assertTrue(all(f["warning"] in body["warnings"] for f in fixes))
        self.assertTrue(any(f["needs_event"] and "⟨event⟩" in f["diagram"] for f in fixes))

    def test_state_target_refuses_non_activity_before_the_model(self) -> None:
        status, body = self._post("/api/convert", {
            "text": "@startuml\nAlice -> Bob : hi\n@enduml", "target": "state"})
        self.assertEqual(status, 400)
        self.assertIn("activity", body["error"])

    def test_state_target_passes_a_state_diagram_through(self) -> None:
        text = "[*] --> A\nA --> B : go\nB --> A : back"
        status, body = self._post("/api/convert", {"text": text, "target": "state"})
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["diagram"], text)

    def test_code_needs_source_and_a_known_language(self) -> None:
        status, body = self._post("/api/code", {"language": "python"})
        self.assertEqual((status, "source" in body["error"]), (400, True))
        status, body = self._post("/api/code", {"source": "[*] --> A", "language": "cobol"})
        self.assertEqual((status, "language" in body["error"]), (400, True))
        status, body = self._post("/api/code", {"source": "[*] --> A", "language": 3})
        self.assertEqual(status, 400)

    def test_code_refusal_names_the_line(self) -> None:
        status, body = self._post("/api/code", {"source": "[*] --> A : go", "language": "python"})
        self.assertEqual(status, 400)
        self.assertIn("line 1", body["error"])

    def test_code_when_busy_is_429(self) -> None:
        with mock.patch("diagram_agent.server.generate_code", side_effect=Busy("busy: try again")):
            status, body = self._post("/api/code", {"source": "[*] --> A", "language": "python"})
        self.assertEqual((status, body["error"]), (429, "busy: try again"))

    def test_code(self) -> None:
        status, body = self._post("/api/code", {
            "source": "[*] --> A\nA --> B : go", "language": "python"})
        self.assertEqual(status, 200)
        self.assertEqual(body["check"]["status"], "checked")
        self.assertIn("def step", body["code"])

    def test_missing_text_is_400(self) -> None:
        status, _ = self._post("/api/convert", {"target": "plantuml"})
        self.assertEqual(status, 400)


if __name__ == "__main__":
    unittest.main()
