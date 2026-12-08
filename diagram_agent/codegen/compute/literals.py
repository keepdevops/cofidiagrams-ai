"""Diagram text inside a generated string literal. This is the safety boundary:
only characters that mean nothing in any of the languages stay as they are."""
from __future__ import annotations

import string

PLAIN = frozenset(string.ascii_letters + string.digits + " _.-")


def escaped(name: str, escape) -> str:
    """`name` with every other byte replaced by escape(byte)."""
    return "".join(chr(b) if chr(b) in PLAIN else escape(b) for b in name.encode("utf-8"))
