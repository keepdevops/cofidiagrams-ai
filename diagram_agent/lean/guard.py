"""Guards for model-written Lean: a fix may change proofs, never the specification.

check_candidate(original, candidate) -> (problems, notes)
  problems (the draft is rejected, never sent to Lean, and the model is told why):
    - a theorem of the original is removed, or its statement changed;
    - sorry / admit / native_decide / axiom / implemented_by / extern / unsafe
      (a "proof" that proves nothing, or trusts unchecked code).
  notes (accepted, but shown to the user as warnings):
    - a definition (def / inductive / abbrev / structure / instance) changed or was
      removed: the machine may no longer be the one the diagram describes;
    - a new theorem was added (a helper lemma, usually fine).
Statements are compared with whitespace normalised; comments are ignored when
looking for cheats, so "-- no sorry here" is not a cheat.
"""
from __future__ import annotations

import re

_DECL_RE = re.compile(
    r"^(?:@\[[^\]]*\]\s*)?(?:(?:private|protected|noncomputable|partial|unsafe)\s+)*"
    r"(def|theorem|lemma|abbrev|inductive|structure|instance|axiom|opaque)\s+([^\s:({\[]+)")
_DEFINITIONS = ("def", "abbrev", "inductive", "structure", "instance", "opaque")
_CHEATS = [("sorry", r"\bsorry\b"), ("admit", r"\badmit\b"), ("native_decide", r"\bnative_decide\b"),
           ("axiom", r"^\s*(?:@\[[^\]]*\]\s*)?axiom\b"), ("implemented_by", r"\bimplemented_by\b"),
           ("extern", r"@\[\s*extern\b"), ("unsafe", r"\bunsafe\b")]


def _norm(text: str) -> str:
    return " ".join(text.split())


def strip_comments(source: str) -> str:
    """Drop `-- …` and (nested) `/- … -/` comments, keeping line breaks."""
    out, depth, i = [], 0, 0
    while i < len(source):
        two = source[i:i + 2]
        if depth == 0 and two == "--":
            j = source.find("\n", i)
            i = len(source) if j < 0 else j
        elif two == "/-":
            depth, i = depth + 1, i + 2
        elif depth and two == "-/":
            depth, i = depth - 1, i + 2
        else:
            if depth == 0 or source[i] == "\n":
                out.append(source[i])
            i += 1
    return "".join(out)


def declarations(source: str) -> dict[str, tuple[str, str]]:
    """name -> (kind, full text) for every top-level declaration, comments removed."""
    decls: dict[str, tuple[str, str]] = {}
    current: tuple[str, str] | None = None
    lines: list[str] = []
    for line in strip_comments(source).split("\n") + [""]:
        top = bool(line[:1]) and not line[0].isspace()
        if top:
            if current:
                decls[current[1]] = (current[0], "\n".join(lines))
            m = _DECL_RE.match(line)
            current, lines = ((m.group(1), m.group(2)), [line]) if m else (None, [])
        elif current:
            lines.append(line)
    if current:
        decls[current[1]] = (current[0], "\n".join(lines))
    return decls


def _statement(text: str, name: str) -> str:
    """What a theorem claims: its signature, from after the name up to `:=`."""
    head = text.split(name, 1)[1]
    head = head.split(":=", 1)[0].strip()
    return _norm(head[1:] if head.startswith(":") else head)


def theorem_statements(source: str) -> dict[str, str]:
    return {name: _statement(text, name) for name, (kind, text) in declarations(source).items()
            if kind in ("theorem", "lemma")}


def check_candidate(original: str, candidate: str) -> tuple[list[str], list[str]]:
    problems: list[str] = []
    notes: list[str] = []
    body = strip_comments(candidate)
    for label, pattern in _CHEATS:
        if re.search(pattern, body, re.M):
            problems.append(f"uses `{label}`, which proves nothing (or trusts unchecked code); "
                            "give a real proof instead")
    before, after = theorem_statements(original), theorem_statements(candidate)
    for name, stmt in before.items():
        if name not in after:
            problems.append(f"removed theorem `{name}`; every theorem must stay")
        elif after[name] != stmt:
            problems.append(f"changed the statement of theorem `{name}` (it must stay exactly "
                            f"`{stmt}`); only its proof may change")
    notes += [f"The fix added theorem `{n}` (a helper lemma)." for n in after if n not in before]
    old_defs, new_defs = declarations(original), declarations(candidate)
    for name, (kind, text) in old_defs.items():
        if kind not in _DEFINITIONS:
            continue
        if name not in new_defs:
            notes.append(f"The fix removed definition `{name}`: check the file still means what you intended.")
        elif _norm(new_defs[name][1]) != _norm(text):
            notes.append(f"The fix changed definition `{name}`: check it still means what you "
                         "intended (for an export, that it matches the diagram).")
    return problems, notes
