"""The bridge with the built-in agent, against a fake llama-server.

No model, renderer or Lean checker: those two are stubbed so every route that
calls the model can be driven and its requests inspected on the wire.
"""
from __future__ import annotations

import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

from diagram_agent.corrector import Corrector, Settings
from diagram_agent.engine.client import EngineClient
from diagram_agent.engine.tests.fake_llama import FakeLlama
from diagram_agent.plantuml import ValidationResult
from diagram_agent.server import Handler
from matrix_client import MatrixSafeClient

BROKEN = "@startuml\nAlice -> Bob : hi\nnot valid ((\n@enduml"
ACTIVITY = "@startuml\nstart\n:Boot;\n:Serve;\nstop\n@enduml"
NOT_LEAN = {"ok": False, "theorems": [], "messages": [{"severity": "error", "line": 1, "message": "no"}]}


def _env(url: str, run_dir: str):
    return mock.patch.dict(os.environ, {"LLAMA_URL": url, "LLAMA_RUN_DIR": run_dir,
                                        "DIAGRAM_HISTORY": os.path.join(run_dir, "history.jsonl")})


class _Rejects:
    def validate(self, text: str) -> ValidationResult:
        return ValidationResult(False, "Syntax Error", 3)


class SettingsTest(unittest.TestCase):
    def test_builtin_is_the_default_and_names_a_model(self) -> None:
        s = Settings()
        self.assertEqual((s.engine, s.agent), ("builtin", "qwen2.5-coder-7b-instruct-q4_k_m"))
        self.assertIsInstance(Corrector(s).client, EngineClient)

    def test_matrix_safe_stays_available(self) -> None:
        s = Settings(engine="matrix-safe")
        self.assertEqual(s.agent, "local-coder-14b.json")
        self.assertIsInstance(Corrector(s).client, MatrixSafeClient)

    def test_unknown_engine_is_refused(self) -> None:
        with self.assertRaisesRegex(ValueError, "DIAGRAM_ENGINE"):
            Settings(engine="ollama")


class WireTest(unittest.TestCase):
    def test_no_chat_template_text_reaches_the_server(self) -> None:
        with tempfile.TemporaryDirectory() as d, FakeLlama(["m"], ["x"]) as llama, _env(llama.url, d), \
                mock.patch("diagram_agent.corrector.check_lean", return_value=NOT_LEAN):
            c = Corrector(Settings(max_iters=2))
            c.validator = _Rejects()
            c.fix(BROKEN)
            c.generate("a login flow")
            c.convert("some notes about a system", target="plantuml", fmt="text")
            c.convert("some notes", target="mermaid", fmt="text")
            c.convert(ACTIVITY, target="state")
            c.lean_fix("theorem t : 1 = 2 := rfl")
        self.assertGreaterEqual(len(llama.requests), 8)
        for request in llama.requests:
            self.assertEqual([m["role"] for m in request["messages"]], ["system", "user", "assistant"])
            self.assertNotIn("<|im_", json.dumps(request))


class RouteTest(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name
        handler = type("H", (Handler,), {"settings": Settings()})
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"

    def call(self, path: str, body: dict | None = None) -> tuple[int, dict]:
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data, {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read())
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read())

    MERMAID = {"text": "some notes", "target": "mermaid", "format": "text"}

    def test_the_chosen_model_is_the_one_asked(self) -> None:
        with FakeLlama(["a", "b"], ["flowchart TD\n  A-->B\n```"]) as llama, _env(llama.url, self.dir):
            code, body = self.call("/api/convert", {**self.MERMAID, "model": "b"})
        self.assertEqual(code, 200, body)
        self.assertTrue(body["ok"])
        self.assertEqual(llama.requests[-1]["model"], "b")

    def test_model_must_be_a_string(self) -> None:
        code, body = self.call("/api/fix", {"text": "x", "model": 3})
        self.assertEqual(code, 400)
        self.assertIn("model", body["error"])

    def test_deleted_model_is_a_400_naming_choices(self) -> None:
        with FakeLlama(["a", "b"], []) as llama, _env(llama.url, self.dir):
            code, body = self.call("/api/convert", {**self.MERMAID, "model": "gone"})
        self.assertEqual(code, 400)
        self.assertIn("a, b", body["error"])

    def test_engine_down_is_502(self) -> None:
        with _env("http://127.0.0.1:1", self.dir):
            code, body = self.call("/api/convert", self.MERMAID)
        self.assertEqual(code, 502)
        self.assertIn("scripts/start.sh", body["error"])

    def test_health_reports_the_engine_and_its_models(self) -> None:
        with open(os.path.join(self.dir, "models.json"), "w", encoding="utf-8") as f:
            json.dump({"a": "small"}, f)
        with FakeLlama(["a"], []) as llama, _env(llama.url, self.dir):
            code, body = self.call("/api/health")
        self.assertEqual(code, 200)
        self.assertEqual({k: body[k] for k in ("ok", "engine", "agent", "ready", "models", "groups", "problem")},
                         {"ok": True, "engine": "builtin", "agent": "a", "ready": True,
                          "models": ["a"], "groups": {"a": "small"}, "problem": None})

    def test_health_with_the_engine_down_says_why(self) -> None:
        with _env("http://127.0.0.1:1", self.dir):
            code, body = self.call("/api/health")
        self.assertEqual((code, body["ok"], body["ready"]), (200, True, False))
        self.assertIn("scripts/start.sh", body["problem"])


if __name__ == "__main__":
    unittest.main()
