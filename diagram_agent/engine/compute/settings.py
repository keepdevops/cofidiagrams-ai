"""The agent's settings, parsed from environment variables with explicit checks."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Mapping

from diagram_agent.engine.compute.errors import ConfigError

DEFAULT_MODEL = "qwen2.5-coder-7b-instruct-q4_k_m"
DEFAULT_PORT = 8790
DEFAULT_CTX = 8192


@dataclass(frozen=True)
class EngineConfig:
    model: str
    model_dir: str
    url: str
    port: int
    server_bin: str
    ctx: int
    run_dir: str       # pid file and model list live here
    history_path: str


def _number(env: Mapping[str, str], name: str, default: int, low: int, high: int) -> int:
    raw = (env.get(name) or "").strip()
    if not raw:
        return default
    if not raw.isdecimal() or not low <= int(raw) <= high:
        raise ConfigError(f"{name} must be a whole number from {low} to {high}, not {raw!r}")
    return int(raw)


def parse_config(env: Mapping[str, str], root: str, home: str) -> EngineConfig:
    def text(name: str, default: str) -> str:
        return (env.get(name) or "").strip() or default

    port = _number(env, "LLAMA_PORT", DEFAULT_PORT, 1, 65535)
    url = text("LLAMA_URL", f"http://127.0.0.1:{port}").rstrip("/")
    if not url.startswith(("http://", "https://")):
        raise ConfigError(f"LLAMA_URL must start with http:// or https://, not {url!r}")
    return EngineConfig(
        model=text("DIAGRAM_MODEL", DEFAULT_MODEL),
        model_dir=text("MODEL_DIR", f"{root}/models"),
        url=url,
        port=port,
        server_bin=text("LLAMA_SERVER", "llama-server"),
        ctx=_number(env, "LLAMA_CTX", DEFAULT_CTX, 512, 1_000_000),
        run_dir=text("LLAMA_RUN_DIR", f"{root}/scripts/.pids"),
        history_path=text("DIAGRAM_HISTORY", f"{home}/.cofidiagrams/history.jsonl"),
    )
