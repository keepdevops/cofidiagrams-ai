"""Build chat requests for llama-server and read its replies."""
from __future__ import annotations

import json
import logging

from diagram_agent.engine.compute.errors import EngineError

logger = logging.getLogger("diagram_agent.engine.chat")


def build_request(system: str, user: str, prefill: str, model: str,
                  temperature: float | None, max_tokens: int | None) -> dict:
    """A streaming /v1/chat/completions body. A trailing assistant message
    (`prefill`) makes the model continue it; the stream does not repeat it."""
    turns = (("system", system), ("user", user), ("assistant", prefill))
    body: dict = {"model": model, "stream": True,
                  "messages": [{"role": r, "content": c} for r, c in turns if c]}
    if temperature is not None:
        body["temperature"] = temperature
    if max_tokens is not None:
        body["max_tokens"] = max_tokens
    return body


def parse_stream_line(line: str) -> str | None:
    """The answer text in one line of the reply stream, or None. A reasoning
    model's thoughts (`reasoning_content`) are not the answer."""
    if not line.startswith("data:"):
        return None
    data = line[len("data:"):].strip()
    if data == "[DONE]":
        return None
    try:
        event = json.loads(data)
        if "error" in event:
            raise EngineError(f"llama-server error: {event['error'].get('message', event['error'])}")
        choices = event.get("choices") or [{}]
        return choices[0].get("delta", {}).get("content") or None
    except (json.JSONDecodeError, AttributeError, TypeError, KeyError) as exc:
        logger.error("unreadable line from llama-server: %.200s", data)
        raise EngineError("llama-server sent an unreadable reply") from exc


def _empty_default(model: dict) -> bool:
    """The router lists a "default" entry that has no model behind it."""
    status = model.get("status")
    args = status.get("args") if isinstance(status, dict) else None
    return model["id"] == "default" and isinstance(args, list) and "--model" not in args


def server_models(payload: dict) -> list[str]:
    """Model ids from GET /models, without download-cache entries (`owner/name:tag`),
    which llama-server lists even though they are not in the model folder."""
    data = payload.get("data") if isinstance(payload, dict) else None
    if not isinstance(data, list) or not all(isinstance(m, dict) and isinstance(m.get("id"), str) for m in data):
        raise EngineError("llama-server sent an unreadable model list")
    return sorted(m["id"] for m in data if "/" not in m["id"] and not _empty_default(m))
