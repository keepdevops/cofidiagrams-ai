"""A component diagram that uses state syntax (`[*]`, `Name : text`) does not
render. The mix has one reading: its boxes were meant to be states."""
from __future__ import annotations

import re

_BOX_RE = re.compile(r"^(\s*)(?:rectangle|component)(?=\s)", re.MULTILINE)
_PSEUDO_RE = re.compile(r"^\s*(?:\[\*\]\s*-|\S+\s*-[-\w>]*\s*\[\*\])", re.MULTILINE)


def as_state(text: str) -> str | None:
    """The diagram with its boxes declared as states, or None when it is not that mix."""
    if not (_BOX_RE.search(text) and _PSEUDO_RE.search(text)):
        return None
    return _BOX_RE.sub(r"\1state", text)
