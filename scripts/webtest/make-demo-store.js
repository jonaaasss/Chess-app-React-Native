// The preview's demo data (scripts/webtest/preview.sh): imports the five
// generated White openings of an eval run into White → Main Repertoire and
// saves the store as scripts/webtest/demo-store.json. One opening per run:
//   for i in 0 1 2 3 4; do F=; [ $i = 0 ] && F=--fresh
//     I=$i node scripts/webtest/run.js scripts/webtest/make-demo-store.js $F; done
// RUN = the eval run's folder (default web-build/eval-runs/v2). Since
// 2026-12-31 the openings with levels v2 (levels 1 to 4).
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const RUN = path.join(ROOT, process.env.RUN || 'web-build/eval-runs/v2') + '/';
const OPENINGS = [
  ['tarrasch-v2', 'French: Tarrasch (3.Nd2)'],
  ['vienna-v2', 'Vienna Game'],
  ['vienna-gambit-v2', 'Vienna Gambit'],
  ['scandi-v2', 'Anti-Scandinavian'],
  ['maroczy-v2', 'Sicilian: Maróczy Bind'],
];
module.exports = async (page, h) => {
  await h.tap('White');
  const t = await h.text();
  if (t.includes('Main Repertoire')) await h.tap('Main Repertoire');
  else await h.tap('Example Repertoire', { exact: false });
  for (const [file, name] of OPENINGS.slice(Number(process.env.I), Number(process.env.I) + 1)) {
    const json = fs.readFileSync(RUN + file + '.import.json', 'utf8');
    await h.tap('Add opening', { exact: false });
    await page.locator('input').first().fill(name);
    await h.tap('Save');
    await h.tap('Import PGN');
    await h.wait(800);
    await page.locator('textarea').first().fill(json);
    await h.wait(400);
    await h.tap('Import');
    await h.wait(1500);
    await h.tap('Create');
    await h.wait(1500);
    console.log('imported', name);
    await h.wait(800);
    // Back to the openings list via the breadcrumb.
    try { await h.tap('Main Repertoire', { timeout: 1500 }); } catch {}
    await h.wait(800);
  }
  await h.shot('demo-openings');
  console.log((await h.text()).slice(0, 800));
  await h.saveStore(path.join(__dirname, 'demo-store.json'));
};
