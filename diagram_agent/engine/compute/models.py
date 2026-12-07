"""Which model files to offer, how to list them for llama-server, which one to use."""
from __future__ import annotations

import logging
import re
from collections import Counter
from dataclasses import dataclass

from diagram_agent.engine.compute.errors import ModelUnavailable

logger = logging.getLogger("diagram_agent.engine.models")


@dataclass(frozen=True)
class Candidate:
    path: str
    realpath: str
    head: bytes      # first 4 bytes of the file
    group: str = ""  # first folder under the model folder (small, medium, ...)


@dataclass(frozen=True)
class ModelFile:
    id: str
    path: str
    group: str = ""


_PIECE = re.compile(r"-(\d{5})-of-\d{5}$")  # one file of a model split into several


def _stem(path: str) -> str:
    return _PIECE.sub("", path.rsplit("/", 1)[-1].removesuffix(".gguf"))


def _parent(path: str) -> str:
    parts = path.split("/")
    return parts[-2] if len(parts) > 1 else ""


def _chat_model(c: Candidate) -> bool:
    if c.head != b"GGUF":
        logger.warning("skipping %s: not a GGUF model file", c.path)
        return False
    if "embed" in _stem(c.path).lower() or c.group.lower().startswith("embed"):
        logger.info("skipping %s: an embedding model cannot chat", c.path)
        return False
    piece = _PIECE.search(c.path.removesuffix(".gguf"))
    if piece and int(piece.group(1)) != 1:
        return False  # llama-server loads the other pieces through the first one
    if "mmproj" in _stem(c.path).lower():
        logger.info("skipping %s: an image projector is not a chat model", c.path)
        return False
    if any(ch in c.path for ch in "\r\n") or any(ch in _stem(c.path) for ch in "[]"):
        logger.warning("skipping %r: its name would break the model list", c.path)
        return False
    return True


def pick_models(candidates: list[Candidate]) -> list[ModelFile]:
    """Chat models only, each file once (links collapse onto the real file)."""
    unique: dict[str, Candidate] = {}
    # the file's own name first, so a link never lends its name to the file it points
    # at. (Paths differ from real paths when the model folder itself is a link.)
    for c in sorted(candidates, key=lambda c: (_stem(c.path) != _stem(c.realpath), c.path)):
        if _chat_model(c):
            unique.setdefault(c.realpath, c)
    names = Counter(_stem(c.path) for c in unique.values())
    found = [ModelFile(_stem(c.path) if names[_stem(c.path)] == 1 else f"{_stem(c.path)}-{_parent(c.path)}",
                       c.path, c.group) for c in unique.values()]
    return sorted(found, key=lambda m: m.id)


def render_preset(models: list[ModelFile], ctx: int) -> str:
    """The --models-preset file llama-server's router reads."""
    sections = [f"[{m.id}]\nmodel = {m.path}\nc = {ctx}\n" for m in models]
    return "version = 1\n\n" + "\n".join(sections)


def choose_model(available: list[str], requested: str | None, configured: str) -> str:
    """The requested model, else the configured one, else the only one there is."""
    if not available:
        raise ModelUnavailable("No models found. Set MODEL_DIR to the folder holding your .gguf files.")
    wanted = requested or configured
    if wanted in available:
        return wanted
    if not requested and len(available) == 1:
        return available[0]
    raise ModelUnavailable(f"Model {wanted!r} is not available. Pick one of: {', '.join(available)}")
