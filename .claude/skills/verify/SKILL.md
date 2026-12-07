---
name: verify
description: Verify a cofidiagrams (PlantUML editor) change by driving the running editor in headless Chrome — stack ports, launch commands, Playwright driving recipe and gotchas.
---

# Verifying cofidiagrams changes

## Bring the stack up (host)
- matrix-safe (LLM): `cd ~/matrix-safe && PYTHON=$HOME/matrix-safe/.venv/bin/python3 BACKEND_PORT=8765 FRONTEND_PORT=5173 ./scripts/matrix-2-launch.sh`
  (plain python3 lacks fastapi). Its own UI is :5173, API :8765.
- Editor + bridge: `OPEN_BROWSER=0 scripts/start.sh` → Vite dev :5180 (live working tree), bridge :8770.
- Lean checker for the host editor: `scripts/docker-up.sh server --lean` (publishes 127.0.0.1:8780).
- Docker editor :8088 serves the LAST BUILT image, not the working tree — use it as the
  "old build" baseline to tell regressions from pre-existing behaviour.
- Health: `curl :5180/`, `:8770/api/health`, `127.0.0.1:8780/health`, `:5173/api/agents`.

## Drive it
- Write a throwaway Playwright script inside `web-react/` (so `import 'playwright'` resolves),
  run it with `node`, delete it. `chromium.launch({ channel: 'chrome', headless: true })`.
- Tabs: `getByRole('button', { name: 'Graph', exact: true })` (Editor, Fix / Convert, Graph,
  Designer, Code, Matrix). Editors are CodeMirror: click `.cm-content:visible`, then
  `ControlOrMeta+A`, `Backspace`, `keyboard.insertText(...)`.
- Seed the editor via `localStorage['plantuml-editor.text']` + reload.
- Status line: `footer.statusbar:visible`; Fix / Convert's own: `.convert .statusbar`.
- Matrix tab: matrix-safe UI is `frameLocator('iframe.matrix-frame')`; pick agent
  `local-coder-14b.json` (the first agent, developer.json, needs a llama-server binary
  that isn't installed) and a small `#max` token count.
- Downloads (Export PNG/SVG): `newPage({ acceptDownloads: true })` + `waitForEvent('download')`.
  Check real PNG pixels by decoding the file in the page via a canvas.
- File ▸ Save As: stub `window.showSaveFilePicker` in `addInitScript` to capture written text;
  the format `<select>` and `File name` input live in `.filemenu-pop`.

## Gotchas
- The Code tab starts with a Python sample: clear it before pasting other code.
- Fix / Convert stays mounted while hidden, so loose selectors (e.g. `label:has-text("Diagram")`)
  can match its hidden bar — add `:visible`.
- Screenshots go in the session scratchpad; `scripts/.playwright-mcp/` is untracked clutter.
