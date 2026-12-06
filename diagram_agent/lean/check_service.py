"""Lean checker service: compile a Lean 4 file and report Lean's messages.

Standalone (stdlib only, no other project imports) so docker/lean.Dockerfile can
copy just this file next to a pinned Lean toolchain. The bridge calls it; the
browser never does.

  GET  /health          -> {ok, lean: "Lean (version 4.36.0, ...)"}
  POST /check {source}  -> {ok, messages: [{line, col, severity, message}],
                            seconds, timed_out}
     ok is true only when Lean exits 0 with no error messages. A timeout or a
     crash is ok=false with an explanatory message, never a silent pass.

Run:  python -m diagram_agent.lean.check_service   (or python check_service.py)
Env:  HOST (127.0.0.1), PORT (8780), LEAN (lean on PATH), LEAN_TIMEOUT (120 s),
      LEAN_MAX_JOBS (2 concurrent checks)
"""
from __future__ import annotations

import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("lean_check")

_MAX_BODY = 1024 * 1024
_MSG_RE = re.compile(r"^(?P<file>.+?):(?P<line>\d+):(?P<col>\d+): "
                     r"(?P<sev>error|warning|info)(?:\([^)]*\))?: ?(?P<msg>.*)$")


def parse_lean_output(text: str, filename: str) -> list[dict]:
    """Split Lean's output into messages. Continuation lines belong to the message
    above; output not attributed to the file (e.g. a crash) becomes an error at 0:0."""
    messages: list[dict] = []
    for raw in text.splitlines():
        m = _MSG_RE.match(raw)
        if m and m.group("file") == filename:
            messages.append({"line": int(m.group("line")), "col": int(m.group("col")),
                             "severity": m.group("sev"), "message": m.group("msg")})
        elif messages and raw.strip():
            messages[-1]["message"] += "\n" + raw
        elif raw.strip():
            messages.append({"line": 0, "col": 0, "severity": "error", "message": raw.strip()})
    return messages


def run_lean(source: str, lean: str, timeout: float) -> dict:
    """Compile `source` as a standalone file. Never raises for Lean-side failures."""
    start = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="lean-check-") as tmp:
        path = os.path.join(tmp, "Machine.lean")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(source)
        try:
            proc = subprocess.run([lean, path], capture_output=True, text=True, timeout=timeout, cwd=tmp)
        except subprocess.TimeoutExpired:
            logger.error("lean timed out after %ss", timeout)
            return {"ok": False, "timed_out": True, "seconds": round(time.monotonic() - start, 2),
                    "messages": [{"line": 0, "col": 0, "severity": "error",
                                  "message": f"Lean timed out after {timeout:g}s"}]}
        messages = parse_lean_output(proc.stdout + proc.stderr, path)
    if proc.returncode != 0 and not any(m["severity"] == "error" for m in messages):
        messages.append({"line": 0, "col": 0, "severity": "error",
                         "message": f"lean exited with status {proc.returncode}"})
    ok = proc.returncode == 0 and not any(m["severity"] == "error" for m in messages)
    return {"ok": ok, "timed_out": False, "seconds": round(time.monotonic() - start, 2),
            "messages": messages}


def lean_version(lean: str) -> str:
    proc = subprocess.run([lean, "--version"], capture_output=True, text=True, timeout=30)
    if proc.returncode != 0:
        raise RuntimeError(f"`{lean} --version` failed: {proc.stderr.strip()}")
    return proc.stdout.strip()


class _Handler(BaseHTTPRequestHandler):
    server_version = "LeanCheck/1.0"
    lean = "lean"
    timeout = 120.0
    jobs = threading.BoundedSemaphore(2)

    def do_GET(self) -> None:  # noqa: N802
        if self.path.rstrip("/") != "/health":
            self._send(404, {"error": "not found"})
            return
        try:
            self._send(200, {"ok": True, "lean": lean_version(self.lean),
                             "mathlib": os.getenv("LEAN_MATHLIB") == "1"})
        except (OSError, RuntimeError, subprocess.SubprocessError) as exc:
            logger.error("health: lean unusable: %s", exc)
            self._send(503, {"ok": False, "error": f"lean unusable: {exc}"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path.rstrip("/") != "/check":
            self._send(404, {"error": "not found"})
            return
        source, problem = self._read_source()
        if problem:
            logger.error("Rejected /check: %s", problem)
            self._send(400, {"error": problem})
            return
        with self.jobs:
            try:
                result = run_lean(source, self.lean, self.timeout)
            except OSError as exc:
                logger.error("could not run lean (%s): %s", self.lean, exc)
                self._send(503, {"error": f"could not run lean: {exc}"})
                return
        logger.info("checked %d bytes: ok=%s in %ss", len(source), result["ok"], result["seconds"])
        self._send(200, result)

    def _read_source(self) -> tuple[str, str | None]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return "", "invalid Content-Length"
        if length <= 0 or length > _MAX_BODY:
            return "", "empty or oversized body"
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            logger.error("bad JSON: %s", exc)
            return "", "malformed JSON body"
        if not isinstance(body, dict):
            return "", "JSON body must be an object"
        source = body.get("source")
        if not isinstance(source, str) or not source.strip():
            return "", "missing 'source' (Lean text)"
        return source, None

    def _send(self, status: int, payload: dict) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt: str, *args) -> None:
        logger.info("%s - %s", self.address_string(), fmt % args)


def make_server(host: str, port: int, lean: str, timeout: float, max_jobs: int = 2) -> ThreadingHTTPServer:
    handler = type("Handler", (_Handler,), {
        "lean": lean, "timeout": timeout, "jobs": threading.BoundedSemaphore(max_jobs)})
    return ThreadingHTTPServer((host, port), handler)


def main() -> None:
    lean = os.getenv("LEAN") or shutil.which("lean") or "lean"
    logger.info("Using %s", lean_version(lean))  # fail at startup, not on first request
    httpd = make_server(os.getenv("HOST", "127.0.0.1"), int(os.getenv("PORT", "8780")), lean,
                        float(os.getenv("LEAN_TIMEOUT", "120")), int(os.getenv("LEAN_MAX_JOBS", "2")))
    logger.info("Lean checker on http://%s:%d", *httpd.server_address[:2])
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        logger.info("Shutting down")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
