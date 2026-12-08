"""One diagram per row of the design's behaviour table, plus awkward ones."""
from __future__ import annotations

SAMPLES: dict[str, str] = {
    "plain": "[*] --> A\nA --> B : go\nB --> A : back",
    "ignored": "[*] --> A\nA --> B : go\nB --> C : on\nC --> A : reset",
    "condition": "[*] --> A\nA --> B : go [ready]",
    "two_conditions": "[*] --> A\nA --> B : go [x]\nA --> C : go [y]",
    "otherwise": "[*] --> A\nA --> B : go [x]\nA --> C : go",
    "action": "[*] --> A\nA --> B : go / beep\nB --> A : back / log it",
    "auto_chain": "[*] --> A\nA --> B : go / one\nB --> C : / two\nC --> D : / three",
    "composite": ("[*] --> Idle\nstate Active {\n[*] --> Running\nRunning --> Paused : pause\n"
                  "Paused --> Running : resume\n}\nIdle --> Active : start\nActive --> Idle : stop"),
    "inner_outer": "state S {\n[*] --> X\nX --> Y : e\n}\n[*] --> S\nS --> Z : e",
    "inner_outer_conditions": "state S {\n[*] --> X\nX --> Y : e [in]\n}\n[*] --> S\nS --> Z : e [out]",
    "concurrent": ("[*] --> On\nstate On {\n[*] --> A\nA --> B : go / left\n--\n[*] --> X\n"
                   "X --> Y : go / right\n}\nOn --> Off : off"),
    "choice": "state c <<choice>>\n[*] --> A\nA --> c : go\nc --> B : [x]\nc --> C : [y]",
    "fork_join": ("[*] --> Idle\nstate f <<fork>>\nstate j <<join>>\nstate Work {\n[*] --> A1\n"
                  "A1 --> A2 : a\n--\n[*] --> B1\nB1 --> B2 : b\n}\nIdle --> f : begin\nf --> A1\n"
                  "f --> B1\nA2 --> j\nB2 --> j\nj --> Done"),
    "final": "[*] --> A\nA --> [*] : stop / bye\nA --> A : again",
    "mermaid": "stateDiagram-v2\n[*] --> A\nA --> B : go [ok] / beep",
    "lonely": "[*] --> Only",
    "auto_loop_behind_condition": "[*] --> A\nA --> B : go\nB --> C : [x]\nC --> B : [x]",
    "keywords": ("[*] --> class\nclass --> Class : if\nClass --> func : fi\nfunc --> end : if\n"
                 "end --> esac : if\nesac --> class : fi"),
}

# Every place diagram text reaches generated code. Running it must create nothing.
_NASTY = "\"q' $(touch PWNED) `touch PWNED` é\u2028x\\"
SAMPLES["hostile"] = (f"title t {_NASTY}\n"
                      f'state "{_NASTY[1:]}" as H\n'
                      f"[*] --> H\nH --> B : ev {_NASTY} [c {_NASTY.replace(']', '')}] / do {_NASTY}")
