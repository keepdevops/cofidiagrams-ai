"""compute/ stays pure: no imports from data/ or ui/, no files, processes or network."""
from __future__ import annotations

import ast
import unittest
from pathlib import Path

ENGINE = Path(__file__).resolve().parents[1]
BANNED = ("diagram_agent.engine.data", "diagram_agent.engine.ui", "diagram_agent.engine.client",
          "subprocess", "urllib.request", "socket", "os", "pathlib", "http")


def _imports(path: Path):
    for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
        if isinstance(node, ast.Import):
            yield from (a.name for a in node.names)
        elif isinstance(node, ast.ImportFrom):
            if node.level:
                yield f"relative import (level {node.level}); use the full package name"
            elif node.module:
                yield from (f"{node.module}.{a.name}" for a in node.names)


def _banned(name: str) -> bool:
    return name.startswith("relative") or any(name == b or name.startswith(b + ".") for b in BANNED)


class LayersTest(unittest.TestCase):
    def test_compute_imports_nothing_outward(self) -> None:
        files = list((ENGINE / "compute").glob("*.py"))
        self.assertTrue(files)
        bad = [f"{f.name}: {n}" for f in files for n in _imports(f) if _banned(n)]
        self.assertEqual(bad, [])

    def test_package_has_exactly_these_folders(self) -> None:
        folders = {p.name for p in ENGINE.iterdir() if p.is_dir() and p.name != "__pycache__"}
        self.assertEqual(folders, {"compute", "data", "ui", "tests"})


if __name__ == "__main__":
    unittest.main()
