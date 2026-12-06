#!/usr/bin/env python3
"""End-to-end check of Lean export + Check with Lean through a running stack.

  docker compose --profile render-server --profile lean up -d --build
  python3 scripts/lean-smoke.py            # WEB_URL defaults to http://localhost:8088

1. The ESP32 state diagram converts to Lean and every theorem is proved (✅).
2. Without `Restarting --> Broadcasting` Lean must reject the edited file (❌) with
   a line number: the theorem is re-stated as if it still held, to prove that Lean
   (not Python) is what catches it.
3. Your own `' property:` lines are proved too (and "never" is not vacuous).
Exits non-zero on any failure, including an unreachable stack or checker.
"""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request

WEB = os.getenv("WEB_URL", "http://localhost:8088").rstrip("/")
ESP32 = """@startuml
title ESP32 camera
' lean-goal: Broadcasting
[*] --> Off
Off --> Connecting : powerOn
Connecting --> Broadcasting : wifiUp
Connecting --> Connecting : wifiTimeout
Broadcasting --> Connecting : wifiLost
Broadcasting --> Restarting : streamInterrupted
Restarting --> Broadcasting : streamRestarted
@enduml
"""
RECOVERY = "  | .restarting, .streamRestarted => some .broadcasting\n"
failures = 0


def post(path: str, body: dict) -> dict:
    req = urllib.request.Request(WEB + path, json.dumps(body).encode(), {"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as exc:
        sys.exit(f"❌ {path}: HTTP {exc.code}: {exc.read().decode('utf-8', 'replace')[:400]}")
    except OSError as exc:
        sys.exit(f"❌ {path}: stack unreachable at {WEB}: {exc}")


def check(cond: bool, msg: str) -> None:
    global failures
    print(("✅ " if cond else "❌ ") + msg)
    failures += 0 if cond else 1


conv = post("/api/convert", {"text": ESP32, "target": "lean4"})
check(conv.get("ok") is True and not conv.get("warnings"), f"ESP32 converts to Lean: {conv.get('note')}")
lean = conv.get("diagram", "")

good = post("/api/lean/check", {"source": lean})
names = {t["name"]: t["ok"] for t in good.get("theorems", [])}
check(good.get("ok") is True and len(names) == 4 and all(names.values()),
      f"Lean proves every ESP32 theorem in {good.get('seconds')}s: {names}")

check(RECOVERY in lean, "the step function has the Restarting --> Broadcasting arm")
bad = post("/api/lean/check", {"source": lean.replace(RECOVERY, "")})
failed = [t for t in bad.get("theorems", []) if t["ok"] is False]
check(bad.get("ok") is False and any(t["name"] == "recovers" for t in failed),
      "without Restarting --> Broadcasting Lean rejects: "
      + ", ".join(f"{t['name']} (line {t['line']})" for t in failed))

MINE = ESP32.replace("@enduml", "' property: from Broadcasting never Off\n"
                     "' property: Off ignores wifiLost\n@enduml")
conv = post("/api/convert", {"text": MINE, "target": "lean4"})
mine = post("/api/lean/check", {"source": conv.get("diagram", "")})
names = {t["name"]: t["ok"] for t in mine.get("theorems", [])}
check(mine.get("ok") is True and names.get("from_broadcasting_never_off") is True
      and names.get("off_ignores_wifiLost") is True, f"your properties are proved: {names}")
lean = conv.get("diagram", "")
wrong = lean.replace("  | .broadcasting, .wifiLost => some .connecting\n", "  | .broadcasting, .wifiLost => some .off\n")
bad = post("/api/lean/check", {"source": wrong})
failed = {t["name"] for t in bad.get("theorems", []) if t["ok"] is False}
check(wrong != lean and "from_broadcasting_never_off" in failed,
      f"with Broadcasting --wifiLost--> Off Lean rejects: {sorted(failed)}")

if failures:
    sys.exit(f"\n{failures} check(s) failed")
print("\n✅ Lean export + checker verified end to end")
