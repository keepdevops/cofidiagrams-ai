// Which page leads where, written as a PlantUML state diagram. Pure, no browser.
// Run: node test/navDiagram.mjs
import assert from 'node:assert/strict';
import { navDiagram } from '../src/lib/compute/navDiagram.js';

let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log('✅ ' + name); } catch (err) { failed++; console.log('❌ ' + name + '\n   ' + err.message); }
};
const L = (href, label = '') => ({ href, label });
const draw = (pages, start = 'index.html') => navDiagram({ start, pages: new Map(Object.entries(pages)) });
const arrows = (d) => d.split('\n').filter((l) => /-->/.test(l));

await check('pages become states, links become arrows, the start page is the goal', () => {
  const d = draw({
    'index.html': [L('about.html', 'About us'), L('contact.html', 'Contact')],
    'about.html': [L('index.html', 'Home')],
    'contact.html': [],
  });
  assert.match(d, /^@startuml\n/);
  assert.match(d, /\n' lean-goal: index\n/);
  assert.match(d, /state "about\.html" as about\n/);
  assert.deepEqual(arrows(d), ['[*] --> index', 'index --> about : About_us', 'index --> contact : Contact', 'about --> index : Home']);
  assert.match(d, /' contact has no links onward/);
});

await check('relative, rooted, folder, query and anchor links resolve', () => {
  const d = draw({
    'index.html': [L('blog/', 'Blog'), L('#top', 'Top'), L('?p=2', 'Next'), L('./index.html', 'Home')],
    'blog/index.html': [L('post.html#c', 'Post')],
    'blog/post.html': [L('/', 'Home'), L('../index.html?x=1', 'Again')],
  });
  assert.deepEqual(arrows(d), ['[*] --> index', 'index --> blog_index : Blog', 'blog_index --> blog_post : Post', 'blog_post --> index : Home']);
});

await check('outside and broken links are noted, not drawn; other files are ignored', () => {
  const d = draw({ 'index.html': [L('https://x.test/a', 'Away'), L('mailto:a@b.test', 'Mail'), L('gone.html', 'Gone'), L('doc.pdf', 'PDF')] });
  assert.deepEqual(arrows(d), ['[*] --> index']);
  assert.match(d, /' outside link, not drawn: https:\/\/x\.test\/a \(on index\)/);
  assert.match(d, /' broken link: gone\.html \(on index\)/);
  assert.doesNotMatch(d, /doc\.pdf/);
});

await check('names that PlantUML would misread are made safe and unique', () => {
  const d = draw({
    'index.html': [L('note.html', '1 & 2'), L('legends.html', ''), L('a-b.html', 'x'), L('a_b.html', 'x')],
    'note.html': [], 'legends.html': [], 'a-b.html': [], 'a_b.html': [],
  });
  assert.deepEqual(arrows(d).slice(1), [
    'index --> page_note : go_1_2', 'index --> page_legends : go_page_legends',
    'index --> a_b : x', 'index --> a_b_2 : x_a_b_2',
  ]);
});

await check('more than 50 pages is refused', () => {
  const many = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [i ? `p${i}.html` : 'index.html', []]));
  assert.throws(() => draw(many), /51 pages.*50/);
});

if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
