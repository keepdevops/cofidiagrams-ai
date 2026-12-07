"""Read the model folder and the list of model groups."""
from __future__ import annotations

import json
import logging
import os

from diagram_agent.engine.compute.errors import ConfigError
from diagram_agent.engine.compute.models import Candidate

logger = logging.getLogger("diagram_agent.engine.files")

GROUPS_FILE = "models.json"


def scan_models(model_dir: str) -> list[Candidate]:
    """Every *.gguf under model_dir (subfolders and linked folders included)."""
    if not os.path.isdir(model_dir):
        raise ConfigError(f"MODEL_DIR is not a folder: {model_dir}. Point it at your .gguf files.")
    found, seen = [], set()
    for folder, subfolders, names in os.walk(model_dir, followlinks=True, onerror=_walk_error):
        real = os.path.realpath(folder)
        if real in seen:  # a link back up the tree would loop forever
            subfolders.clear()
            continue
        seen.add(real)
        subfolders.sort()
        rel = os.path.relpath(folder, model_dir)
        group = "" if rel == "." else rel.split(os.sep)[0]
        for name in sorted(names):
            if not name.endswith(".gguf"):
                continue
            path = os.path.join(folder, name)
            try:
                with open(path, "rb") as f:
                    head = f.read(4)
            except OSError as exc:
                logger.warning("skipping %s: cannot read it (%s)", path, exc)
                continue
            found.append(Candidate(path, os.path.realpath(path), head, group))
    return found


def _walk_error(exc: OSError) -> None:
    logger.warning("cannot list %s: %s", exc.filename, exc)


def read_groups(run_dir: str) -> dict[str, str]:
    """{model id: folder} as written next to the model list; {} if unreadable."""
    path = os.path.join(run_dir, GROUPS_FILE)
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError) as exc:
        logger.warning("no model groups (%s): %s", path, exc)
        return {}
    if not isinstance(data, dict) or not all(isinstance(v, str) for v in data.values()):
        logger.warning("no model groups: %s is not a {model: folder} object", path)
        return {}
    return data


def _blocked_path(run_dir: str, port: int) -> str:
    return os.path.join(run_dir, f"llama-{port}.blocked")


def write_blocked(run_dir: str, port: int, reason: str) -> None:
    """Remember why the server could not be started, so the bridge stays off the port."""
    os.makedirs(run_dir, exist_ok=True)
    with open(_blocked_path(run_dir, port), "w", encoding="utf-8") as f:
        f.write(reason)


def clear_blocked(run_dir: str, port: int) -> None:
    if os.path.exists(_blocked_path(run_dir, port)):
        os.remove(_blocked_path(run_dir, port))


def read_blocked(run_dir: str, port: int) -> str | None:
    path = _blocked_path(run_dir, port)
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as f:
            return f.read().strip() or None
    except OSError as exc:
        logger.error("cannot read %s: %s", path, exc)
        return f"The model server did not start (see {path})."
