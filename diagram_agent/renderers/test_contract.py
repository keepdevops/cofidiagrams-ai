"""Conformance spec every renderer backend must satisfy.

The correction loop is renderer-agnostic only if all validators emit the same
normalized `ValidationResult` shape. `assert_validator_contract` is that shared
spec; each backend (server now, bridge/client later) plugs into it.

Run:  python -m unittest diagram_agent.renderers.test_contract -v

The ServerValidator integration test needs a live render service, given via
RENDER_CONTRACT_SERVER, e.g.:
  RENDER_CONTRACT_SERVER=http://localhost:8088/plantuml \
    python -m unittest diagram_agent.renderers.test_contract -v

No quiet skips: without RENDER_CONTRACT_SERVER the test FAILS with these
instructions, and a set-but-unreachable server always fails. To skip on purpose
(e.g. the offline CI unit job, where scripts/test-renderers.sh runs it live
instead), set SKIP_RENDER_CONTRACT=1; a warning is printed.
"""
from __future__ import annotations

import logging
import os
import sys
import unittest
import urllib.error
import urllib.request

from diagram_agent.plantuml import ValidationResult

logger = logging.getLogger("diagram_agent.renderers.test_contract")
SKIP_CONTRACT = os.getenv("SKIP_RENDER_CONTRACT") == "1"
if SKIP_CONTRACT:
    print("WARNING: SKIP_RENDER_CONTRACT=1 — the live renderer contract is NOT being tested.",
          file=sys.stderr)

VALID = "@startuml\nAlice -> Bob : hello\n@enduml"
# A line PlantUML cannot parse as any diagram (it is lenient about many things,
# so use clearly invalid tokens rather than a near-miss).
BROKEN = "@startuml\nthis is not valid plantuml @@@\n@enduml"


def assert_validator_contract(test: unittest.TestCase, validator) -> None:
    """Assert a validator honors the normalized contract."""
    good = validator.validate(VALID)
    test.assertIsInstance(good, ValidationResult)
    test.assertTrue(good.ok, f"valid diagram should pass, got error={good.error!r}")

    bad = validator.validate(BROKEN)
    test.assertIsInstance(bad, ValidationResult)
    test.assertFalse(bad.ok, "broken diagram should fail")
    test.assertIsInstance(bad.error, str)
    test.assertTrue(bad.error, "failure must carry a non-empty message")
    if bad.error_line is not None:
        test.assertIsInstance(bad.error_line, int)

    empty = validator.validate("   ")
    test.assertFalse(empty.ok, "empty diagram should fail")


class _FakeValidator:
    """Reference implementation: proves the spec is satisfiable offline and that
    the harness itself catches contract violations."""

    def validate(self, text: str) -> ValidationResult:
        if not text or not text.strip():
            return ValidationResult(ok=False, error="empty diagram")
        if "@@@" in text:
            return ValidationResult(ok=False, error="syntax error", error_line=2)
        return ValidationResult(ok=True, status=200)


class FakeValidatorContractTest(unittest.TestCase):
    def test_contract(self) -> None:
        assert_validator_contract(self, _FakeValidator())


def _unreachable_reason(server: str) -> str | None:
    """None if the render service answers (any HTTP status), else why not."""
    try:
        urllib.request.urlopen(server.rstrip("/") + "/svg/SyfFKj2rKt3CoKnELR1Io4ZDoSa70000",
                               timeout=4)
        return None
    except urllib.error.HTTPError:
        return None  # reachable; a 4xx still means the service answered
    except OSError as exc:
        logger.error("render service %s unreachable: %s", server, exc)
        return str(exc)


@unittest.skipIf(SKIP_CONTRACT, "SKIP_RENDER_CONTRACT=1 set: live renderer contract deliberately skipped")
class ServerValidatorContractTest(unittest.TestCase):
    def test_contract(self) -> None:
        from diagram_agent.renderers.server_validator import ServerValidator

        server = os.getenv("RENDER_CONTRACT_SERVER")
        if not server:
            self.fail("RENDER_CONTRACT_SERVER is not set. Point it at a render service "
                      "(e.g. http://localhost:8088/plantuml with the Docker stack up), or set "
                      "SKIP_RENDER_CONTRACT=1 to skip this test deliberately.")
        reason = _unreachable_reason(server)
        if reason:
            self.fail(f"RENDER_CONTRACT_SERVER={server} is unreachable: {reason}")

        engine = os.getenv("RENDER_CONTRACT_ENGINE", "plantuml-server")
        validator = ServerValidator(
            server=os.environ["RENDER_CONTRACT_SERVER"], engine=engine, timeout=20.0
        )
        assert_validator_contract(self, validator)


if __name__ == "__main__":
    unittest.main()
