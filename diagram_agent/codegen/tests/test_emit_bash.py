"""The Bash writer, run for real with the Mac's /bin/bash (3.2)."""
from __future__ import annotations

import unittest

from diagram_agent.codegen.tests.conformance import Conformance


class EmitBashTest(Conformance, unittest.TestCase):
    language = "bash"


if __name__ == "__main__":
    unittest.main()
