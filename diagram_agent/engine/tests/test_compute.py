"""Pure logic of the built-in agent."""
from __future__ import annotations

import unittest

from diagram_agent.engine.compute.chat import build_request, parse_stream_line, server_models
from diagram_agent.engine.compute.errors import ConfigError, EngineError, ModelUnavailable
from diagram_agent.engine.compute.models import (Candidate, ModelFile, choose_model, pick_models,
                                                 render_preset)
from diagram_agent.engine.compute.settings import parse_config


def _gguf(path: str, group: str = "") -> Candidate:
    return Candidate(path, path, b"GGUF", group)


class ModelsTest(unittest.TestCase):
    def test_pick_models_skips_embeddings_duplicates_and_non_gguf(self) -> None:
        c = [_gguf("/m/small/b.gguf", "small"),
             Candidate("/m/small/b-copy.gguf", "/m/small/b.gguf", b"GGUF", "small"),
             _gguf("/m/embed/nomic-embed-text.gguf", "embed"),
             _gguf("/m/a.gguf"),
             Candidate("/m/broken.gguf", "/m/broken.gguf", b"<htm")]
        found = pick_models(c)
        self.assertEqual([(m.id, m.group) for m in found], [("a", ""), ("b", "small")])
        self.assertEqual(found[1].path, "/m/small/b.gguf")  # the real file, not the link

    def test_same_name_in_two_folders_stays_two_models(self) -> None:
        c = [_gguf("/m/small/q.gguf", "small"), _gguf("/m/large/q.gguf", "large")]
        self.assertEqual([m.id for m in pick_models(c)], ["q-large", "q-small"])

    def test_the_real_name_wins_when_the_model_folder_is_itself_a_link(self) -> None:
        real = "/opt/store/small/g.gguf"
        c = [Candidate("/m/small/g-copy.gguf", real, b"GGUF", "small"),
             Candidate("/m/small/g.gguf", real, b"GGUF", "small")]
        self.assertEqual([m.id for m in pick_models(c)], ["g"])

    def test_files_that_cannot_chat_by_themselves_are_not_offered(self) -> None:
        c = [_gguf("/m/mmproj-model-f16.gguf"), _gguf("/m/big-mmproj-f16.gguf"),
             _gguf("/m/big-00002-of-00002.gguf"), _gguf("/m/big-00001-of-00002.gguf")]
        self.assertEqual([(m.id, m.path) for m in pick_models(c)],
                         [("big", "/m/big-00001-of-00002.gguf")])

    def test_names_that_would_break_the_list_file_are_skipped(self) -> None:
        self.assertEqual(pick_models([_gguf("/m/a]b.gguf"), _gguf("/m/c\nd.gguf")]), [])

    def test_preset(self) -> None:
        self.assertEqual(render_preset([ModelFile("a", "/m/a.gguf")], 8192),
                         "version = 1\n\n[a]\nmodel = /m/a.gguf\nc = 8192\n")

    def test_choose(self) -> None:
        self.assertEqual(choose_model(["a", "b"], "b", "a"), "b")
        self.assertEqual(choose_model(["a", "b"], None, "a"), "a")
        self.assertEqual(choose_model(["only"], None, "missing"), "only")
        for requested in ("gone", None):
            with self.assertRaisesRegex(ModelUnavailable, "a, b"):
                choose_model(["a", "b"], requested, "missing")
        with self.assertRaisesRegex(ModelUnavailable, "MODEL_DIR"):
            choose_model([], None, "a")


class ChatTest(unittest.TestCase):
    def test_request_has_system_user_prefill_and_streams(self) -> None:
        body = build_request("S", "U", "```plantuml\n", "m", 0.2, 64)
        self.assertEqual([x["role"] for x in body["messages"]], ["system", "user", "assistant"])
        self.assertEqual((body["model"], body["temperature"], body["max_tokens"]), ("m", 0.2, 64))
        self.assertTrue(body["stream"])

    def test_empty_parts_are_left_out(self) -> None:
        body = build_request("", "U", "", "m", None, None)
        self.assertEqual([x["role"] for x in body["messages"]], ["user"])
        self.assertNotIn("temperature", body)
        self.assertNotIn("max_tokens", body)

    def test_stream_lines(self) -> None:
        self.assertEqual(parse_stream_line('data: {"choices":[{"delta":{"content":"Hi"}}]}'), "Hi")
        self.assertIsNone(parse_stream_line('data: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}'))
        self.assertIsNone(parse_stream_line('data: {"choices":[{"delta":{"content":null}}]}'))
        self.assertIsNone(parse_stream_line("data: [DONE]"))
        self.assertIsNone(parse_stream_line(""))
        with self.assertRaisesRegex(EngineError, "boom"):
            parse_stream_line('data: {"error":{"message":"boom"}}')
        with self.assertRaisesRegex(EngineError, "unreadable"):
            parse_stream_line("data: {half")

    def test_server_models_drops_download_cache_entries(self) -> None:
        self.assertEqual(server_models({"data": [{"id": "a"}, {"id": "nomic-ai/x-GGUF:Q8_0"}]}), ["a"])
        # the router adds a "default" entry that has no model behind it
        empty = {"id": "default", "status": {"args": ["llama-server", "--alias", "default"]}}
        mine = {"id": "default", "status": {"args": ["llama-server", "--model", "/m/default.gguf"]}}
        self.assertEqual(server_models({"data": [empty, {"id": "a"}]}), ["a"])
        self.assertEqual(server_models({"data": [mine]}), ["default"])
        with self.assertRaisesRegex(EngineError, "model list"):
            server_models({"oops": 1})


class SettingsTest(unittest.TestCase):
    def test_defaults(self) -> None:
        c = parse_config({}, "/r", "/h")
        self.assertEqual((c.model, c.model_dir, c.url, c.port, c.server_bin, c.ctx),
                         ("qwen2.5-coder-7b-instruct-q4_k_m", "/r/models", "http://127.0.0.1:8790",
                          8790, "llama-server", 8192))
        self.assertEqual((c.run_dir, c.history_path),
                         ("/r/scripts/.pids", "/h/.cofidiagrams/history.jsonl"))

    def test_overrides(self) -> None:
        c = parse_config({"DIAGRAM_MODEL": "x", "LLAMA_PORT": "9001", "LLAMA_URL": "http://llm:1/"}, "/r", "/h")
        self.assertEqual((c.model, c.port, c.url), ("x", 9001, "http://llm:1"))

    def test_bad_values_name_the_variable(self) -> None:
        for env, name in (({"LLAMA_PORT": "x"}, "LLAMA_PORT"), ({"LLAMA_PORT": "70000"}, "LLAMA_PORT"),
                          ({"LLAMA_CTX": "10"}, "LLAMA_CTX"), ({"LLAMA_URL": "llm:1"}, "LLAMA_URL")):
            with self.assertRaisesRegex(ConfigError, name):
                parse_config(env, "/r", "/h")


if __name__ == "__main__":
    unittest.main()
