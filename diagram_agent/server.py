"""Local HTTP bridge between the web editor and the model.

Stdlib only. Exposes:
  POST /api/fix       {text}               -> {ok, diagram, note, error, attempts}
  POST /api/generate  {description, type?} -> same shape
  POST /api/convert   {text, target?, format?} -> same shape
                      target: plantuml (default) | mermaid | lean4 | state
                      (lean4: a PlantUML state diagram -> Lean 4 source in `diagram`;
                       state: an activity diagram -> a flat state diagram for lean4,
                       drafted by the model, checked by the Lean parser, with review
                       notes in `warnings`)
                      format: plantuml | json | yaml | markdown | text (default: detected)
  POST /api/lean/check {source}            -> {ok, theorems: [{name, line, ok, message}],
                                               messages, seconds, timed_out}
                      (compiles Lean via the Lean checker service at LEAN_URL;
                       502 if it isn't running: `docker compose --profile lean`)
  POST /api/lean/fix {source}              -> {ok, source, candidate, attempts, note, warnings}
                      (model + Lean checker loop; theorem statements may not change
                       and sorry/axiom/native_decide are refused; 502 if either is down)
  POST /api/site {text}                    -> {zip, pages, warnings}
                      (a state diagram as a clickable static site, base64 zip; no model)
  POST /api/code {source, language}        -> {code, filename, language, check, lean, warnings}
                      (a state diagram as code, compiled and run against every case; no model)
  GET  /api/health                         -> {ok, engine, agent, matrix_url, ready,
                                               models, groups, problem}

The model is the built-in agent (diagram_agent/engine) or, with
DIAGRAM_ENGINE=matrix-safe, a matrix-safe server. With the built-in agent, fix /
generate / convert / lean/fix take an optional `model` (an id from `models`).

Every response from fix / generate / convert also carries `target`, `warnings`
(non-fatal notes, e.g. Lean properties that don't hold) and `fixes` (lean4 only:
[{warning, title, diagram, needs_event, default_event}], suggested edits the user
may apply; `diagram` holds "⟨event⟩" where the user must name an event). Unknown targets or
formats, and missing or mistyped fields, are rejected with 400 before any model call.

CORS is open so the static editor (served from another port) can call it.

Run:  python -m diagram_agent.server   (PORT env, default 8770)
"""
from __future__ import annotations

import json
import logging
import os
import select
import socket
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from diagram_agent.codegen import LANGUAGES, Busy, generate_code
from diagram_agent.corrector import AGENT_ERRORS, Corrector, Settings, Transcript
from diagram_agent.engine.compute.errors import ModelUnavailable
from diagram_agent.lean.check import LeanCheckerError, check_lean
from diagram_agent.website import site_payload

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("diagram_agent.server")

_MAX_BODY = 256 * 1024


def _payload(t: Transcript) -> dict:
    return {
        "ok": t.ok, "diagram": t.diagram, "note": t.note, "error": t.last_error,
        "warnings": t.warnings,
        "fixes": t.fixes,
        "attempts": [
            {"iteration": a.iteration, "ok": a.result.ok,
             "error": a.result.error, "error_line": a.result.error_line}
            for a in t.attempts
        ],
    }


_TARGETS = ("plantuml", "mermaid", "lean4", "state")
_FORMATS = ("plantuml", "json", "yaml", "markdown", "text")


