// A PlantUML picture link usually carries the whole source in its address:
// …/png/<encoded>, …/svg/~1<encoded>, …/uml/~h<hex>. Nothing is fetched.

import { decodePlantuml } from './svgEmbedded.js';

const ADDRESS_RE = /\/(?:png|svg|uml|txt|utxt|eps|pdf|map)\/(~1|~h)?([A-Za-z0-9_-]{12,})(?:[?#].*)?$/;
const UNREADABLE_RE = /[\u0000-\u0008\u000e-\u001f�]/; // binary rubbish, not a diagram

const fromHex = (hex) => new TextDecoder().decode(Uint8Array.from(hex.match(/../g) || [], (h) => parseInt(h, 16)));

// -> the source, or null when the address holds none.
export async function plantumlFromUrl(url) {
  const found = ADDRESS_RE.exec(url || '');
  if (!found) return null;
  const [, prefix, payload] = found;
  try {
    const source = await decodePlantuml(payload, prefix === '~h' ? fromHex(payload) : null);
    return UNREADABLE_RE.test(source) ? null : source;
  } catch (err) {
    console.warn('link looks like a PlantUML picture but holds no source:', url, err.message);
    return null;
  }
}
