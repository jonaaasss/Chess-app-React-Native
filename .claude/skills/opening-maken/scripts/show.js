// Prints a generated opening (eval format) card by card: each board's last
// moves, its arrows (colour, threat, link, hidden reaction) and its text.
//   node .claude/skills/opening-maken/scripts/show.js web-build/eval-runs/r33/scotch-nf6-combo.json [card name prefix]
const fs = require('fs');
const o = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const want = process.argv[3];
for (const c of o.cards) {
  if (want && !c.name.startsWith(want)) continue;
  console.log(`== ${c.name} (${c.mode}, ${c.boards.length} boards)`);
  c.boards.forEach((b, i) => {
    console.log(`  [${i + 1}] ${b.moves.slice(-6).join(' ')}  (${b.moves.length} plies)`);
    for (const a of b.arrows) {
      const n = a.notes || {};
      const extra = [n.threat ? `threat ${n.threat}` : '', a.link ? `link ${a.link}${a.linkBoard ? '#' + a.linkBoard : ''}` : '', a.belongsTo ? `of ${a.belongsTo}` : ''].filter(Boolean).join(', ');
      console.log(`      ${a.from}-${a.to} ${a.color}${extra ? ' (' + extra + ')' : ''}`);
    }
    for (const ci of b.circles || []) console.log(`      circle ${ci.square} ${ci.color}`);
    console.log('      ' + b.text.split('\n').join('\n      '));
    if (b.line) console.log('      line: ' + b.line.slice(0, 200));
  });
}
