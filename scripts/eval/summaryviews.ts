// Scores Summary-board designs with the real evaluation (docs/DOEL_OPENINGEN.md):
// each view of a design becomes one board of the Summary card of an opening
// (the other cards unchanged), and the opening is scored by scoreOpening.
//   node -r ./scripts/eval/hook.js web-build/eval-build/scripts/eval/summaryviews.js <spec.json> <opening.json> <out.json>
// spec.json: { start: string[], iterations: [{ id, views: [{ id, text, arrows: [{ f, t, side, fam }] }] }] }
import * as fs from 'fs';
import * as path from 'path';
import { Snapshot, installFetch } from './snapshot';
import { NodeStockfish } from './engine';
import { scoreOpening, setMetricsEngine, type Scores } from './metrics';
import { cloudThenPhone } from '../../src/planMaker';
import type { ArrowColor } from '../../src/types';
import type { GenArrow, GenBoard, GenOpening } from './spec';

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const SNAPSHOT = path.join(ROOT, 'web-build', 'eval-snapshot');

interface SpecArrow { f: string; t: string; side: 'w' | 'b'; fam: string }
interface SpecView { id: string; text: string; stored?: boolean; moves?: string[]; arrows: SpecArrow[]; ghosts?: { sq: string; fam: string }[] }
interface Spec { start: string[]; iterations: { id: string; views: SpecView[] }[] }

const COLOR: Record<string, ArrowColor> = { e5: 'darkGreen', Nc3: 'darkOrange', Bd3: 'darkRed', all: 'darkBlue' };
const LIGHT_COLOR: Record<string, ArrowColor> = { e5: 'green', Nc3: 'orange', Bd3: 'red', all: 'blue' };

function board(start: string[], v: SpecView): GenBoard {
  const arrows: GenArrow[] = v.arrows.map((a) => ({ from: a.f, to: a.t, color: COLOR[a.fam] ?? 'darkBlue' }));
  const circles = (v.ghosts ?? []).map((g) => ({ square: g.sq, color: LIGHT_COLOR[g.fam] ?? 'blue' }));
  return { moves: [...start, ...(v.moves ?? [])], text: v.text, arrows, circles };
}

async function main() {
  const [specFile, openingFile, outFile] = process.argv.slice(2);
  const spec = JSON.parse(fs.readFileSync(specFile, 'utf8')) as Spec;
  const base = JSON.parse(fs.readFileSync(openingFile, 'utf8')) as GenOpening;
  const snap = new Snapshot(SNAPSHOT);
  installFetch(snap, false);
  const eng = new NodeStockfish(snap, false);
  setMetricsEngine(cloudThenPhone(() => eng.analyzeOnce));
  const out: Record<string, Scores> = {};
  out.current = await scoreOpening(base, null, true);
  for (const it of spec.iterations) {
    const o: GenOpening = JSON.parse(JSON.stringify(base));
    const sum = o.cards.find((c) => c.mode === 'summary');
    if (!sum) throw new Error('no Summary card');
    sum.boards = it.views.filter((v) => v.stored !== false).map((v) => board(spec.start, v));
    out[it.id] = await scoreOpening(o, null, true);
    process.stderr.write(`${it.id}: ${out[it.id].total.toFixed(3)}\n`);
  }
  eng.stop();
  setMetricsEngine(null);
  snap.save();
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
