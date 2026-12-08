// One language for the Editor's diagram -> { reply: { code, filename } | null,
// status: { text, kind }, canSave }. What the check was is always in the status.

import { codeFromDiagram } from './codeGen.js';
import { draftCode } from './codeDraft.js';
import { convert, checkLean } from './agentClient.js';
import { codeStatus } from '../compute/codeStatus.js';
import { classSkeleton } from '../compute/classEmit.js';
import { leanFileName } from '../compute/leanExport.js';

const done = (reply, text, kind, canSave = true) => ({ reply, status: { text, kind }, canSave });

// Compile with the Lean checker. -> { ok: true | false | null (no answer), detail }
async function compile(source, signal) {
  try {
    const reply = await checkLean(source, signal);
    if (typeof reply.ok !== 'boolean' || !Array.isArray(reply.theorems)) throw new Error('unexpected reply from the Lean checker');
    const error = (reply.messages || []).find((m) => m.severity === 'error');
    const proved = reply.theorems.filter((t) => t.ok).length;
    // Lean accepts a `sorry` in a definition with only a warning.
    const unfinished = (reply.messages || []).filter((m) => /\bsorry\b/.test(m.message || '')).length;
    return {
      ok: reply.ok && !error,
      unfinished,
      detail: reply.timed_out ? 'it ran out of time'
        : error ? `line ${error.line}: ${error.message.split('\n')[0]}`
          : reply.theorems.length ? `${proved} of ${reply.theorems.length} theorems proved` : 'it compiles',
    };
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    console.error('Lean check failed:', err);
    return { ok: null, detail: err.message };
  }
}

async function checkedLean(code, filename, signal, extra = '') {
  const lean = await compile(code, signal);
  const reply = { code, filename };
  if (lean.ok === null) return done(reply, `Not checked: ${lean.detail}`, 'warn');
  if (lean.unfinished) {
    return done(reply, `Not proved: ${lean.unfinished} declaration${lean.unfinished > 1 ? 's use' : ' uses'} sorry (${lean.detail}).`, 'warn');
  }
  if (lean.ok && /^\s*(private\s+|protected\s+)?axiom\s/m.test(code)) {
    return done(reply, `Lean accepted it, but it declares an axiom: what rests on it is assumed, not proved (${lean.detail}).`, 'warn');
  }
  if (!lean.ok) return done(reply, `Lean rejected it: ${lean.detail}`, 'error', false);
  return done(reply, `Lean checked: ${lean.detail}.${extra}`, extra ? 'warn' : 'ok');
}

async function leanState(input, signal) {
  const got = await convert(input.source, 'lean4', signal);
  if (!got.ok || !got.diagram) throw new Error(got.error || got.note || 'the diagram could not be written as Lean');
  const warnings = got.warnings?.length || 0;
  return checkedLean(got.diagram, `${leanFileName(input.source)}.lean`, signal,
    warnings ? ` ${warnings} propert${warnings > 1 ? 'ies do' : 'y does'} not hold (noted in the file).` : '');
}

async function skeleton(input, language, signal) {
  const { code, filename, count } = classSkeleton(input.source, input.format, language);
  const what = `Skeleton of ${count} types: method bodies are left to write.`;
  if (language !== 'lean') return done({ code, filename }, `${what} Not compiled here.`, 'warn');
  const lean = await compile(code, signal);
  if (lean.ok) return done({ code, filename }, `${what} Lean accepts it (bodies are sorry).`, 'warn');
  return done({ code, filename }, `${what} ${lean.ok === null ? 'Not checked' : 'Lean rejected it'}: ${lean.detail}`,
    lean.ok === null ? 'warn' : 'error', lean.ok === null);
}

async function draft(input, language, signal) {
  const reply = await draftCode(input.source, language, signal);
  return done(reply, `Unchecked draft by ${reply.model}: nothing compiled or proved it. Read it before using it.`, 'warn');
}

// Whether this can run by itself, without asking the model.
export function needsModel(input, language) {
  if (input.lean && language === 'lean') return false;
  if (input.kind === 'state') return false;
  return !(input.kind === 'class' && language !== 'bash');
}

export async function produce(input, language, signal) {
  if (input.lean && language === 'lean') return checkedLean(input.lean, 'editor.lean', signal);
  if (input.kind === 'state' && language === 'lean') return leanState(input, signal);
  if (input.kind === 'state') {
    const reply = await codeFromDiagram(input.source, language, signal);
    const status = codeStatus(reply);
    return done(reply, status.text, status.kind, status.canSave);
  }
  if (needsModel(input, language)) return draft(input, language, signal);
  return skeleton(input, language, signal);
}
