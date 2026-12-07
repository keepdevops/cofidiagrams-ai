"""The calls the bridge makes: generate text, report health."""
from __future__ import annotations

import logging
import os
from pathlib import Path

from diagram_agent.engine.compute.chat import build_request
from diagram_agent.engine.compute.errors import EngineError
from diagram_agent.engine.compute.models import choose_model
from diagram_agent.engine.compute.settings import EngineConfig, parse_config
from diagram_agent.engine.data.files import read_blocked, read_groups
from diagram_agent.engine.data.llama_http import LlamaHttp

logger = logging.getLogger("diagram_agent.engine.client")


def load_config() -> EngineConfig:
    """The agent's settings from this process's environment."""
    root = str(Path(__file__).resolve().parents[2])
    return parse_config(os.environ, root, os.path.expanduser("~"))


class EngineClient:
    def __init__(self, cfg: EngineConfig):
        self.cfg = cfg
        self.http = LlamaHttp(cfg.url)
        self.last_model: str | None = None  # the one the latest reply came from

    def _refuse_if_blocked(self) -> None:
        """After a failed start, whatever answers on our own port is not ours:
        prompts must not go to it. A LLAMA_URL set on purpose is unaffected."""
        if self.cfg.url != f"http://127.0.0.1:{self.cfg.port}":
            return
        reason = read_blocked(self.cfg.run_dir, self.cfg.port)
        if reason:
            raise EngineError(f"No model server: {reason} Then run scripts/start.sh again.")

    def generate(self, model: str, prompt: str, *, temperature: float | None = None,
                 max_tokens: int | None = None) -> str:
        """One reply. `prompt` may carry .system/.user/.prefill; a plain string is
        the user message. `model` may be "" or the default to mean "your choice"."""
        if hasattr(prompt, "user"):
            system, user, prefill = prompt.system, prompt.user, prompt.prefill
        elif "<|im_start|>" in prompt:
            raise EngineError("internal error: a chat template reached the agent as plain text")
        else:
            system, user, prefill = "", prompt, ""
        self._refuse_if_blocked()
        requested = model if model != self.cfg.model else None
        chosen = choose_model(self.http.models(), requested or None, self.cfg.model)
        body = build_request(system, user, prefill, chosen, temperature, max_tokens)
        self.last_model = chosen
        return "".join(self.http.stream(body))

    def health(self) -> dict:
        """{ready, models, groups, model, problem}; never raises."""
        models: list[str] = []
        model, problem = None, None
        try:
            self._refuse_if_blocked()
            models = self.http.models()
            model = choose_model(models, None, self.cfg.model)
        except EngineError as exc:
            logger.warning("agent not ready: %s", exc)
            problem = str(exc)
        return {"ready": bool(models), "models": models,
                "groups": read_groups(self.cfg.run_dir) if models else {},
                "model": model, "problem": problem}
