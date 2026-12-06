"""Mermaid input for the Lean export.

stateDiagram / stateDiagram-v2 -> PlantUML state syntax, line for line, so every
error the parser raises names the user's own Mermaid line. The two syntaxes share
`[*] --> A`, `A --> B : event`, `state "Long name" as A`, `A : description` and
notes; what PlantUML's parser rejects (composite `state X {`, `<<choice>>`,
`<<fork>>`, concurrency `--`) is rejected here too, loudly, with the line.

Mermaid-only lines become blank (never silently reinterpreted):
  `%% lean-goal: S` / `%% property: …`   -> the PlantUML `'` comment forms (kept)
  other `%%` comments, `direction LR`, `classDef …`, `class A foo`   -> dropped
  `A:::cls` style suffixes                                          -> stripped
  a bare `A` (declares a state)                                     -> `state A`
  `accTitle`/`accDescr` lines                                       -> dropped
  `title: X` front-matter (between `---` lines)                     -> `title X`

flowchart / graph -> its step labels, for the activity → state review notes.
"""
from __future__ import annotations

import re

_HEADER_RE = re.compile(r"^\s*(stateDiagram(?:-v2)?|flowchart|graph)\b", re.I)
_STATE_HEADER_RE = re.compile(r"^\s*stateDiagram(?:-v2)?\s*$", re.I)
_KEEP_COMMENT_RE = re.compile(r"^\s*%%\s*((?:lean-goal|property)\s*:.*)$", re.I)
_DROP_RE = re.compile(r"^\s*(%%|direction\s+(TB|TD|BT|LR|RL)\s*$|classDef\s|class\s|accTitle|accDescr)", re.I)
_STYLE_RE = re.compile(r":::[\w-]+")
_TITLE_RE = re.compile(r"^\s*title\s*:\s*(.+?)\s*$", re.I)
# Flowchart nodes: id[label] id(label) id([label]) id[[label]] id((label)) id>label]
# id{question} is a decision, not a step.
_NODE_RE = re.compile(r"\b[\w-]+\s*(?:\[\[|\(\[|\(\(|\[\(|\[|\(|>)\s*\"?([^\]\)\"]+?)\"?\s*(?:\]\]|\]\)|\)\)|\)\]|\]|\))")
_STOP_LABEL_RE = re.compile(r"^\s*(stop|end|done|halt|finish(ed)?|shut\s*down)\s*$", re.I)


def _body_lines(text: str) -> list[tuple[int, str]]:
    """(index, line) after any `---` front-matter block."""
    lines = text.split("\n")
    out, i = [], 0
    first = next((k for k, ln in enumerate(lines) if ln.strip()), None)
    if first is not None and lines[first].strip() == "---":
        end = next((k for k in range(first + 1, len(lines)) if lines[k].strip() == "---"), None)
        if end is not None:
            i = end + 1
    out = [(k, ln) for k, ln in enumerate(lines) if k >= i]
    return out


def mermaid_kind(text: str) -> str | None:
    """'state' | 'flowchart' | None for text that is not Mermaid."""
    for _, line in _body_lines(text or ""):
        s = line.strip()
        if not s or s.startswith("%%"):
            continue
        m = _HEADER_RE.match(s)
        if not m:
            return None
        return "state" if m.group(1).lower().startswith("state") else "flowchart"
    return None


def mermaid_state_to_plantuml(text: str) -> str:
    """A Mermaid state diagram as PlantUML state text with the same line numbers."""
    lines = text.split("\n")
    out = list(lines)
    body = dict(_body_lines(text))
    header_seen = False
    for k, line in enumerate(lines):
        if k not in body:  # front matter: keep a title, blank the rest
            t = _TITLE_RE.match(line)
            out[k] = f"title {t.group(1)}" if t else ""
            continue
        s = line.strip()
        if not header_seen and s and not s.startswith("%%"):
            if not _STATE_HEADER_RE.match(s):
                raise ValueError(f"line {k + 1}: not a Mermaid state diagram (expected stateDiagram-v2)")
            out[k], header_seen = "@startuml", True
            continue
        keep = _KEEP_COMMENT_RE.match(line)
        if keep:
            out[k] = "' " + keep.group(1).strip()
        elif _DROP_RE.match(line):
            out[k] = ""
        else:
            line = _STYLE_RE.sub("", line)
            # A bare `Name` declares a state in Mermaid; PlantUML says `state Name`.
            out[k] = re.sub(r"^(\s*)([A-Za-z_]\w*)\s*$", r"\1state \2", line)
    if not header_seen:
        raise ValueError("empty Mermaid diagram: expected a stateDiagram-v2 header")
    return "\n".join(out).rstrip("\n") + "\n@enduml\n"


def flowchart_steps(text: str) -> list[str]:
    """The step labels of a Mermaid flowchart (decisions `{…}` excluded)."""
    steps: list[str] = []
    for _, line in _body_lines(text):
        if line.strip().startswith("%%"):
            continue
        for label in _NODE_RE.findall(line):
            label = label.strip()
            if label and label not in steps:
                steps.append(label)
    return steps


def flowchart_has_stop(text: str) -> bool:
    return any(_STOP_LABEL_RE.match(s) for s in flowchart_steps(text))


def fixed_mermaid(original: str, translated: str, fixed: str) -> str:
    """Carry a suggested fix (an edit of `translated`, PlantUML) back to Mermaid:
    unchanged lines keep the user's Mermaid text; changed or added lines are
    arrows and property comments, written the Mermaid way."""
    import difflib  # only needed here

    src, puml, new = original.split("\n"), translated.split("\n"), fixed.split("\n")
    out: list[str] = []
    for op, a1, a2, b1, b2 in difflib.SequenceMatcher(a=puml, b=new, autojunk=False).get_opcodes():
        if op == "equal":
            out += [src[k] if k < len(src) else "" for k in range(a1, a2)]
            continue
        for line in new[b1:b2]:
            s = line.strip()
            if s.lower() in ("@startuml", "@enduml"):
                continue
            indent = line[: len(line) - len(line.lstrip())]
            if not indent and out:  # PlantUML fixes are flush left; match the neighbours
                prev = out[-1]
                indent = prev[: len(prev) - len(prev.lstrip())]
                line = indent + s
            out.append(indent + "%% " + s[1:].strip() if s.startswith("'") else line)
    while out and not out[-1].strip():
        out.pop()
    return "\n".join(out) + "\n"


def plantuml_state_to_mermaid(puml: str) -> str:
    """A (validated) PlantUML state diagram as Mermaid stateDiagram-v2: the shared
    syntax is kept, `'` comments become `%%`, a title becomes front matter."""
    title, body = None, []
    for line in puml.strip().split("\n"):
        s = line.strip()
        if s.lower() in ("@startuml", "@enduml"):
            continue
        t = re.match(r"^title\s+(.+)$", s, re.I)
        if t:
            title = t.group(1).strip()
        elif s.startswith("'"):
            body.append(line[: len(line) - len(line.lstrip())] + "%% " + s[1:].strip())
        else:
            body.append(line)
    head = (["---", f"title: {title}", "---"] if title else []) + ["stateDiagram-v2"]
    return "\n".join(head + body).rstrip() + "\n"
