"""HTTP calls to llama-server."""
from __future__ import annotations

import http.client
import json
import logging
import urllib.error
import urllib.request
from typing import Iterator

from diagram_agent.engine.compute.chat import parse_stream_line, server_models
from diagram_agent.engine.compute.errors import EngineError

logger = logging.getLogger("diagram_agent.engine.http")

_NETWORK = (urllib.error.URLError, TimeoutError, OSError, http.client.HTTPException)
# Never send prompts through a proxy from the environment: the model is local.
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


class LlamaHttp:
    def __init__(self, url: str, timeout: float = 300.0):
        self.url, self.timeout = url.rstrip("/"), timeout

    def healthy(self) -> bool:
        try:
            with _OPENER.open(f"{self.url}/health", timeout=3) as resp:
                return resp.status == 200
        except _NETWORK as exc:
            logger.info("llama-server not answering at %s: %s", self.url, exc)
            return False

    def models(self) -> list[str]:
        try:
            with _OPENER.open(f"{self.url}/models", timeout=10) as resp:
                payload = json.loads(resp.read())
        except _NETWORK as exc:
            raise self._unreachable(exc) from exc
        except ValueError as exc:
            logger.error("llama-server %s/models is not JSON: %s", self.url, exc)
            raise EngineError("llama-server sent an unreadable model list") from exc
        return server_models(payload)

    def stream(self, body: dict) -> Iterator[str]:
        req = urllib.request.Request(f"{self.url}/v1/chat/completions", json.dumps(body).encode(),
                                     {"Content-Type": "application/json"})
        try:
            with _OPENER.open(req, timeout=self.timeout) as resp:
                for raw in resp:
                    token = parse_stream_line(raw.decode("utf-8", "replace").rstrip("\r\n"))
                    if token:
                        yield token
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:300]
            logger.error("llama-server HTTP %d: %s", exc.code, detail)
            if exc.code == 503:
                raise EngineError("The model is still loading. Try again in a moment.") from exc
            raise EngineError(f"llama-server refused the request ({exc.code}): {detail}") from exc
        except TimeoutError as exc:
            logger.error("llama-server gave no reply in %.0fs: %s", self.timeout, exc)
            raise EngineError(f"The model did not answer within {self.timeout:.0f} seconds. "
                              "It may still be loading, be too large, or be a file llama.cpp "
                              "cannot load (see scripts/logs/llama.log).") from exc
        except _NETWORK as exc:
            raise self._unreachable(exc) from exc

    def _unreachable(self, exc: Exception) -> EngineError:
        logger.error("llama-server unreachable at %s: %s", self.url, exc)
        return EngineError(f"The model server is not running at {self.url}. Start it with "
                           "scripts/start.sh (Docker: scripts/docker-up.sh --llm).")
