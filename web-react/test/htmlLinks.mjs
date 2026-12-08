// PlantUML source carried in a link's address. Plain Node. Run: node test/htmlLinks.mjs
import assert from 'node:assert/strict';
import { plantumlFromUrl } from '../src/lib/compute/htmlLinks.js';
import { encodePlantUml } from '../src/lib/compute/encoder.js';

let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log('✅ ' + name); } catch (err) { failed++; console.log('❌ ' + name + '\n   ' + err.message); }
};
const doc = '@startuml\nAlice -> Bob : héllo\n@enduml';
const enc = await encodePlantUml(doc);
const hex = Buffer.from(doc).toString('hex');

await check('server picture addresses, any kind, with and without ~1', async () => {
  for (const url of [`https://www.plantuml.com/plantuml/png/${enc}`, `http://127.0.0.1:8079/svg/~1${enc}?cache=no`,
    `/plantuml/uml/${enc}#x`, `https://host/plantuml/txt/~h${hex}`]) {
    assert.equal(await plantumlFromUrl(url), doc, url);
  }
});
await check('proxy ?src= addresses are not guessed; other links give null', async () => {
  for (const url of ['https://x.org/images/png/photo.png', 'https://x.org/svg/logo', 'https://x.org/page', '',
    'https://www.plantuml.com/plantuml/proxy?src=http://x/a.puml', `https://x.org/blog/${enc}`]) {
    assert.equal(await plantumlFromUrl(url), null, url);
  }
});
process.exit(failed ? 1 : 0);
