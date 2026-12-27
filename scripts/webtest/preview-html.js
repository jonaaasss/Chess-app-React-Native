// Rewrites the preview's index.html (scripts/webtest/preview.sh): relative
// paths, the artifact's search description, and the demo data loader.
// node preview-html.js <index.html> <seed id | none>
const fs = require('fs');
const [file, seed] = process.argv.slice(2);
let html = fs.readFileSync(file, 'utf8');
html = html.replace(/(src|href)="\/(?!\/)/g, '$1="./').replace(/\.\/_expo\/static\/js\/web\/[^"]+\.js/, './app.js');
const search =
  '<meta name="claude:search" content="A working preview of the Chess Playbook app, a chess opening flashcard trainer, running in the browser. ' +
  'Browse repertoires and openings, study cards on a chessboard, and try new screens before they reach the phone. Dark navy app on a phone-sized page." />';
// The store key of src/storeFile.web.ts. Runs before the app's bundle.
const loader = `<script>
(function () {
  var SEED = ${JSON.stringify(seed)}, KEY = 'file:chess-flashcards-data.json';
  if (SEED === 'none') return;
  try {
    if (localStorage.getItem('preview.seed') === SEED && localStorage.getItem(KEY)) return;
    var x = new XMLHttpRequest();
    x.open('GET', './demo-store.json', false);
    x.send();
    if (x.status === 200 && x.responseText) {
      localStorage.setItem(KEY, x.responseText);
      localStorage.setItem('preview.seed', SEED);
    }
  } catch (e) {}
})();
</script>`;
const frame = `<style>
@media (min-width: 520px) { body { background: #02060f; } #root { max-width: 430px; margin: 0 auto; box-shadow: 0 0 0 1px rgba(255,255,255,0.08); } }
</style>`;
html = html.replace('<title>Chess Playbook</title>', `<title>Chess Playbook preview</title>\n    ${search}\n    ${frame}\n    ${loader}`);
fs.writeFileSync(file, html);
