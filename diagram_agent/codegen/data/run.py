"""Compile a generated program, run it, and compare it with the expected answers.

Only code written by compute/emit_*.py comes here. It runs in a throwaway folder,
in its own process group, with a time limit, capped output and a bare environment.
"""
from __future__ import annotations

import logging
import os
import pathlib
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
from collections.abc import Callable
from dataclasses import dataclass

from diagram_agent.codegen.compute.model import Case, Reading
from diagram_agent.codegen.compute.protocol import case_lines, expected_lines, name_lines

logger = logging.getLogger(__name__)
BUILD_SECONDS = 60
RUN_SECONDS = 60
OUTPUT_CAP = 2 * 1024 * 1024
_STATE = pathlib.Path.home() / ".cofidiagrams"  # compiler caches that outlive a request


@dataclass(frozen=True)
class Tool:
    label: str
    exe: str
    source: str                  # file name for the program
    build: tuple[str, ...]       # empty: nothing to compile
    run: tuple[str, ...]
    probe: tuple[str, ...] = ("--version",)


TOOLS: dict[str, Tool] = {
    "python": Tool("Python", sys.executable, "prog.py", (), ("{exe}", "-I", "prog.py")),
    "bash": Tool("Bash", "/bin/bash", "prog.sh", (), ("{exe}", "prog.sh")),
    "go": Tool("Go", "go", "main.go", ("{exe}", "build", "-o", "prog", "main.go"), ("./prog",), ("version",)),
    "rust": Tool("Rust", "rustc", "main.rs", ("{exe}", "--edition", "2021", "-o", "prog", "main.rs"), ("./prog",)),
    "cpp": Tool("C++", "g++", "main.cpp", ("{exe}", "-std=c++17", "-o", "prog", "main.cpp"), ("./prog",)),
}


@dataclass(frozen=True)
class RunResult:
    status: str  # "checked" | "not_checked" | "failed"
    detail: str
    matched: int = 0
    total: int = 0


class NotChecked(Exception):
    """Nothing could be learned about the code (no tool, too slow)."""


class Failed(Exception):
    """The code is wrong: it did not compile or crashed."""


def environment(folder: str) -> dict[str, str]:
    rust = {k: os.environ[k] for k in ("RUSTUP_HOME", "CARGO_HOME") if k in os.environ}
    return {**rust, "PATH": os.environ.get("PATH", os.defpath), "HOME": os.path.expanduser("~"),
            "TMPDIR": str(folder), "LANG": "C.UTF-8", "GOCACHE": str(_STATE / "gocache"),
            "GOPATH": str(_STATE / "gopath"), "GOTOOLCHAIN": "local"}


def _kill(proc: subprocess.Popen) -> None:
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError as exc:
        logger.debug("process %s already gone: %s", proc.pid, exc)


def _execute(argv: list[str], folder: pathlib.Path, seconds: float, stdin: str = "") -> tuple[int, str, str]:
    """(exit status, stdout, stderr). Raises NotChecked on timeout or too much output."""
    (folder / "stdin.txt").write_text(stdin, encoding="utf-8")
    with open(folder / "stdin.txt", "rb") as source, open(folder / "stderr.txt", "w+b") as errors:
        try:
            proc = subprocess.Popen(argv, stdin=source, stdout=subprocess.PIPE, stderr=errors,
                                    cwd=folder, env=environment(str(folder)), start_new_session=True)
        except OSError as exc:
            logger.error("could not start %s: %s", argv[0], exc)
            raise NotChecked(f"could not start {argv[0]}: {exc}") from exc
        late = threading.Event()
        timer = threading.Timer(seconds, lambda: (late.set(), _kill(proc)))
        timer.start()
        try:
            out = proc.stdout.read(OUTPUT_CAP + 1)
            if len(out) > OUTPUT_CAP:
                raise NotChecked("the program printed too much")
            proc.wait()
        finally:
            timer.cancel()
            _kill(proc)
            proc.stdout.close()
            proc.wait()
        if late.is_set():
            raise NotChecked(f"took longer than {seconds:g} seconds")
        errors.seek(0)
        return proc.returncode, out.decode("utf-8", "replace"), errors.read(4000).decode("utf-8", "replace")


