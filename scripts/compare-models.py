#!/usr/bin/env python3
"""Run the same Fix and Generate jobs with every model the bridge offers.

    scripts/compare-models.py [--url http://127.0.0.1:8770] [--models A,B]

Needs the stack running (scripts/start.sh) and the PlantUML renderer. "Passed"
means the renderer accepted the diagram, not that the diagram is a good one.
"""
from __future__ import annotations

import argparse
import json
import logging
import sys
import time
import urllib.error
import urllib.request

logger = logging.getLogger("compare-models")

# Each broken diagram needs a model: the bridge's text repairs cannot fix it.
FIXES = {
    "fix: sequence": "@startuml\nAlice -> Bob : hi\nthis is not valid ((\n@enduml",
    "fix: class": "@startuml\nclass User {\n  +name : String\nclass Order\nUser --> Order\n@enduml",
    "fix: component": "@startuml\n[Web] --> [API]\nthe API stores data in the ((\n[API] --> [DB]\n@enduml",
}
GENERATES = {
    "generate: sequence": "A user logs in through a web app that checks the password in a database",
    "generate: class": "A library with books, members and loans",
    "generate: state": "A traffic light that cycles red, yellow and green, with a fault state",
}


def post(url: str, path: str, body: dict) -> dict:
    req = urllib.request.Request(url + path, json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=1800) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:200]
        logger.error("%s -> HTTP %d: %s", path, exc.code, detail)
        return {"failure": f"HTTP {exc.code}: {detail}"}
    except (urllib.error.URLError, OSError, ValueError) as exc:
        logger.error("%s failed: %s", path, exc)
        return {"failure": str(exc)}


def job(url: str, model: str, name: str, text: str) -> tuple[bool, int, float, str]:
    kind = name.split(":")[0]
    body = {"model": model, ("text" if kind == "fix" else "description"): text}
    started = time.monotonic()
    reply = post(url, f"/api/{kind}", body)
    seconds = time.monotonic() - started
    if "failure" in reply:
        return False, 0, seconds, reply["failure"]
    calls = sum(1 for a in reply.get("attempts", []) if a.get("iteration"))
    return bool(reply.get("ok")), calls, seconds, ""


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--url", default="http://127.0.0.1:8770")
    ap.add_argument("--models", help="comma-separated ids (default: all of them)")
    args = ap.parse_args()
    try:
        with urllib.request.urlopen(args.url + "/api/health", timeout=15) as resp:
            health = json.loads(resp.read())
    except (urllib.error.URLError, OSError, ValueError) as exc:
        logger.error("no bridge at %s: %s", args.url, exc)
        return 1
    models = args.models.split(",") if args.models else health.get("models", [])
    if not models:
        logger.error("no models: %s", health.get("problem"))
        return 1

    summary = []
    print(f"{'model':42} {'job':20} {'passed':7} {'calls':>5} {'seconds':>8}")
    for model in models:
        started = time.monotonic()  # a throwaway request, so loading is not billed to a job
        post(args.url, "/api/convert", {"model": model, "text": "hello", "target": "mermaid", "format": "text"})
        warmup = time.monotonic() - started
        passed, total = 0, 0.0
        for name, text in {**FIXES, **GENERATES}.items():
            ok, calls, seconds, why = job(args.url, model, name, text)
            passed, total = passed + ok, total + seconds
            print(f"{model:42} {name:20} {'yes' if ok else 'NO':7} {calls:>5} {seconds:>8.1f} {why}", flush=True)
        summary.append((model, passed, total, warmup))

    print(f"\n{'model':42} {'passed':>6} {'job seconds':>12} {'load + 1st reply':>17}")
    for model, passed, total, warmup in sorted(summary, key=lambda s: (-s[1], s[2])):
        print(f"{model:42} {passed:>4}/6 {total:>12.1f} {warmup:>17.1f}")
    return 0


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    sys.exit(main())
