# Code from a state diagram (phase 1)

Status: approved 2026-12-07.

**Amended 2026-12-07 (your decision: Lean checks the code).** Lean works out the
diagram's rules for itself and confirms the expected answers the programs are
compared against. It does not read the Python, C++, Rust, Go or Bash. See "The check".

## Intent
Turn a state diagram into code that behaves exactly as the diagram says, and show
that it was checked.

## Goals
- PlantUML and Mermaid state diagrams to Python, C++, Rust, Go and Bash.
- Written by fixed rules, with no AI model.
- Each result is compiled, run and compared with the diagram.

## Non-goals (phase 1)
Class, sequence and activity diagrams; flowcharts; Lean input; history states;
state `entry` / `exit` / `do` actions; adding compilers to Docker.

## Anti-goals (a failure even if it "works")
- Saying "checked" when nothing was compiled and run.
- Dropping or inventing an arrow, condition or action without saying so.
- Diagram text running as code of its own.

## Approaches
| | What | Trade-off |
|---|---|---|
| **A (chosen)** | the bridge writes code from the Lean export's reader | state diagrams only |
| B | write it in the browser | a second reader to keep in step; cannot run compilers |
| C | the AI model writes it | any diagram, but it can compile and still be wrong |

## What the code does
"Event" is the arrow's label; `[condition]` and `/ action` are optional.

| In the diagram | In the code |
|---|---|
| `A --> B : go` | in `A`, event `go` moves to `B` |
| event with no arrow here, or any event after the end | ignored; state unchanged |
| `[condition]` | a yes/no you supply; the words are never interpreted |
| several conditions true at once, none more specific | stops with an error |
| no condition true | state unchanged |
| conditional and plain arrow, same level and event | the plain one means "otherwise" |
| `/ action` | the action's name is reported, in diagram line order, for you to carry out |
| arrow with no event | taken by itself, at once, on arriving |
| composite, concurrent, choice, fork, join | as the Lean export flattens them (`Active_Running`) |
| inner and outer arrows on one event | the inner one wins if its condition is true or it has none |

A choice with no true branch is an error. So is a chain of automatic moves that
never settles.

**Refused, with the line number:**
- two plain arrows from one state on one event
- a state with both a plain no-event arrow and event arrows (the events could never arrive)
- a ring of plain no-event arrows
- a label, condition or action on a `[*] -->` start arrow
- an action on a fork or join arrow
- a condition on an arrow out of a fork or into a join, or an event on an arrow out
  of a join (refused by the shared reader, so Lean and Website export refuse them too)
- `[else]` or `[otherwise]`: a plain arrow is how to say that
- an event named `tau` (reserved for "no event"), two `[...]` on one arrow, or an empty `[]`
- more than 10 different conditions on one state and event
- `entry` / `exit` / `do` text on a state
- everything the reader already refuses

## What you see
The Code tab gets a direction switch. The diagram box starts with the editor's diagram.

```
[Code → diagram | Diagram → code]     Language [Rust ▾]   [Generate]
┌ Diagram ────────────┐ ┌ Rust ───────────────── Copy  Save ┐
│ [*] --> Idle        │ │ // generated from ...             │
│ Idle --> Run : go   │ │ fn step(state, event, ...)        │
└─────────────────────┘ └───────────────────────────────────┘
✓ Checked: 12 of 12 cases match the app's reading of the diagram
```

| Result | Look | Meaning |
|---|---|---|
| Checked and confirmed | blue ✓ | programs matched every case, and Lean confirmed the expected answers |
| Checked, not confirmed | yellow ▲ | programs matched; says why Lean did not confirm (checker not running, timed out) |
| Not checked | yellow ▲ | says why, for example "go is not installed here" |
| Failed | ✕ | compile error, a mismatch, or Lean disagrees; the first one is shown; no Save |

A button shows it is working while it runs.

## Generated file
One self-contained file per language with:
- `start` and `step(state, event, conditions)` returning the new state and the actions
- a small command-line program that reads events and asks each condition
- a check mode that reads cases and prints results

## The check
- Cases: the start, and every state with every event under every yes/no mix of the
  conditions that step can ask.
- The app works out the expected answers; each language is compared with them.
- Lean evaluates the same arrows under its own statement of the table above and
  confirms every expected answer. This replaces the separate interpreter.
- Without the Lean checker the programs are still compared, and the result says
  Lean did not confirm. A timeout is never a pass.
- **Limit:** it proves the program matches the app's reading of the diagram. The
  reading itself is covered by tests, not by this check.
- More than 20,000 cases: "not checked", with that reason.

## Constraints
- Only code this generator wrote is ever run. The request carries the diagram, never code.
- Names from the diagram appear only as escaped strings, never as identifiers or
  in comments. Text with control characters is refused.
- Compile and run happen in a throwaway folder with a time limit, capped output
  and a minimal environment. On the Mac this runs with your own rights, so the
  escaping above is the safety boundary.
- Mac: whatever compilers are installed. Docker: Python and Bash can be checked;
  C++, Rust and Go are "not checked".
- Bash must work on the Mac's version 3.2. The bridge stays free of Python packages.
- Files stay at 300 lines or fewer; failures are logged.

## Shape
```
diagram_agent/codegen/
  compute/  rule table from the diagram, expected answers, one writer per language
  data/     find compilers, compile and run
```
`compute/` imports nothing from `data/`, enforced by a test. New route
`/api/code` `{source, language}`, both validated.

**Changes the reader needs** (Lean and Website output must not change):
- keep actions, which are dropped today
- keep every arrow's own condition (the code is built before flattening merges them)
- mark arrows that had no event
- do not read a `/` inside `[...]` as the start of an action
- keep each arrow's nesting, so inner and outer conditional arrows can be told apart

`parse_state.py` is 259 lines, so its label handling moves to a new file.

## Done when
- Tests cover each row and each refusal above, including inner and outer arrows
  that are both conditional.
- Sample diagrams check out in all five languages on this Mac.
- A deliberately broken writer is reported as Failed.
- Lean rejects a deliberately wrong expected answer.
- Hostile text in names, titles, events, conditions and actions (quotes, `$(...)`,
  backticks, trailing backslash, U+2028, non-ASCII) produces harmless code in all
  five languages, tried with the real compilers; `\r` and NUL are refused.
- Existing Lean and Website tests still pass.
- The Code tab flow is driven in the running app.

## Left to the builder
File names, the check's line format, identifier style, time limits.
