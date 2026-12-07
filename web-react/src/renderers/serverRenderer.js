// `server` renderer: encode the diagram, GET `{server}/svg/{encoded}`, and
// classify the body. Returns inline SVG on success (and on PlantUML syntax
// errors, which still ship an error diagram). HTML/wrong-type is an error
// object so Preview can fail in the pane instead of probing <img>.

import { encodePlantUml } from '../lib/compute/encoder.js';
import { classifyPlantumlResponse } from '../lib/data/renderResponse.js';

export const serverRenderer = {
  name: 'server',

  // Returns { svg?, encoded, error? }. Throws on encode failure. Transport
  // and HTTP failures return error (Preview surfaces them in the pane).
  async render(text, { server, format = 'svg', fetch: fetchFn = globalThis.fetch } = {}) {
    const encoded = await encodePlantUml(text);
    const url = `${server.replace(/\/+$/, '')}/${format}/${encoded}`;
    let resp;
    try {
      resp = await fetchFn(url);
    } catch (err) {
      return { encoded, error: { message: `PlantUML fetch failed: ${err.message}` } };
    }
    const body = await resp.text();
    const classified = classifyPlantumlResponse({
      status: resp.status,
      contentType: resp.headers.get('content-type'),
      body,
      headers: resp.headers,
    });
    if (classified.kind === 'svg') {
      return { svg: classified.svg, encoded };
    }
    if (classified.kind === 'error-svg') {
      return { svg: classified.svg, encoded, error: { message: classified.message } };
    }
    return { encoded, error: { message: classified.message } };
  },
};
