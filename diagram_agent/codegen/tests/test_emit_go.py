"""The Go writer, compiled and run for real."""
from __future__ import annotations

import unittest

from diagram_agent.codegen.tests.conformance import Conformance


class EmitGoTest(Conformance, unittest.TestCase):
    language = "go"


if __name__ == "__main__":
    unittest.main()