def _is_text(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


_ROUTES = ("/api/fix", "/api/generate", "/api/convert", "/api/lean/check", "/api/lean/fix",
           "/api/site", "/api/code")


def _check_body(route: str, body: dict) -> str | None:
    """Validate a POST body against its route's schema; return the problem or None.
    Runs before any model or renderer call, so bad input never costs a round-trip."""
    if body.get("model") is not None and not isinstance(body.get("model"), str):
        return "'model' must be a string"
    if route in ("/api/lean/check", "/api/lean/fix") and not _is_text(body.get("source")):
        return "missing 'source' (Lean text)"
    if route in ("/api/fix", "/api/convert", "/api/site") and not _is_text(body.get("text")):
        return "missing 'text'"
    if route == "/api/code":
        if not _is_text(body.get("source")):
            return "missing 'source' (a state diagram)"
        if body.get("language") not in LANGUAGES:
            return f"'language' must be one of {', '.join(LANGUAGES)}"
    if route == "/api/convert":
        target, fmt = body.get("target"), body.get("format")
        if target not in (None, "", *_TARGETS):
            return f"unknown 'target' {target!r}; expected one of {', '.join(_TARGETS)}"
        if fmt not in (None, "", *_FORMATS):
            return f"unknown 'format' {fmt!r}; expected one of {', '.join(_FORMATS)}"
    if route == "/api/generate":
        if not _is_text(body.get("description")):
            return "missing 'description'"
        if body.get("type") is not None and not isinstance(body.get("type"), str):
            return "'type' must be a string"
    return None


class Handler(BaseHTTPRequestHandler):
    server_version = "DiagramAgent/1.0"
    settings: Settings

    def do_OPTIONS(self) -> None:  # noqa: N802
        self._send(204, None)

    def do_GET(self) -> None:  # noqa: N802
        if self.path.rstrip("/") == "/api/health":
            self._health()
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        route = self.path.rstrip("/")
        if route not in _ROUTES:
            self._send(404, {"error": "not found"})
            return
        body = self._read_json()
        if body is None:
            return
        problem = _check_body(route, body)
        if problem:
            logger.error("Rejected %s: %s", route, problem)
            self._send(400, {"error": problem})
            return
        if route == "/api/lean/check":
            self._lean_check(body["source"])
            return
        if route == "/api/site":
            self._site(body["text"])
            return
        if route == "/api/code":
            self._code(body["source"], body["language"])
            return
        try:
            settings = self.settings
            if body.get("model") and settings.engine == "builtin":
                settings = replace(settings, agent=body["model"])
            corrector = Corrector(settings)
            if route == "/api/lean/fix":
                self._send(200, corrector.lean_fix(body["source"], should_stop=self._client_gone))
                return
            target = "plantuml"
            if route == "/api/fix":
                transcript = corrector.fix(body["text"])
            elif route == "/api/convert":
                target = body.get("target") or "plantuml"
                transcript = corrector.convert(body["text"], target=target, fmt=body.get("format") or None)
            else:
                transcript = corrector.generate(body["description"], body.get("type") or None)
            payload = _payload(transcript)
            payload["target"] = target
            self._send(200, payload)
        except ModelUnavailable as exc:  # before AGENT_ERRORS: the caller can fix this one
            logger.error("Rejected %s: %s", route, exc)
            self._send(400, {"error": str(exc)})
        except AGENT_ERRORS as exc:
            logger.error("model failure on %s: %s", route, exc)
            self._send(502, {"error": str(exc)})
        except LeanCheckerError as exc:
            logger.error("Lean checker failure on %s: %s", route, exc)
            self._send(502, {"error": str(exc)})
        except ValueError as exc:
            logger.error("Rejected %s: %s", route, exc)
            self._send(400, {"error": str(exc)})
        except Exception as exc:  # last-resort guard: log loudly, keep serving
            logger.exception("Unhandled error on %s", route)
            self._send(500, {"error": f"internal error: {exc}"})

    def _health(self) -> None:
        base = {"ok": True, "engine": self.settings.engine, "matrix_url": self.settings.matrix_url}
        try:
            self._send(200, {**base, **Corrector(self.settings).health()})
        except AGENT_ERRORS as exc:  # a bad setting: the bridge is up, the model is not
            logger.error("health: %s", exc)
            self._send(200, {**base, "agent": self.settings.agent, "ready": False,
                             "models": [], "groups": {}, "problem": str(exc)})

    def _site(self, text: str) -> None:
        try:
            self._send(200, site_payload(text))
        except ValueError as exc:
            logger.error("Rejected /api/site: %s", exc)
            self._send(400, {"error": str(exc)})

    def _code(self, source: str, language: str) -> None:
        try:
            self._send(200, generate_code(source, language, self.settings.lean_url, self._client_gone))
        except Busy as exc:
            logger.warning("Refused /api/code: %s", exc)
            self._send(429, {"error": str(exc)})
        except ValueError as exc:
            logger.error("Rejected /api/code: %s", exc)
            self._send(400, {"error": str(exc)})
        except Exception as exc:  # last-resort guard: log loudly, keep serving
            logger.exception("Unhandled error on /api/code")
            self._send(500, {"error": f"internal error: {exc}"})

    def _lean_check(self, source: str) -> None:
        try:
            self._send(200, check_lean(source, self.settings.lean_url))
        except LeanCheckerError as exc:
            logger.error("Lean check failed: %s", exc)
            self._send(502, {"error": str(exc)})

    # -- helpers -------------------------------------------------------------

    def _read_json(self) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send(400, {"error": "invalid Content-Length"})
            return None
        if length <= 0 or length > _MAX_BODY:
            self._send(400, {"error": "empty or oversized body"})
            return None
        try:
            parsed = json.loads(self.rfile.read(length).decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            logger.error("Bad JSON body on %s: %s", self.path, exc)
            self._send(400, {"error": "malformed JSON body"})
            return None
        if not isinstance(parsed, dict):
            self._send(400, {"error": "JSON body must be an object"})
            return None
        return parsed

    def _client_gone(self) -> bool:
        """True once the caller closed its connection (Cancel in the UI: nginx then
        closes ours). A readable socket with nothing to read means EOF."""
        try:
            readable, _, _ = select.select([self.connection], [], [], 0)
            return bool(readable) and self.connection.recv(1, socket.MSG_PEEK) == b""
        except OSError as exc:
            logger.warning("client connection check failed (treating it as gone): %s", exc)
            return True

    def _send(self, status: int, payload: dict | None) -> None:
        try:
            self._write(status, payload)
        except (BrokenPipeError, ConnectionResetError) as exc:
            # The caller cancelled or timed out; nobody is left to read the reply.
            logger.warning("%s: client went away before the %d reply (%s)", self.path, status, exc)

    def _write(self, status: int, payload: dict | None) -> None:
        data = b"" if payload is None else json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        if payload is not None:
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if data:
            self.wfile.write(data)

    def log_message(self, fmt: str, *args) -> None:
        logger.info("%s - %s", self.address_string(), fmt % args)


def main() -> None:
    Handler.settings = Settings()
    host = os.getenv("HOST", "127.0.0.1")  # 0.0.0.0 inside a container
    port = int(os.getenv("PORT", "8770"))
    httpd = ThreadingHTTPServer((host, port), Handler)
    logger.info("Diagram agent on http://%s:%d (engine=%s, model=%s)",
                host, port, Handler.settings.engine, Handler.settings.agent)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        logger.info("Shutting down")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
