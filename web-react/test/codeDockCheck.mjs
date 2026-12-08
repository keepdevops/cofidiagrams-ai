// Ready check and Fix.
import { button, checkText, dock, NAMED, page, pass, says, seed, stored, typeInEditor, UNNAMED } from './codeDockPage.mjs';

export default async function readyAndFix() {
  await seed('@startuml\nAlice -> Bob : hi\n@enduml');
  await page.waitForTimeout(900);
  pass(await dock.count() === 0, 'no bar on a sequence diagram');

  await seed(UNNAMED);
  await says('Not ready');
  pass(/lines 6, 9, 11, 13/.test(await checkText.innerText()), 'a refusal names every line', await checkText.innerText());
  await dock.getByRole('button', { name: 'Fix', exact: true }).click();
  await says('waits only in: MainLoop');
  pass((await stored()).includes('MainLoop --> Idle : toIdle'), 'Fix names the arrows in the editor');
  pass(await dock.getByRole('button', { name: 'Fix', exact: true }).count() === 0, 'no Fix button once ready');

  await seed('@startuml\n[*] --> P : go\nstate P {\n  A --> B : a\n}\n@enduml');
  await says('2 problems');
  const listed = await dock.innerText();
  pass(!/composite P/.test(listed), 'with a Fix, only what it will do is listed', listed);
  pass(/Fix will/.test(listed) && /\[\*\] --> A/.test(listed), 'says what Fix will do before you click', listed);
  await dock.getByRole('button', { name: 'Fix', exact: true }).click();
  await says('Ready');
  pass((await stored()).includes('[*] --> A'), 'Fix adds the inner start');

  await seed('@startuml\n[*] --> A : x\nA --> B : go\nA --> C : go\n@enduml');
  await says('2 problems');
  const both = await dock.innerText();
  pass(/line 2: a label/.test(both) && /line 4: two arrows/.test(both), 'with no Fix, every problem is listed', both);

  // A verdict for an older text is never shown.
  let first = true;
  await page.route('**/api/code/check', async (route) => {
    if (first) { first = false; await new Promise((r) => setTimeout(r, 2000)); }
    await route.continue().catch((err) => console.log('held check was dropped by the page:', err.message.split('\n')[0]));
  });
  await page.evaluate((t) => localStorage.setItem('plantuml-editor.text', t), UNNAMED);
  const asked = page.waitForRequest('**/api/code/check');
  await page.reload({ waitUntil: 'domcontentloaded' }); // not networkidle: the first check is held
  await asked;
  await page.evaluate(() => {
    window.__seen = [];
    new MutationObserver(() => window.__seen.push(document.querySelector('.dock-check')?.textContent)).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await typeInEditor(NAMED);
  await says('waits only in');
  await page.waitForTimeout(2000);
  pass(!(await page.evaluate(() => window.__seen)).some((t) => /Not ready/.test(t || '')), 'a late verdict for old text is not shown');
  await page.unroute('**/api/code/check');

  await page.route('**/api/code/check', (route) => route.abort());
  await seed(NAMED);
  await says("Can't check the diagram");
  pass(true, 'bridge unreachable: says it cannot check');
  await page.unroute('**/api/code/check');
  await typeInEditor(NAMED.replace('toIdle', 'rest'));
  await says('waits only in');
  pass(true, 'and recovers on the next edit');

  const block = (d) => `\`\`\`plantuml\n${d}\n\`\`\``;
  const other = UNNAMED.replaceAll('MainLoop', 'Hub');
  await seed(`# two\n\n${block(UNNAMED)}\n\n${block(other)}\n`);
  await says('Not ready');
  await dock.getByRole('button', { name: 'Fix', exact: true }).click();
  await says('Ready');
  const after = await stored();
  pass(after.includes('MainLoop --> Idle : toIdle') && after.includes(block(other)), 'Fix changes only the first diagram');

  const twice = `# twice\n\n${block(UNNAMED)}\n\n${block(UNNAMED)}\n`;
  await seed(twice);
  await says('Not ready');
  await dock.getByRole('button', { name: 'Fix', exact: true }).click();
  await page.locator('.editor-status', { hasText: 'more than once' }).waitFor({ timeout: 5000 });
  pass(await stored() === twice, 'the same diagram twice: says so and changes nothing');
  await seed('@startuml\n[*] --> A\nA --> B : go\nA --> C : go\n@enduml');
  await says('line 4: two arrows');
  pass(await dock.getByRole('button', { name: 'Fix', exact: true }).count() === 0, 'a clash of named arrows: the line, and no Fix');

  // No second button for it: the Code tab itself takes the Editor's diagram.
  pass(await page.getByRole('button', { name: '→ Code', exact: true }).count() === 0, 'no → Code button');
  await button('Code').click();
  await page.getByRole('button', { name: 'Diagram → code' }).waitFor();
  pass(await page.getByRole('button', { name: 'Code → diagram' }).count() === 1, 'the Code tab goes both ways');
  await button('Editor').click();
}
