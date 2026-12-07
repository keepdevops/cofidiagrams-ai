// `server` renderer: encode the diagram, GET `{server}/svg/{encoded}`, and
// classify the body. Returns inline SVG on success (and on PlantUML syntax
// errors, which still ship an error diagram). HTML/wrong-type is an error
// object so Preview can fail in the pane instead of probing <img>.

import { encodePlantUml } from '../lib/compute/encoder.js';
import { themePlantuml } from '../lib/compute/diagramTheme.js';
import { classifyPlantumlResponse } from '../lib/data/renderResponse.js';

export const serverRenderer = {
  name: 'server',

  // Returns { svg?, encoded, error? }. Throws on encode failure. Transport
  // and HTTP failures return error (Preview surfaces them in the pane).
  async render(text, { server, format = 'svg', fetch: fetchFn = globalThis.fetch, theme, background } = {}) {
    const themed = themePlantuml(text, theme, background);
    if (themed !== text) {
      const result = await this.render(themed, { server, format, fetch: fetchFn });
      if (!result.error) return result;
      // Render the document as written, so an error's line number is the user's.
      const plain = await this.render(text, { server, format, fetch: fetchFn });
      if (plain.error) return plain;
      // The diagram is fine, so it is the theme this renderer could not apply.
      console.error('dark theme could not be applied:', result.error.message);
      return { ...plain, themeError: result.error.message };
    }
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
