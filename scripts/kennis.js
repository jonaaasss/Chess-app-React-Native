// Builds the knowledge pack for the Claude inside the Ontwikkeldorp game (docs/ontwikkeldorp.html):
// the project documents, the recent commits and the app's source code, as plain text files.
// Output: web-build/kennis/ (index.json + one .txt per file). Claude Code adds them to the
// Ontwikkeldorp artifact with publish_files, each as kennis/<name>, after every push that changes
// them (see docs/CLAUDE_CODE_TAAK.md). Usage: node scripts/kennis.js
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const out = path.join(root, 'web-build', 'kennis');
const DOCS = [
  ['CLAUDE.md', 'Werkafspraken', 'Hoe Claude en Jonas samenwerken: werkwijze, preview, Ontwikkeldorp, Git, updates naar de telefoon.'],
  ['STATUS.md', 'Status', 'Stand van zaken bij de laatste update (kan ouder zijn dan de recente commits).'],
  ['PROJECT_CONTEXT.md', 'Projectcontext', 'Wat de app is, de omgeving, beide apps op de telefoon, EAS Update, account en backup, sleutelbestanden, UI-afspraken.'],
  ['docs/CLAUDE_CODE_TAAK.md', 'Geplande verwerking', 'Wat Claude Code doet bij elke geplande verwerking van het Ontwikkeldorp (notities, vragen, levels).'],
  ['docs/DATAMODEL.md', 'Datamodel', 'Types, opslag, kaarten, borden, levels en de Study-schermen.'],
  ['docs/ENGINE.md', 'Engine en generatoren', 'Stockfish, de Opening map, Variations, vuistregels en de generatoren.'],
  ['docs/IMPORT_REGELS.md', 'Importregels', 'Het importformaat voor openingen en de regels voor kaarten en pijlen.'],
  ['docs/DESIGN.md', 'Ontwerp', 'Kleuren, letters, knoppen en het ontwerp van de app.'],
  ['docs/BEOORDELING.md', 'Beoordeling', 'De criteria waarop Claude elke wijziging beoordeelt.'],
  ['docs/DOEL_OPENINGEN.md', 'Doel van de openingen', 'Wat een goede gegenereerde opening is, de evaluatie en het logboek van alle rondes.'],
  ['docs/LICHESS_BRONNEN.md', 'Lichess-bronnen', 'Studies, auteurs en de explorer als bron voor openingen.'],
];
// source code: served as .txt (a .ts file would be served as video)
const CODE = ['src', 'App.tsx', 'plugins', 'scripts', 'package.json', 'app.json', 'metro.config.js', '.github/workflows', 'docs/ontwikkeldorp.html', 'docs/level2-regels.html'];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const git = (cmd) => execSync('git ' + cmd, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
const index = { commit: git('rev-parse --short HEAD'), branch: git('rev-parse --abbrev-ref HEAD'), date: git('log -1 --format=%cI'), docs: [], code: [] };
for (const [file, title, desc] of DOCS) {
  const name = file.replace(/^docs\//, '').replace(/\.md$/, '').toLowerCase() + '.txt';
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  fs.writeFileSync(path.join(out, name), text);
  index.docs.push({ name, file, title, desc, size: text.length });
}
const commits = git('log -40 --date=short --format="%ad %h %s"') + '\n';
fs.writeFileSync(path.join(out, 'commits.txt'), commits);
index.docs.push({ name: 'commits.txt', file: 'git log', title: 'Recente commits', desc: 'De 40 laatste wijzigingen met datum: nieuwer dan STATUS.', size: commits.length });
for (const file of git('ls-files ' + CODE.join(' ')).split('\n').filter(Boolean)) {
  const name = 'code/' + file + '.txt';
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  fs.mkdirSync(path.dirname(path.join(out, name)), { recursive: true });
  fs.writeFileSync(path.join(out, name), text);
  index.code.push({ name, file, size: text.length });
}
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(index));
const total = [...index.docs, ...index.code].reduce((s, d) => s + d.size, 0);
console.log('kennis: ' + index.docs.length + ' documenten, ' + index.code.length + ' codebestanden, ' + Math.round(total / 1024) + ' KB, commit ' + index.commit + ' -> ' + out);
