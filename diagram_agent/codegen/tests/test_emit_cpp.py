"""The Cpp writer, compiled and run for real."""
from __future__ import annotations

import unittest

from diagram_agent.codegen.tests.conformance import Conformance


class EmitCppTest(Conformance, unittest.TestCase):
    language = "cpp"


if __name__ == "__main__":
    unittest.main()
