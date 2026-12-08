"""Arrow labels (`event [condition] / action`) and state text, as the reader
splits them. Pure."""
from __future__ import annotations

import re

_GUARD_RE = re.compile(r"\[([^\]]*)\]")
_PATH_RE = re.compile(r"^[\w.-]+(/[\w.-]+)+$")
_LOOSE_GUARD_RE = re.compile(r"(^|\s|\\n)\[")
_ACTIVITY_RE = re.compile(r"^\s*(entry|exit|do)\s*/", re.IGNORECASE)


def _cut_action(label: str) -> tuple[str, str]:
    """Split at the first `/` that is not inside `[...]`."""
    depth = 0
    for i, ch in enumerate(label):
        if ch == "[":
            depth += 1
        elif ch == "]":
            depth = max(0, depth - 1)
        elif ch == "/" and depth == 0:
            return label[:i], label[i + 1:]
    return label, ""


def split_label(label: str | None) -> tuple[str, str | None, str | None]:
    """'retry [n < 3] / inc' -> ('retry', 'n < 3', 'inc')."""
    text, action = _cut_action(label or "")
    guard_m = _GUARD_RE.search(text)
    guard = guard_m.group(1).strip() if guard_m else None
    event = _GUARD_RE.sub("", text).strip()
    return event, guard, action.strip() or None


def label_problem(label: str | None) -> str | None:
    """Why code can't be generated faithfully from this label, or None."""
    text, _ = _cut_action(label or "")
    guards = _GUARD_RE.findall(text)
    if len(guards) > 1:
        return "two [conditions] on one arrow: write them as one condition"
    if guards and not guards[0].strip():
        return "empty [] condition"
    if split_label(label)[0] == "tau":
        return "an event can't be named 'tau': that name means 'no event'"
    return None


def slash_warning(label_event: str, action: str | None) -> str | None:
    """A '/' that probably wasn't meant to start an action: what follows it is a
    bare path, or holds a free-standing [condition] (not an index like a[0])."""
    if not action or not (_PATH_RE.match(action) or _LOOSE_GUARD_RE.search(action)):
        return None
    return (f"the '/' splits this label: event '{label_event}', action '{action}'. "
            f"If it is all one event, remove the '/'")


def activity_problem(description: str) -> str | None:
    """State text that asks for behaviour (`entry / x`), or None for plain description."""
    m = _ACTIVITY_RE.match(description)
    if not m:
        return None
    return f"'{m.group(1).lower()} /' actions on a state aren't supported in code generation"
