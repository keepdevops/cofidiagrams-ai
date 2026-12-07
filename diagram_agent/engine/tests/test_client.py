"""EngineClient against a fake llama-server, and the model folder scan."""
from __future__ import annotations

import os
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

from diagram_agent.engine.client import EngineClient
from diagram_agent.engine.compute.errors import ConfigError, EngineError, ModelUnavailable
from diagram_agent.engine.compute.settings import parse_config
from diagram_agent.engine.data.files import scan_models
from diagram_agent.engine.tests.fake_llama import FakeLlama


class _Parts(str):
    system, user, prefill = "S", "U", "```plantuml\n"


class ClientTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)

    def client(self, url: str, **changes) -> EngineClient:
        cfg = parse_config({"LLAMA_URL": url, "LLAMA_RUN_DIR": self.dir.name}, "/r", "/h")
        return EngineClient(replace(cfg, **changes))

    def test_generate_joins_tokens_and_names_the_model(self) -> None:
        with FakeLlama(["a"], ["@start", "uml"]) as f:
            self.assertEqual(self.client(f.url).generate("a", "hi", temperature=0.2, max_tokens=9),
                             "@startuml")
            self.assertEqual(f.requests[-1]["model"], "a")
            self.assertEqual(f.requests[-1]["messages"], [{"role": "user", "content": "hi"}])

    def test_prompt_parts_become_three_messages(self) -> None:
        with FakeLlama(["a"], ["x"]) as f:
            self.client(f.url).generate("a", _Parts("<|im_start|>ignored"))
            self.assertEqual([m["content"] for m in f.requests[-1]["messages"]],
                             ["S", "U", "```plantuml\n"])

    def test_chat_template_text_is_never_sent_as_a_user_message(self) -> None:
        with FakeLlama(["a"], ["x"]) as f:
            with self.assertRaisesRegex(EngineError, "template"):
                self.client(f.url).generate("a", "<|im_start|>user\nhi")
            self.assertEqual(f.requests, [])

    def test_no_model_named_uses_the_configured_one(self) -> None:
        with FakeLlama(["a", "b"], ["x"]) as f:
            self.client(f.url, model="b").generate("", "hi")
            self.assertEqual(f.requests[-1]["model"], "b")

    def test_missing_default_falls_back_to_the_only_model(self) -> None:
        with FakeLlama(["only"], ["x"]) as f:
            client = self.client(f.url)
            client.generate(client.cfg.model, "hi")  # the bridge passes its default through
            self.assertEqual(f.requests[-1]["model"], "only")

    def test_503_says_still_loading(self) -> None:
        with FakeLlama(["a"], [], status=503) as f:
            with self.assertRaisesRegex(EngineError, "loading"):
                self.client(f.url).generate("a", "hi")

    def test_400_passes_the_servers_reason_through(self) -> None:
        with FakeLlama(["a"], [], status=400) as f:
            with self.assertRaisesRegex(EngineError, "Loading model"):
                self.client(f.url).generate("a", "hi")

    def test_unknown_model(self) -> None:
        with FakeLlama(["a", "b"], []) as f:
            with self.assertRaisesRegex(ModelUnavailable, "a, b"):
                self.client(f.url).generate("gone", "hi")

    def test_health_reports_models_groups_and_the_model_it_would_use(self) -> None:
        Path(self.dir.name, "models.json").write_text('{"a": "small"}')
        with FakeLlama(["a"], []) as f:
            self.assertEqual(self.client(f.url).health(),
                             {"ready": True, "models": ["a"], "groups": {"a": "small"},
                              "model": "a", "problem": None})

    def test_health_with_a_broken_group_file_still_answers(self) -> None:
        Path(self.dir.name, "models.json").write_text("[1,")
        with FakeLlama(["a"], []) as f:
            self.assertEqual(self.client(f.url).health()["groups"], {})

    def test_unreachable_health_is_not_ready_and_explains(self) -> None:
        h = self.client("http://127.0.0.1:1").health()
        self.assertFalse(h["ready"])
        self.assertIn("scripts/start.sh", h["problem"])
        self.assertIn("--llm", h["problem"])  # how it is started under Docker


class ScanTest(unittest.TestCase):
    def test_scan_walks_subfolders_follows_links_and_names_the_group(self) -> None:
        with tempfile.TemporaryDirectory() as d:
            Path(d, "small").mkdir()
            Path(d, "small", "m.gguf").write_bytes(b"GGUFrest")
            Path(d, "top.gguf").write_bytes(b"GG")
            Path(d, "notes.txt").write_text("x")
            os.symlink(Path(d, "small", "m.gguf"), Path(d, "small", "link.gguf"))
            os.symlink(Path(d, "nowhere"), Path(d, "dangling.gguf"))
            found = {Path(c.path).name: c for c in scan_models(d)}
            self.assertEqual(set(found), {"m.gguf", "link.gguf", "top.gguf"})
            self.assertEqual((found["m.gguf"].group, found["m.gguf"].head), ("small", b"GGUF"))
            self.assertEqual(found["top.gguf"].group, "")
            self.assertEqual(found["link.gguf"].realpath, found["m.gguf"].realpath)

    def test_missing_folder_names_the_setting(self) -> None:
        with self.assertRaisesRegex(ConfigError, "MODEL_DIR"):
            scan_models("/definitely/not/here")


if __name__ == "__main__":
    unittest.main()
