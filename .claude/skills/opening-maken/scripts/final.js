// Turns a generated opening into the two files Jonas imports: <name>.pgn (a
// Lichess study) and <name>.import.json (Add opening → Import PGN), and checks
// both with the app's own code (PGN replay, parseOpeningImport).
// Needs web-build/eval-build, which every round compiles.
//   NODE_USE_ENV_PROXY=1 node -r ./scripts/eval/hook.js .claude/skills/opening-maken/scripts/final.js \
//     web-build/eval-runs/r33/scotch-nf6-combo.json "Scotch (Black)" <outdir> scotch
const fs = require('fs');
const path = require('path');
const B = path.resolve(__dirname, '..', '..', '..', '..', 'web-build', 'eval-build');
const { toLichessPgn, checkPgn } = require(B + '/scripts/eval/pgn');
const { toImportJson } = require(B + '/scripts/eval/exporter');
const { parseOpeningImport } = require(B + '/src/importOpening');
const [file, title, out, name = 'opening'] = process.argv.slice(2);
if (!file || !title || !out) {
  console.error('usage: final.js <opening.json> <title> <outdir> [name]');
  process.exit(1);
}
const o = JSON.parse(fs.readFileSync(file, 'utf8'));
o.title = title;
const pgn = toLichessPgn(o);
const json = toImportJson(o);
const chk = checkPgn(pgn);
const parsed = parseOpeningImport(json);
const hidden = parsed.ok ? parsed.value.cards.flatMap((c) => c.boards.flatMap((b) => b.arrows.filter((a) => a.belongsTo))).length : 0;
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(`${out}/${name}.pgn`, pgn);
fs.writeFileSync(`${out}/${name}.import.json`, json);
console.log(`PGN: ${chk.games} games, problems: ${chk.problems.join('; ') || 'none'}`);
console.log(`Import: ${parsed.ok ? `ok, ${parsed.value.cards.length} cards, ${parsed.boardCount} boards, ${hidden} hidden reaction arrows kept` : parsed.error}`);
console.log(`sizes: pgn ${pgn.length} chars, json ${json.length} chars`);