def build(language: str, code: str, folder: pathlib.Path) -> list[str]:
    """Write and compile in `folder`; the command that runs the program."""
    tool = TOOLS[language]
    exe = shutil.which(tool.exe)
    if exe is None:
        raise NotChecked(f"{tool.label} is not installed here")
    status, _, errors = _execute([exe, *tool.probe], folder, BUILD_SECONDS)
    if status != 0:
        raise NotChecked(f"{tool.label} could not start: {errors.strip()[:300] or f'exit {status}'}")
    (folder / tool.source).write_text(code, encoding="utf-8")
    if tool.build:
        status, out, errors = _execute([part.format(exe=exe) for part in tool.build], folder, BUILD_SECONDS)
        if status != 0:
            raise Failed(f"does not compile: {(errors or out).strip()[:1500]}")
    return [part.format(exe=exe) for part in tool.run]


def _describe(r: Reading, case: Case, line: str) -> str:
    def result(text: str) -> str:
        parts = text.split()
        if len(parts) != 2:
            return text or "nothing"
        try:
            actions = [] if parts[1] == "-" else [r.actions[int(a)] for a in parts[1].split(",")]
            return r.states[int(parts[0])] + (f" (actions: {', '.join(actions)})" if actions else "")
        except (ValueError, IndexError) as exc:
            logger.error("unreadable answer %r: %s", text, exc)
            return repr(text)

    where = "at the start" if case.state < 0 else f"from {r.states[case.state]} on {r.events[case.event]}"
    yes = f" (yes: {', '.join(r.conditions[c] for c in case.true)})" if case.true else ""
    return f"{where}{yes}: expected {result(expected_lines([case])[0])}, got {result(line)}"


def _ask(argv: list[str], folder: pathlib.Path, flag: str, stdin: str = "") -> list[str]:
    status, out, errors = _execute([*argv, flag], folder, RUN_SECONDS, stdin)
    if status != 0:
        raise Failed(f"the program stopped with status {status}: {errors.strip()[:1500]}")
    return out.removesuffix("\n").split("\n") if out else []


def _wanted(should_stop: Callable[[], bool]) -> None:
    if should_stop():
        raise NotChecked("cancelled")


def verify(language: str, code: str, reading: Reading, cases: list[Case] | None,
           should_stop: Callable[[], bool] = lambda: False) -> RunResult:
    if cases is None:
        return RunResult("not_checked", "more than 20,000 cases to try")
    total = len(cases)
    try:
        with tempfile.TemporaryDirectory(prefix="codegen-") as tmp:
            folder = pathlib.Path(tmp)
            _wanted(should_stop)
            argv = build(language, code, folder)
            _wanted(should_stop)
            if _ask(argv, folder, "--names") != name_lines(reading):
                raise Failed("the names in the program differ from the diagram's")
            _wanted(should_stop)
            got = _ask(argv, folder, "--check", case_lines(cases) + "\n")
    except NotChecked as exc:
        logger.warning("%s not checked: %s", language, exc)
        return RunResult("not_checked", str(exc), 0, total)
    except Failed as exc:
        logger.error("%s failed: %s", language, exc)
        return RunResult("failed", str(exc), 0, total)
    want = expected_lines(cases)
    matched = sum(a == b for a, b in zip(got, want))
    if got == want:
        return RunResult("checked", f"{total} of {total} cases match", matched, total)
    wrong = next((i for i, (a, b) in enumerate(zip(got, want)) if a != b), min(len(got), total - 1))
    detail = _describe(reading, cases[wrong], got[wrong] if wrong < len(got) else "")
    logger.error("%s mismatch: %s", language, detail)
    return RunResult("failed", detail, matched, total)
