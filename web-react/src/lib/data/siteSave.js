// File ▸ Save As ▸ Website: the editor's state diagram as a zipped static site,
// built by the bridge (POST /api/site; no model).

import { site } from './agentClient.js';
import { leanKind } from '../compute/leanExport.js';
import { extractBlocks } from '../compute/mdBlocks.js';

// -> { bytes, pages, warnings }; throws an Error whose message is for the status bar.
export async function siteFromDiagram(text) {
  const block = extractBlocks(text)[0];
  if (!block) throw new Error('No diagram to save as a website');
  const kind = leanKind(block.code, block.lang);
  if (kind !== 'state') throw new Error(`A website needs a state diagram; this is a ${kind} diagram`);
  const reply = await site(block.code);
  if (typeof reply.zip !== 'string' || !reply.zip) throw new Error('The bridge returned no website');
  const bytes = Uint8Array.from(atob(reply.zip), (c) => c.charCodeAt(0));
  return { bytes, pages: reply.pages, warnings: Array.isArray(reply.warnings) ? reply.warnings : [] };
}
