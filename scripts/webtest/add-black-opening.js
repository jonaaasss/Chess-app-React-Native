// Adds one generated opening to Black → Main Repertoire of the preview's demo
// data and saves the store again as scripts/webtest/demo-store.json:
//   FILE=web-build/eval-runs/rules3/italian-rules.import.json NAME="Anti-Italian (Giuoco Piano)" \
//     node scripts/webtest/run.js scripts/webtest/add-black-opening.js --fresh --data scripts/webtest/demo-store.json
// An opening with the same name is replaced.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
module.exports = async (page, h) => {
  const json = fs.readFileSync(path.join(ROOT, process.env.FILE), 'utf8');
  const name = process.env.NAME;
  await h.tap('Black');
  await h.tap('Main Repertoire');
  await h.wait(800);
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
  await h.shot('demo-black');
  await h.saveStore(path.join(__dirname, 'demo-store.json'));
};
