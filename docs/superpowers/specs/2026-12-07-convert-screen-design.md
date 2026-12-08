# Fix / Convert: new screen layout

## Intent

The owner supplied a screen design (a mockup of the Lean conversion screen) and
chose to apply it to **Fix / Convert only**. Today the warnings are a stack of
yellow lines that pushes the work down, and the statechart is cramped under the
Lean column.

## Approaches

1. **Restyle Fix / Convert only** (chosen). Smaller; the Editor, with its live
   drawing, Try it and Get code, is untouched.
2. Merge Editor and Fix / Convert into one screen. Tidier, much larger rebuild.

## Scope (the owner narrowed it)

"Basically just organize the buttons in the mock; keep the other screens."

- Toolbar: Load, Save (new: saves the source), Source format, Auto; at the right
  Mode, Convert with AI ✦ and one primary Convert.
- Output head: Open .lean, Fix with AI ✦, Copy, then Check with Lean (primary).
- Warnings: one bar under the columns with Show, Fix all (names every unnamed
  PlantUML arrow; removes none) and Ignore (until converted again).
- Bottom bar: status and Export ▾ (Save .lean / Save output, Open in editor).
- Panels and the statechart stay where they were. No other screen changes.
