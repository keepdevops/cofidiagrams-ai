"""State diagram -> checked code (Python, C++, Rust, Go, Bash)."""
from __future__ import annotations

import re
import threading
from collections.abc import Callable
from dataclasses import asdict

from diagram_agent.codegen.compute import emit_bash, emit_cpp, emit_go, emit_python, emit_rust
from diagram_agent.codegen.compute.cases import build_cases
from diagram_agent.codegen.compute.reading import read
from diagram_agent.codegen.compute.rules import build_tables
from diagram_agent.codegen.compute.verdict import check_diagram, step_diagram
from diagram_agent.codegen.data import run
from diagram_agent.codegen.data.confirm import confirm

LANGUAGES = ("python", "cpp", "rust", "go", "bash")
WRITERS = {  # language -> (writer, file extension)
    "python": (emit_python.emit, "py"),
    "bash": (emit_bash.emit, "sh"),
    "go": (emit_go.emit, "go"),
    "rust": (emit_rust.emit, "rs"),
    "cpp": (emit_cpp.emit, "cpp"),
}


SLOTS = threading.BoundedSemaphore(2)  # each request can compile, run and prove for minutes


class Busy(RuntimeError):
    """Too much code is already being generated."""


def _filename(title: str | None, extension: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", (title or "").lower()).strip("_")[:60]
    return f"{slug or 'state_machine'}.{extension}"


def generate_code(source: str, language: str, lean_url: str,
                  should_stop: Callable[[], bool] = lambda: False) -> dict:
    """The /api/code reply. Raises ValueError (UnsupportedDiagram) for a refusal,
    Busy when two are already running. No new work starts once should_stop() is true."""
    if language not in WRITERS:
        raise ValueError(f"unknown 'language' {language!r}; expected one of {', '.join(WRITERS)}")
    if not SLOTS.acquire(blocking=False):
        raise Busy("the bridge is busy with other code: try again in a moment")
    try:
        write, extension = WRITERS[language]
        reading = read(source)
        tables = build_tables(reading)
        code = write(reading, tables)
        cases = build_cases(reading, tables)
        check = run.verify(language, code, reading, cases, should_stop)
        return {"code": code, "filename": _filename(reading.title, extension), "language": language,
                "check": asdict(check),
                "lean": asdict(confirm(reading, cases, lean_url, should_stop)),
                "warnings": list(reading.warnings)}
    finally:
        SLOTS.release()
