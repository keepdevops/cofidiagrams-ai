"""The bridge's code requests: their schemas and replies (server.py sends them)."""
from __future__ import annotations

import logging
from collections.abc import Callable

from diagram_agent.codegen import LANGUAGES, Busy, check_diagram, generate_code, step_diagram

logger = logging.getLogger("diagram_agent.server")

ROUTES = ("/api/code", "/api/code/check", "/api/code/step")


def problem(route: str, body: dict) -> str | None:
    """What is wrong with the body, or None."""
    source = body.get("source")
    if not isinstance(source, str) or not source.strip():
        return "missing 'source' (a state diagram)"
    if route == "/api/code" and body.get("language") not in LANGUAGES:
        return f"'language' must be one of {', '.join(LANGUAGES)}"
    if route == "/api/code/step":
        state, event, answers = body.get("state"), body.get("event"), body.get("answers")
        if state is not None and not isinstance(state, str):
            return "'state' must be a string or null"
        if event is not None and not isinstance(event, str) or (event is None) != (state is None):
            return "'event' must be a string, or null together with 'state'"
        if not isinstance(answers, dict) or not all(isinstance(v, bool) for v in answers.values()):
            return "'answers' must be an object of true / false"
    return None


def handle(route: str, body: dict, lean_url: str, should_stop: Callable[[], bool]) -> tuple[int, dict]:
    """(HTTP status, reply) for a body that passed `problem`."""
    try:
        if route == "/api/code/check":
            return 200, check_diagram(body["source"])
        if route == "/api/code/step":
            return 200, step_diagram(body["source"], body["state"], body["event"], body["answers"])
        return 200, generate_code(body["source"], body["language"], lean_url, should_stop)
    except Busy as exc:
        logger.warning("Refused %s: %s", route, exc)
        return 429, {"error": str(exc)}
    except ValueError as exc:
        logger.error("Rejected %s: %s", route, exc)
        return 400, {"error": str(exc)}
    except Exception as exc:  # last-resort guard: log loudly, keep serving
        logger.exception("Unhandled error on %s", route)
        return 500, {"error": f"internal error: {exc}"}
