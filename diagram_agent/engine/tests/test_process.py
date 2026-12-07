"""Starting and stopping llama-server, with a stub program in its place."""
from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import warnings
from dataclasses import replace
from pathlib import Path
from urllib.parse import urlsplit

from diagram_agent.engine.client import EngineClient
from diagram_agent.engine.compute.errors import ConfigError, EngineError
from diagram_agent.engine.compute.settings import parse_config
from diagram_agent.engine.data import process
from diagram_agent.engine.data.llama_http import LlamaHttp
from diagram_agent.engine.tests.fake_llama import FakeLlama

STUB = Path(__file__).with_name("stub_llama_server.py")
ROOT = Path(__file__).resolve().parents[3]


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _running(pid: int) -> bool:
    out = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout
    return bool(out.strip()) and not out.strip().startswith("Z")


class ProcessTest(unittest.TestCase):
    def setUp(self) -> None:
        # the server is meant to outlive the call that started it
        warnings.filterwarnings("ignore", "subprocess .* is still running", ResourceWarning)
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        (self.tmp / "models" / "small").mkdir(parents=True)
        (self.tmp / "models" / "small" / "tiny.gguf").write_bytes(b"GGUFx")
        self.env = {"LLAMA_PORT": str(_free_port()), "LLAMA_SERVER": str(STUB),
                    "MODEL_DIR": str(self.tmp / "models"), "LLAMA_RUN_DIR": str(self.tmp / "pids")}
        self.cfg = parse_config(self.env, str(self.tmp), str(self.tmp))
        self.addCleanup(process.stop, self.cfg)
        self.pidfile = self.tmp / "pids" / f"llama-{self.cfg.port}.pid"

    def child_pid(self) -> int:
        log = (self.tmp / "logs" / "llama.log")
        for _ in range(50):
            m = re.search(r"child (\d+)", log.read_text())
            if m:
                return int(m.group(1))
            time.sleep(0.1)
        self.fail("stub never reported its child")

    def test_start_records_pid_and_stop_frees_the_port(self) -> None:
        pid = process.start(self.cfg)
        self.assertEqual(int(self.pidfile.read_text()), pid)
        child = self.child_pid()
        self.assertIsNone(process.start(self.cfg))  # already ours and healthy
        self.assertTrue(process.stop(self.cfg))
        self.assertFalse(process.port_open(self.cfg.port))
        self.assertFalse(_running(child), "the worker process outlived the server")
        self.assertFalse(self.pidfile.exists())
        self.assertFalse(process.stop(self.cfg))

    def test_start_writes_the_model_list_and_groups(self) -> None:
        process.start(self.cfg)
        ini = (self.tmp / "pids" / "models.ini").read_text()
        self.assertIn(f"[tiny]\nmodel = {self.tmp}/models/small/tiny.gguf", ini)
        self.assertEqual(json.loads((self.tmp / "pids" / "models.json").read_text()), {"tiny": "small"})

    def test_a_server_that_ignores_stop_is_killed(self) -> None:
        os.environ["STUB_IGNORE_TERM"] = "1"
        self.addCleanup(os.environ.pop, "STUB_IGNORE_TERM")
        pid = process.start(self.cfg)
        self.assertTrue(process.stop(self.cfg, grace=1.0))
        self.assertFalse(_running(pid))

    def test_busy_port_is_refused_and_left_alone(self) -> None:
        with FakeLlama(["x"], []) as other:
            busy = replace(self.cfg, port=urlsplit(other.url).port)
            with self.assertRaisesRegex(EngineError, "already in use"):
                process.start(busy)
            self.assertFalse(process.stop(busy))
            self.assertTrue(LlamaHttp(other.url).healthy())

    def test_a_pid_that_is_not_ours_is_not_killed(self) -> None:
        other = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
        self.addCleanup(other.wait)
        self.addCleanup(other.kill)
        self.pidfile.parent.mkdir(parents=True)
        self.pidfile.write_text(str(other.pid))
        self.assertFalse(process.stop(self.cfg))
        self.assertIsNone(other.poll())

    def test_missing_binary_and_empty_model_dir_explain_themselves(self) -> None:
        with self.assertRaisesRegex(ConfigError, "llama-server"):
            process.start(replace(self.cfg, server_bin="/no/such/llama-server"))
        (self.tmp / "empty").mkdir()
        with self.assertRaisesRegex(ConfigError, "MODEL_DIR"):
            process.start(replace(self.cfg, model_dir=str(self.tmp / "empty")))

    def test_a_server_that_dies_at_once_reports_its_log(self) -> None:
        broken = self.tmp / "llama-server"
        broken.write_text("#!/bin/sh\necho bad flag >&2\nexit 3\n")
        broken.chmod(0o755)
        with self.assertRaisesRegex(EngineError, "bad flag"):
            process.start(replace(self.cfg, server_bin=str(broken)))
        self.assertFalse(self.pidfile.exists())

    def cli(self, *args: str, **env: str) -> subprocess.CompletedProcess:
        return subprocess.run([sys.executable, "-m", "diagram_agent.engine.ui", *args], cwd=ROOT,
                              capture_output=True, text=True, timeout=60,
                              env={**os.environ, **self.env, **env, "PYTHONDONTWRITEBYTECODE": "1"})

    def test_command_line_start_status_stop(self) -> None:
        self.assertEqual(self.cli("status").returncode, 1)
        started = self.cli("start")
        self.assertEqual(started.returncode, 0, started.stderr)
        self.assertEqual(self.cli("status").returncode, 0)
        self.assertEqual(self.cli("stop").returncode, 0)
        self.assertFalse(process.port_open(self.cfg.port))

    def test_a_failed_start_blocks_the_port_for_the_bridge_until_a_start_works(self) -> None:
        with FakeLlama(["someone-elses"], ["x"]) as other:
            port = str(urlsplit(other.url).port)
            self.assertEqual(self.cli("start", LLAMA_PORT=port).returncode, 1)
            cfg = parse_config({**self.env, "LLAMA_PORT": port}, str(self.tmp), str(self.tmp))
            health = EngineClient(cfg).health()
            self.assertEqual((health["ready"], health["models"]), (False, []))
            self.assertIn("already in use", health["problem"])
            with self.assertRaisesRegex(EngineError, "already in use"):
                EngineClient(cfg).generate("", "private prompt")
            self.assertEqual(other.requests, [])  # nothing was sent to the other program
            elsewhere = parse_config({**self.env, "LLAMA_URL": other.url}, str(self.tmp), str(self.tmp))
            self.assertTrue(EngineClient(elsewhere).health()["ready"])  # a server named on purpose
        self.assertEqual(self.cli("start", LLAMA_PORT=port).returncode, 0)  # port now free
        self.assertEqual(list((self.tmp / "pids").glob("*.blocked")), [])
        self.cli("stop", LLAMA_PORT=port)

    def test_command_line_preset_and_one_line_errors(self) -> None:
        out = self.tmp / "out" / "models.ini"
        self.assertEqual(self.cli("preset", "--out", str(out)).returncode, 0)
        self.assertIn("[tiny]", out.read_text())
        self.assertTrue(out.with_name("models.json").exists())
        failed = self.cli("start", MODEL_DIR="/no/such/folder")
        self.assertEqual(failed.returncode, 1)
        self.assertIn("MODEL_DIR", failed.stderr)
        self.assertNotIn("Traceback", failed.stderr)


if __name__ == "__main__":
    unittest.main()
