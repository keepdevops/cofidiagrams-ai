"""The Rust writer, compiled and run for real."""
from __future__ import annotations

import unittest

from diagram_agent.codegen.tests.conformance import Conformance


class EmitRustTest(Conformance, unittest.TestCase):
    language = "rust"


if __name__ == "__main__":
    unittest.main()
