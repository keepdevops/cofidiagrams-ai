"""scripts/test-renderers.sh must put a running stack back with every compose file
it was started with. A stand-in `docker` records the calls; nothing real runs."""
from __future__ import annotations

import os
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "test-renderers.sh"

# The frontend came up from the base file; lean was added later with lean-host.
FAKE_DOCKER = """#!/usr/bin/env bash
case "$*" in
  "compose ps -q --status running") printf 'front\\nlean\\n' ;;
  "compose ps --status running --format {{.Service}}") printf 'frontend\\nlean\\nrender\\n' ;;
  "inspect front "*) echo /repo/docker-compose.yml ;;
  "inspect lean "*) echo /repo/docker-compose.yml,/repo/docker-compose.lean-host.yml ;;
  *) echo "$*" >> "$CALLS" ;;
esac
"""


@unittest.skipUnless(SCRIPT.exists(), "the scripts are not part of this install")
class RestoreTest(unittest.TestCase):
    def test_every_containers_compose_files_are_restored_once_each(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            for name, body in (("docker", FAKE_DOCKER), ("curl", "#!/bin/sh\necho 200\n")):
                (Path(tmp) / name).write_text(body)
                (Path(tmp) / name).chmod(0o755)
            calls = Path(tmp) / "calls"
            env = {**os.environ, "PATH": f"{tmp}:{os.environ['PATH']}", "CALLS": str(calls),
                   "PYTHON": "true", "TMPDIR": tmp}
            run = subprocess.run(["bash", str(SCRIPT), "server"], env=env, capture_output=True,
                                 text=True, timeout=60, check=False)
            restore = calls.read_text().strip().splitlines()[-1]
        self.assertEqual(
            restore,
            "compose -f /repo/docker-compose.yml -f /repo/docker-compose.lean-host.yml"
            " --profile render-server --profile lean up -d",
            run.stdout + run.stderr)


if __name__ == "__main__":
    unittest.main()
