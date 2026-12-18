// Prototype for the Summary sheet (not app code): scans an opening from the
// snapshot as the Opening map does and prints buildSummarySheet's families.
// node -r ./scripts/eval/hook.js web-build/eval-build/scripts/eval/sheet.js <case-id> [out.json]
import * as fs from 'fs';
import * as path from 'path';
import { Snapshot, installFetch } from './snapshot';
import { NodeStockfish } from './engine';
import { fetchExplorer } from '../../src/lichessExplorer';
import { engineEvaluator } from '../../src/ownMove';
import { DEFAULT_MAP_OPTIONS, scanOpening } from '../../src/openingMap';
import { startFromSans } from '../../src/openingNames';
import { annotateSheet, buildSummarySheet } from '../../src/summarySheet';
import { cloudThenPhone } from '../../src/planMaker';
import { TESTS } from './testset';

const ROOT = path.join(__dirname, '..', '..', '..', '..');

async function main() {
  const id = process.argv[2];
  const tc = TESTS.find((t) => t.id === id);
  if (!tc) throw new Error(`no case ${id}`);
  const snap = new Snapshot(path.join(ROOT, 'web-build', 'eval-snapshot'));
  installFetch(snap, false);
  const eng = new NodeStockfish(snap, false);
  const referee = engineEvaluator((f, turn, o) => eng.analyzeOnce(f, turn, o));
  const start = startFromSans(tc.startSans)!;
  const st = { pieces: start.pieces, turn: start.turn, castling: start.castling, enPassant: start.enPassant };
  const r = await scanOpening(st, tc.color, (fen) => fetchExplorer(fen, 'lichess'), new Map(), { ...DEFAULT_MAP_OPTIONS, depth: Number(process.env.DEPTH ?? DEFAULT_MAP_OPTIONS.depth) }, undefined, () => false, referee);
  const sheet = buildSummarySheet(r, tc.color);
  await annotateSheet(sheet, st, tc.color, (fen) => fetchExplorer(fen, 'lichess'), cloudThenPhone(() => eng.analyzeOnce));
  console.log(`requests ${r.requests}`);
  const lines: { w: number; m: string[] }[] = [];
  const walk = (n: typeof r.root, m: string[], w: number) => {
    if (n.children.length === 0) lines.push({ w, m });
    for (const c of n.children) walk(c.node, [...m, (n.mine ? '' : '!') + c.move.san], n.mine ? w : w * c.share);
  };
  walk(r.root, [], 1);
  if (process.argv[4]) fs.writeFileSync(process.argv[4], JSON.stringify(lines));
  for (const f of sheet.families) {
    console.log(`\n== ${f.label} (${Math.round(f.share * 100)}%) ${f.name ?? ''}`);
    for (const s of f.steps) {
      const t = s.kind === 'then' ? `then (${s.triggers.slice(0, 3).map((x) => `!${x.san} ${Math.round(x.share * 100)}%`).join(', ')})` : `If !${s.triggers[0].san}`;
      console.log(`  ${s.n}. ${t} => ${s.answer.san}${s.recapture ? ' [recapture]' : ''}  reach ${Math.round(s.reach * 100)}% played ${Math.round(s.played * 100)}%  | ${s.why ?? ''}${s.note ? ` NOTE ${s.note}` : ''}`);
    }
    for (const e of f.exceptions) console.log(`  ! at ${e.at}: If ${e.context ? `${e.context} … ` : ''}${(e.triggers ?? [e.trigger]).map((x) => `!${x}`).join('/')} => ${e.answer.san}${e.rejoins ? ' (then same)' : ''}${e.anyTime ? ' (any time)' : ''} (${Math.round(e.share * 100)}%) | ${e.why ?? ''}`);
  }
  for (const p of sheet.pieces) console.log(`  ${p.piece}${p.square}: ${p.moves.map((m) => `${m.san}${m.exception ? '*' : ''} [${m.cond} · ${m.families.map((i) => sheet.families[i].label).join(', ')}]`).join(' | ')}`);
  if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify({ id, title: tc.title, color: tc.color, start: tc.startSans, startPly: start.setupMoves.length, startPieces: start.pieces, sheet }, null, 1));
  snap.save();
  eng.stop();
}
void main();
