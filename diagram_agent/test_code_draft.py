"""POST /api/code/draft: the model drafts code from any diagram, never as checked."""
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

from diagram_agent.code_draft import extract_code
from diagram_agent.codegen import SLOTS
from diagram_agent.corrector import Settings
from diagram_agent.engine.tests.fake_llama import FakeLlama
from diagram_agent.server import Handler

SEQUENCE = "@startuml\nAlice -> Bob : ping\n@enduml"


class DraftRouteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        Handler.settings = Settings(engine="builtin")
        cls.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.base = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.tmp = tempfile.TemporaryDirectory()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.tmp.cleanup()

    def _post(self, body: dict) -> tuple[int, dict]:
        req = urllib.request.Request(
            self.base + "/api/code/draft", json.dumps(body).encode(), {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read())
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read())

    def _llama(self, fake: FakeLlama):
        return mock.patch.dict(os.environ, {
            "LLAMA_URL": fake.url, "LLAMA_RUN_DIR": self.tmp.name,
            "DIAGRAM_HISTORY": os.path.join(self.tmp.name, "history.jsonl")})

    def test_a_draft_comes_back_unchecked(self) -> None:
        with FakeLlama(["m1"], ["Here you go:\n```python\ndef ping():\n", "    pass\n```\nDone."]) as fake, self._llama(fake):
            status, body = self._post({"source": SEQUENCE, "language": "python"})
        self.assertEqual(status, 200, body)
        self.assertEqual(body["code"], "def ping():\n    pass\n")
        self.assertEqual((body["filename"], body["language"], body["checked"], body["model"]),
                         ("draft.py", "python", False, "m1"))
        asked = fake.requests[0]["messages"][-1]["content"]
        self.assertIn("Alice -> Bob : ping", asked)
        self.assertIn("Python", asked)

    def test_bad_bodies_never_reach_the_model(self) -> None:
        with FakeLlama(["m1"], ["x"]) as fake, self._llama(fake):
            self.assertEqual(self._post({"language": "python"})[0], 400)
            self.assertEqual(self._post({"source": SEQUENCE, "language": "cobol"})[0], 400)
        self.assertEqual(fake.requests, [])

    def test_an_empty_reply_is_a_failure_not_empty_code(self) -> None:
        with FakeLlama(["m1"], ["```python\n```"]) as fake, self._llama(fake):
            status, body = self._post({"source": SEQUENCE, "language": "python"})
        self.assertEqual(status, 502)
        self.assertIn("no code", body["error"])

    def test_model_failure_is_502(self) -> None:
        with FakeLlama(["m1"], ["x"], status=503) as fake, self._llama(fake):
            self.assertEqual(self._post({"source": SEQUENCE, "language": "go"})[0], 502)

    def test_busy_is_429(self) -> None:
        self.assertTrue(SLOTS.acquire(blocking=False))
        self.assertTrue(SLOTS.acquire(blocking=False))
        try:
            self.assertEqual(self._post({"source": SEQUENCE, "language": "go"})[0], 429)
        finally:
            SLOTS.release()
            SLOTS.release()


    def test_lean_is_a_draft_language_but_not_a_checked_one(self) -> None:
        with FakeLlama(["m1"], ["```lean\ndef x := 1\n```"]) as fake, self._llama(fake):
            status, body = self._post({"source": SEQUENCE, "language": "lean"})
        self.assertEqual((status, body["filename"]), (200, "draft.lean"), body)
        self.assertIn("Mathlib", fake.requests[0]["messages"][-1]["content"])


class ExtractTest(unittest.TestCase):
    def test_fenced_unfenced_and_unclosed(self) -> None:
        self.assertEqual(extract_code("a\n```go\nx := 1\n```\nb"), "x := 1\n")
        self.assertEqual(extract_code("x = 1"), "x = 1\n")
        self.assertEqual(extract_code("```bash\necho hi"), "echo hi\n")
        self.assertEqual(extract_code("```\n```"), "")


if __name__ == "__main__":
    unittest.main()
