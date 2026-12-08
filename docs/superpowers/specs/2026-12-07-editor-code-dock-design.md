# Ready check, Try it, Get code — in the Editor

Status: waiting for approval. Replaces the screen described in
`2026-12-07-diagram-to-code-design.md`; the generator itself does not change.

## Why

People find out late that a diagram cannot become code, or that the code does not
behave as they expected (states that are left at once). Today that shows up only
after switching to the Code tab and generating. The diagram, the problem and the
fix should be on one screen, while drawing.

## Approaches

| | What | Cost |
|---|---|---|
| A | Code panel beside the diagram | code gets half the width; behaviour still only visible by reading code |
| B | Keep the Code tab, patch it | least work; still two screens and two copies of the diagram |
| **C (chosen)** | Check while drawing, try events on the diagram, get the file from the Editor | Try it is new work |

## What you see

A bar under the Editor, only when the first diagram in the text is of a type the
bar knows: for now a state diagram (PlantUML or Mermaid), later activity,
flowchart and class. For anything else it is not there.

```
▲ Not ready  line 13: MainLoop has 4 arrows with no name (lines 6, 9, 11, 13)   [Fix]

✓ Ready · the program waits only in: MainLoop
  Try   ▶ MainLoop    [toIdle] [toStreaming] [toError] [toRebooting]   ↺
        toStreaming → Streaming → MainLoop
  Code  [Python ▾] [Get code]   ✓ 29 of 29 cases · Lean confirmed   [Save] [View] [Copy]
```

### Ready check

- Runs shortly after you stop typing. It compiles and runs nothing, and does not
  need Lean.
- **One verdict:** "Ready" is the same reading the generator starts from, so a
  Ready diagram is never refused by Get code.
- A refusal shows its line and reason. **Fix** appears only when the app can fix
  it without a model (arrows with no name that leave one state for different
  places). Fix changes only those lines.
- "Waits only in …" and the generator's warnings are information. They do not
  block Ready: an arrow with no name is often meant (Booting → MainLoop).
- If the bridge does not answer: "▲ Can't check the diagram", with the reason.

### Try it

- Starts where the program starts. Each button is an event that does something in
  the current state. ↺ starts again. Editing the diagram starts again.
- The line under the buttons shows **every state passed through**, so a state
  that is left at once is visible: `toStreaming → Streaming → MainLoop`.
- Actions are listed in order. A condition is asked (yes/no) only when the step
  reaches it, as the generated program does.
- The current state is outlined in the drawing with a thick line and ▶ (not colour
  alone). The state's name is always shown as text too. If a shape cannot be
  found (Mermaid), the text is what you get.
- It uses the generator's own rules, run by the bridge. There is no second copy of
  the rules in the browser.

### Get code

- The same generation, compile-and-run check and Lean proof as today, with the
  progress bar, seconds and Stop.
- **Save** is a separate click (the browser only opens a save dialog from a
  click). It is off when the check failed.
- **View** shows the code in place of the drawing, with a way back.
- The code stays when you visit another tab. If the diagram changes, the line says
  the code is out of date and offers Get code again.

## What goes away

The **→ Code** button and the **Diagram → code** side of the Code tab. The Code
tab becomes *Code → diagram* only. They are removed only after the new bar passes
the same browser checks they pass now.

## Order of work

1. State diagrams: ready check, Fix, Get code; then remove the old screen.
2. State diagrams: Try it.
3. Activity diagrams and flowcharts: all three. Needs its own design first (what a
   step, a decision, a loop and a split mean in code).
4. Class diagrams: ready check and Get code only. Needs its own design first. The
   result is an **outline** (classes, fields, empty methods) and the bar says so:
   it can be checked to compile, not to behave.

Each step is usable on its own. This document designs steps 1 and 2.

The bar is built so a diagram type plugs into it: which type it is, its check, and
which of Try it and Get code it offers. A type with none shows no bar.

## For the builder

- Bridge: two new requests that run nothing and take no generation slot: *check*
  (verdict, warnings, events, where the program waits, the fixed text if Fix
  applies) and *step* (diagram, current state, event, answers so far → states
  passed through, actions, resting state, events there, or the condition to ask).
  Both validate their input. The diagram is sent, never code.
- `run_step` (`codegen/compute/cases.py`) must also report the states passed
  through; do not write a second walker. Its resting result stays as it is.
- The reading must keep which drawn states are active in each program state (the
  flattener knows; today it is thrown away).
- Drawing: PlantUML labels each state shape `data-qualified-name` (checked on the
  dev renderer and the bundled jar: `Work.A`, `On.CONC1.X`, aliases by alias).
  Light shapes with a stylesheet, not by editing the drawing.
- Tests: for every generator sample, *check* says Ready exactly when generation
  does not refuse; for every case from `build_cases`, *step* gives the expected
  answer.
- `App.jsx` and `server.py` are at 294 lines and `styles.css` at 438: the bar, the
  new routes and the new styles go in their own files.
- Colours from `theme.css`; never red against green.

## Not included

Changes to the generated code, more languages, diagram types other than state,
activity, flowchart and class, undo in Try it,
lighting states in Mermaid or Lean drawings, anything on the Code → diagram side.
