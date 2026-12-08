// The Editor's code bar against the real bridge. Needs the app and the Lean
// checker running. Run: SMOKE_URL=http://localhost:5180/ SHOTS=dir node test/codeDock.mjs
// LEAN=off expects the checker to be stopped.
import { finish, pass } from './codeDockPage.mjs';
import readyAndFix from './codeDockCheck.mjs';
import getCode from './codeDockGet.mjs';
import reviewFindings from './codeDockReview.mjs';
import tryIt from './codeDockTry.mjs';

try {
  await readyAndFix();
  await getCode();
  await tryIt();
  await reviewFindings();
} catch (err) {
  console.error('code bar drive stopped:', err);
  pass(false, 'the drive ran to the end');
}
await finish();
