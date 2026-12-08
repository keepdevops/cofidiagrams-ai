// Client for the local diagram-agent bridge (diagram_agent/server.py), which asks
// a local model (the built-in agent, or matrix-safe). Plain request/response JSON
// — the bridge no longer streams. Contract:
//   POST /api/fix       {text}               -> {ok, diagram, note, error, attempts}
//   POST /api/generate  {description, type?}  -> same shape
//   POST /api/convert   {text, target?}       -> same shape + warnings
//                       (target 'lean4': PlantUML state diagram -> Lean 4 source)
//   POST /api/lean/check {source}             -> {ok, theorems, messages, seconds, timed_out}
//   GET  /api/health                          -> {ok, engine, agent, matrix_url,
//                                                 ready, models, groups, problem}
// POSTs carry `model` when one is chosen in Settings.
//
// In dev, requests are same-origin: Vite proxies /api -> :8770 (vite.config.js).
// Override with a full base (e.g. http://127.0.0.1:8770) for static hosting.

const AGENT_KEY = 'plantuml-editor.agent';

export function agentBase() {
  return (localStorage.getItem(AGENT_KEY) || '').trim().replace(/\/+$/, ''); // '' => proxied
}

export function setAgentBase(url) {
  localStorage.setItem(AGENT_KEY, (url || '').trim().replace(/\/+$/, ''));
}

const MODEL_KEY = 'plantuml-editor.model';

export function model() {
  return localStorage.getItem(MODEL_KEY) || ''; // '' => the agent's default
}

export function setModel(id) {
  if (id) localStorage.setItem(MODEL_KEY, id);
  else localStorage.removeItem(MODEL_KEY);
}

// GET /api/health -> the object above, or throws.
export async function health(signal) {
  const resp = await fetch(`${agentBase()}/api/health`, { signal });
  if (!resp.ok) throw new Error(`health HTTP ${resp.status}`);
  return resp.json();
}

// POST a JSON body and return the parsed transcript, raising on transport or
// HTTP error so the UI surfaces failures instead of stalling.
async function post(path, body, signal) {
  let resp;
  try {
    resp = await fetch(`${agentBase()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(model() ? { ...body, model: model() } : body),
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    console.error('agent fetch failed:', err);
    throw new Error(`agent unreachable: ${err.message}`);
  }
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = data.error || `agent HTTP ${resp.status}`;
    console.error('agent error:', msg);
    throw new Error(msg);
  }
  return data; // { ok, diagram, note, error, attempts }
}

export const fix = (text, signal) => post('/api/fix', { text }, signal);

export const generate = (description, type, signal) =>
  post('/api/generate', { description, type }, signal);

// POST /api/site -> { zip (base64), pages, warnings }. A state diagram as a website.
export const site = (text) => post('/api/site', { text });

// POST /api/code -> { code, filename, language, check, lean, warnings }. A state
// diagram as code, compiled and run against every case.
export const codeFromState = (source, language, signal) =>
  post('/api/code', { source, language }, signal);

// POST /api/code/draft -> { code, filename, language, checked: false, model }.
export const draftFromDiagram = (source, language, signal) =>
  post('/api/code/draft', { source, language }, signal);

// POST /api/code/check -> { ready, problem, warnings, waits_in, events, fixed }.
export const checkState = (source, signal) => post('/api/code/check', { source }, signal);

// POST /api/code/step {source, state, event, answers} -> where one step goes.
export const stepState = (body, signal) => post('/api/code/step', body, signal);

// POST /api/convert. For target 'lean4' the reply's `diagram` is Lean 4 source and
// `warnings` lists properties that don't hold; ok=false carries the reason in `error`.
export const convert = (text, target, signal) =>
  post('/api/convert', { text, target }, signal);

// POST /api/lean/check -> { ok, theorems: [{name, line, ok, message}], messages,
// seconds, timed_out }. Throws (HTTP 502) when the Lean checker isn't running.
export const checkLean = (source, signal) =>
  post('/api/lean/check', { source }, signal);

// Model + Lean checker loop on a Lean file. -> { ok, source, candidate, attempts,
// note, warnings }. Theorem statements can't change; sorry/axiom are refused.
export const fixLean = (source, signal) =>
  post('/api/lean/fix', { source }, signal);
