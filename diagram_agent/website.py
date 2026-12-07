"""A state diagram as a clickable static site: one page per state, one link per
arrow. The diagram is read by the Lean export's own parser, so the site matches
what Lean checked. No model and no scripts."""
from __future__ import annotations

import base64
import io
import re
import zipfile
from dataclasses import dataclass
from html import escape

from diagram_agent.lean.mermaid_state import mermaid_kind, mermaid_state_to_plantuml
from diagram_agent.lean.model import FINAL, StateMachine, Transition
from diagram_agent.lean.parse_state import parse_state_diagram

# System colours only, so the pages follow light or dark mode.
STYLE = """:root { color-scheme: light dark; --space: 1rem; }
body { font-family: system-ui, sans-serif; max-width: 40rem; margin: 0 auto; padding: var(--space); }
li { margin: var(--space) 0; }
small { opacity: 0.7; }
"""

_PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<h1>{heading}</h1>
{body}
</body>
</html>
"""


@dataclass(frozen=True)
class Site:
    files: dict[str, str]
    warnings: list[str]


def _file_names(m: StateMachine) -> dict[str, str]:
    """The start state is index.html; no two states may share a file."""
    names = {m.initial: "index.html"}
    taken = {"index"}
    for state in m.states:
        if state in names:
            continue
        base = re.sub(r"[^\w-]+", "_", state.lower()).strip("_") or "page"
        stem, n = base, 2
        while stem in taken:
            stem, n = f"{base}_{n}", n + 1
        taken.add(stem)
        names[state] = f"{stem}.html"
    return names


def _event_text(t: Transition) -> str:
    return "" if t.event == "tau" else t.event.replace("_", " ")


def _item(t: Transition, m: StateMachine, names: dict[str, str]) -> str:
    text = _event_text(t)
    if t.dst == FINAL:
        item = escape(f"End: {text}" if text else "End")
    else:
        label = text or f"Go to {m.labels.get(t.dst, t.dst)}"
        item = f'<a href="{names[t.dst]}">{escape(label)}</a>'
    if t.guard:  # shown, not enforced: a static page cannot test it
        item += f" <small>if {escape(t.guard)}</small>"
    return f"<li>{item}</li>"


def build_site(text: str) -> Site:
    """Raises ValueError (UnsupportedDiagram) with the line when it isn't a state diagram."""
    kind = mermaid_kind(text)
    if kind == "flowchart":
        raise ValueError("this is a flowchart: a website needs a state diagram")
    m = parse_state_diagram(mermaid_state_to_plantuml(text) if kind == "state" else text)
    names = _file_names(m)
    files = {"style.css": STYLE}
    for state in m.states:
        heading = m.labels.get(state, state)
        items = [_item(t, m, names) for t in m.transitions if t.src == state]
        body = "<ul>\n" + "\n".join(items) + "\n</ul>" if items else "<p>Nowhere to go from here.</p>"
        title = f"{heading} · {m.title}" if m.title else heading
        files[names[state]] = _PAGE.format(title=escape(title), heading=escape(heading), body=body)
    return Site(files, list(m.warnings))


def site_payload(text: str) -> dict:
    """The /api/site reply: the site zipped, base64 encoded."""
    site = build_site(text)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, content in site.files.items():
            archive.writestr(name, content)
    return {"zip": base64.b64encode(buffer.getvalue()).decode("ascii"),
            "pages": len(site.files) - 1, "warnings": site.warnings}
