"""Run llama-server in router mode: start it, stop it, write its model list."""
from __future__ import annotations

import json
import logging
import os
import shutil
import signal
import socket
import subprocess
import time

from diagram_agent.engine.compute.errors import ConfigError, EngineError
from diagram_agent.engine.compute.models import pick_models, render_preset
from diagram_agent.engine.compute.settings import EngineConfig
from diagram_agent.engine.data.files import GROUPS_FILE, scan_models
from diagram_agent.engine.data.llama_http import LlamaHttp

logger = logging.getLogger("diagram_agent.engine.process")


def port_open(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(1)
        return s.connect_ex(("127.0.0.1", port)) == 0


def write_model_list(cfg: EngineConfig, preset_path: str) -> int:
    """Write the router's model list, and {id: folder} next to it. -> model count."""
    model_dir = os.path.abspath(cfg.model_dir)
    models = pick_models(scan_models(model_dir))
    if not models:
        raise ConfigError(f"No chat models in MODEL_DIR ({model_dir}). Put .gguf files there.")
    folder = os.path.dirname(os.path.abspath(preset_path))
    os.makedirs(folder, exist_ok=True)
    with open(preset_path, "w", encoding="utf-8") as f:
        f.write(render_preset(models, cfg.ctx))
    with open(os.path.join(folder, GROUPS_FILE), "w", encoding="utf-8") as f:
        json.dump({m.id: m.group for m in models}, f)
    return len(models)


def _paths(cfg: EngineConfig) -> tuple[str, str, str]:
    """(pid file, model list, log file)"""
    run = os.path.abspath(cfg.run_dir)
    return (os.path.join(run, f"llama-{cfg.port}.pid"), os.path.join(run, "models.ini"),
            os.path.join(os.path.dirname(run), "logs", "llama.log"))


def _our_pid(cfg: EngineConfig) -> int | None:
    """The recorded pid, only while it is still the server we started."""
    pid_file, preset, _ = _paths(cfg)
    try:
        with open(pid_file, encoding="utf-8") as f:
            pid = int(f.read().strip())
    except FileNotFoundError:
        logger.debug("no pid file %s", pid_file)
        return None
    except (OSError, ValueError) as exc:
        logger.error("unreadable pid file %s: %s", pid_file, exc)
        return None
    ps = subprocess.run(["ps", "-o", "command=", "-p", str(pid)], capture_output=True, text=True)
    return pid if f"--models-preset {preset}" in ps.stdout else None


def _forget(pid_file: str) -> None:
    if os.path.exists(pid_file):
        os.remove(pid_file)


def start(cfg: EngineConfig, wait: float = 30.0) -> int | None:
    """Start llama-server and wait until it answers. None if ours already does."""
    pid_file, preset, log_file = _paths(cfg)
    local = LlamaHttp(f"http://127.0.0.1:{cfg.port}")
    if _our_pid(cfg) is not None:
        if local.healthy():
            return None
        stop(cfg)
    binary = shutil.which(cfg.server_bin)
    if binary is None:
        raise ConfigError(f"llama-server not found ({cfg.server_bin}). Install llama.cpp "
                          "(brew install llama.cpp) or set LLAMA_SERVER.")
    if port_open(cfg.port):
        raise EngineError(f"Port {cfg.port} is already in use by another program. Set LLAMA_PORT.")
    write_model_list(cfg, preset)
    os.makedirs(os.path.dirname(log_file), exist_ok=True)
    with open(log_file, "w", encoding="utf-8") as log:
        proc = subprocess.Popen(
            [binary, "--host", "127.0.0.1", "--port", str(cfg.port), "--models-preset", preset,
             "--models-max", "1", "--offline"],
            stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    with open(pid_file, "w", encoding="utf-8") as f:
        f.write(str(proc.pid))
    deadline = time.monotonic() + wait
    while time.monotonic() < deadline and proc.poll() is None:
        if local.healthy():
            return proc.pid
        time.sleep(0.2)
    died = proc.poll() is not None
    stop(cfg)
    _forget(pid_file)
    with open(log_file, encoding="utf-8", errors="replace") as f:
        tail = " | ".join(f.read().strip().splitlines()[-3:])
    why = "stopped right away" if died else f"did not answer within {wait:.0f}s"
    raise EngineError(f"llama-server {why}. See {log_file}: {tail}")


def _group_alive(pid: int) -> bool:
    try:
        os.waitpid(pid, os.WNOHANG)  # reap it if it is our own child
    except ChildProcessError as exc:
        logger.debug("%d is not our child: %s", pid, exc)
    try:
        os.killpg(pid, 0)
        return True
    except ProcessLookupError as exc:
        logger.debug("process group %d is gone: %s", pid, exc)
        return False
    except PermissionError as exc:  # macOS: only a not-yet-reaped member is left
        logger.debug("process group %d not signalable: %s", pid, exc)
        return True


def _wait_gone(pid: int, seconds: float) -> bool:
    deadline = time.monotonic() + seconds
    while _group_alive(pid):
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.1)
    return True


def _signal(pid: int, sig: int) -> None:
    try:
        os.killpg(pid, sig)
    except (ProcessLookupError, PermissionError) as exc:
        logger.info("could not signal process group %d: %s", pid, exc)


def stop(cfg: EngineConfig, grace: float = 10.0) -> bool:
    """Stop the server we started, workers included. False if there was none."""
    pid_file = _paths(cfg)[0]
    pid = _our_pid(cfg)
    if pid is None:
        _forget(pid_file)
        return False
    _signal(pid, signal.SIGTERM)  # its own session, so the group is only ours
    if not _wait_gone(pid, grace):
        logger.warning("llama-server (pid %d) ignored the stop request; killing it", pid)
        _signal(pid, signal.SIGKILL)
        if not _wait_gone(pid, 5.0):
            raise EngineError(f"llama-server (pid {pid}) is still running; stop it by hand.")
    _forget(pid_file)
    return True
