# Navigation diagram from a web page folder

**Intent:** draw which page of a static site leads where, as a state diagram, and
check it with the existing Lean export: every page reachable, no dead ends, always
a way back to the start page.

**Behaviour:** an opened web page has a **Navigation → diagram** button. It puts a
PlantUML state diagram in the editor; the existing **Lean ✦** converts it.

- States: every `.html` file at or below the start page's folder (not
  `node_modules`), plus any page a link reaches. So an unlinked page fails
  "all reachable". Limit 50, with a clear error.
- Arrows: `<a>`/`<area>` links, form targets and meta refresh to another page; one
  arrow per pair of pages; links to the same page are not "onward".
- Not counted, listed as comments: outside sites, links to missing pages.
- Not modelled: JavaScript navigation, the Back button, jumps within a page.
- `' lean-goal:` is the start page.

**Approaches:** read the HTML directly (chosen: exact and repeatable); ask the
local model (could invent or miss links, so the proof would mean nothing); run
the page and record navigation (needs scripts, which the preview refuses).
