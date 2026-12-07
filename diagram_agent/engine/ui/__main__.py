"""Command line for the built-in agent: start, stop, status, preset."""
from __future__ import annotations

import logging
import os
import sys
from pathlib import Path

from diagram_agent.engine.compute.errors import EngineError
from diagram_agent.engine.compute.settings import EngineConfig, parse_config
from diagram_agent.engine.data import process
from diagram_agent.engine.data.llama_http import LlamaHttp
from diagram_agent.engine.ui import messages

logger = logging.getLogger("diagram_agent.engine.ui")


def _run(args: list[str], cfg: EngineConfig) -> int:
    if args == ["start"]:
        pid = process.start(cfg)
        print((messages.STARTED if pid else messages.ALREADY).format(port=cfg.port, pid=pid))
    elif args == ["stop"]:
        stopped = process.stop(cfg)
        print((messages.STOPPED if stopped else messages.NOT_OURS).format(port=cfg.port))
    elif args == ["status"]:
        up = LlamaHttp(cfg.url).healthy()
        print((messages.UP if up else messages.DOWN).format(url=cfg.url))
        return 0 if up else 1
    elif len(args) == 3 and args[:2] == ["preset", "--out"]:
        count = process.write_model_list(cfg, args[2])
        print(messages.LISTED.format(count=count, path=args[2]))
    else:
        print(messages.USAGE, file=sys.stderr)
        return 2
    return 0


def main(args: list[str]) -> int:
    # Warnings only: a failure is reported as one plain sentence below.
    logging.basicConfig(level=logging.WARNING, format="%(levelname)s %(name)s: %(message)s")
    root = str(Path(__file__).resolve().parents[3])
    try:
        return _run(args, parse_config(os.environ, root, os.path.expanduser("~")))
    except (EngineError, OSError) as exc:
        logger.debug("command failed", exc_info=exc)
        print(str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
