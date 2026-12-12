// Builds the copy page for Jonas (published as a claude.ai artifact): the
// Summary board drawn from the generated opening, its threats, the card list,
// and the PGN and import JSON with copy buttons.
//   NODE_USE_ENV_PROXY=1 node -r ./scripts/eval/hook.js .claude/skills/opening-maken/scripts/copy-page.js \
//     <opening.json> <dir with NAME.pgn + NAME.import.json> <NAME> <texts.json> <out.html>
// texts.json (Dutch, for Jonas): { "title", "h1", "alt", "cap", "note" }
//   title = browser tab, h1 = heading, alt = board description for screen
//   readers, cap = caption under the board, note = how to import.
const fs = require('fs');
const path = require('path');
const HERE = __dirname;
const B = path.resolve(HERE, '..', '..', '..', '..', 'web-build', 'eval-build');
const { playLine } = require(B + '/src/openingNames');
const [file, dir, name, textsFile, out] = process.argv.slice(2);
if (!out) {
  console.error('usage: copy-page.js <opening.json> <dir> <NAME> <texts.json> <out.html>');
  process.exit(1);
}
const o = JSON.parse(fs.readFileSync(file, 'utf8'));
const texts = JSON.parse(fs.readFileSync(textsFile, 'utf8'));
const pgn = fs.readFileSync(`${dir}/${name}.pgn`, 'utf8');
const json = fs.readFileSync(`${dir}/${name}.import.json`, 'utf8');
const summary = o.cards.find((c) => c.mode === 'summary').boards[0];
const st = playLine(summary.moves).states.at(-1);
const arrows = summary.arrows
  .filter((a) => !a.belongsTo && typeof a.notes?.threat !== 'string')
  .map((a) => ({ from: a.from, to: a.to, color: a.color, opp: st.pieces[a.from] ? st.pieces[a.from][0] !== o.color : false }));
const threats = [];
for (const a of summary.arrows) {
  const t = a.notes?.threat;
  if (typeof t !== 'string' || threats.some((x) => x.t === t)) continue;
  const link = a.link && o.cards.find((c) => c.name === a.link)?.boards[(a.linkBoard ?? 1) - 1];
  const rule = link ? link.text.split('\n')[0].replace(/^If /, '') : '';
  threats.push({ t, rule });
}
const cards = o.cards.map((c) => ({ name: c.name, boards: c.boards.length }));
const data = { flip: o.color === 'b', pieces: st.pieces, arrows, threats, cards, pgn, json, games: (pgn.match(/^\[Event /gm) || []).length };
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let html = fs.readFileSync(path.join(HERE, 'copy-template.html'), 'utf8');
for (const k of ['title', 'h1', 'alt', 'cap', 'note']) html = html.split(`{{${k.toUpperCase()}}}`).join(esc(texts[k]));
html = html
  .replace('<!--PIECES-->', () => fs.readFileSync(path.join(HERE, 'pieces.svg'), 'utf8'))
  .replace('/*DATA*/', () => JSON.stringify(data).replace(/</g, '\\u003c'));
fs.writeFileSync(out, html);
console.log('bytes', html.length, 'games', data.games, 'threats', threats.map((x) => x.t + ' ' + x.rule).join('; ') || 'none');
