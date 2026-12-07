# Clickable website from a state diagram

**Intent:** the reverse of "Navigation → diagram": draw a site, check it with Lean,
then get working pages that match.

**Behaviour:** File ▾ → Save As → **Website (.zip, state diagrams)**, PlantUML or
Mermaid. An export, like Lean: the document and its ⌘S format are unchanged.

- One page per state; the start state is `index.html`. Shared `style.css` using
  system colours, so it follows light or dark mode. No scripts.
- One link per arrow, named after its event (`Go to X` when unnamed). Guards are
  shown beside the link, not enforced. `--> [*]` says "End", with no link.
- Read by the Lean export's parser; composite states are flattened as for Lean.

**Round trip:** Open web page → Navigation → diagram gives the same pages and
links, except self-links, a second arrow between the same pair, and "End".

**Approaches:** build on the bridge with the Lean parser (chosen: cannot disagree
with the proof); parse again in the browser (a second parser to keep in step); ask
the local model for HTML (would not match the diagram). A `.zip` rather than
writing into a folder, so no existing `index.html` is overwritten.
