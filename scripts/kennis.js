// Builds the knowledge pack for the Claude inside the Ontwikkeldorp game (docs/ontwikkeldorp.html).
// Output: web-build/kennis/ (index.json + a copy of each document), which Claude Code adds to the
// Ontwikkeldorp artifact with publish_files (as kennis/<file>) after every push that changes them.
// Usage: node scripts/kennis.js
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const out = path.join(root, 'web-build', 'kennis');
const DOCS = [
  ['CLAUDE.md', 'Werkafspraken', 'Hoe Claude en Jonas samenwerken: werkwijze, preview, Ontwikkeldorp, Git, updates naar de telefoon.'],
  ['STATUS.md', 'Status', 'Stand van zaken bij de laatste update (kan ouder zijn dan de recente commits).'],
  ['PROJECT_CONTEXT.md', 'Projectcontext', 'Wat de app is, de omgeving, beide apps op de telefoon, EAS Update, account en backup, sleutelbestanden, UI-afspraken.'],
  ['docs/DATAMODEL.md', 'Datamodel', 'Types, opslag, kaarten, borden, levels en de Study-schermen.'],
  ['docs/ENGINE.md', 'Engine en generatoren', 'Stockfish, de Opening map, Variations, vuistregels en de generatoren.'],
  ['docs/IMPORT_REGELS.md', 'Importregels', 'Het importformaat voor openingen en de regels voor kaarten en pijlen.'],
  ['docs/DESIGN.md', 'Ontwerp', 'Kleuren, letters, knoppen en het ontwerp van de app.'],
  ['docs/BEOORDELING.md', 'Beoordeling', 'De criteria waarop Claude elke wijziging beoordeelt (B1 tot B13).'],
  ['docs/DOEL_OPENINGEN.md', 'Doel van de openingen', 'Wat een goede gegenereerde opening is, de evaluatie en het logboek van alle rondes.'],
  ['docs/LICHESS_BRONNEN.md', 'Lichess-bronnen', 'Studies, auteurs en de explorer als bron voor openingen.'],
];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const git = (cmd) => execSync('git ' + cmd, { cwd: root, encoding: 'utf8' }).trim();
const index = { commit: git('rev-parse --short HEAD'), branch: git('rev-parse --abbrev-ref HEAD'), date: git('log -1 --format=%cI'), docs: [] };
for (const [file, title, desc] of DOCS) {
  const name = file.replace(/^docs\//, '').replace(/\.md$/, '').toLowerCase() + '.txt';
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  fs.writeFileSync(path.join(out, name), text);
  index.docs.push({ name, file, title, desc, size: text.length });
}
// the 40 most recent commits: newer than STATUS.md
fs.writeFileSync(path.join(out, 'commits.txt'), git('log -40 --date=short --format="%ad %h %s"') + '\n');
index.docs.push({ name: 'commits.txt', file: 'git log', title: 'Recente commits', desc: 'De 40 laatste wijzigingen met datum: nieuwer dan STATUS.', size: 0 });
// the source files, so it knows where things live
const src = git('ls-files src App.tsx scripts plugins').split('\n').join('\n');
fs.writeFileSync(path.join(out, 'bestanden.txt'), src + '\n');
index.docs.push({ name: 'bestanden.txt', file: 'git ls-files', title: 'Bestanden van de app', desc: 'Alle broncodebestanden (alleen de namen).', size: 0 });
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index, null, 1));
console.log('kennis: ' + index.docs.length + ' documenten, commit ' + index.commit + ' → ' + out);
