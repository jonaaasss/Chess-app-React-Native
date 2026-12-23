// The opening evaluation (docs/DOEL_OPENINGEN.md). Run through scripts/eval/run.sh:
//   gold <store.json> <opening name> <out.json>   Jonas's opening as the gold set
//   pgn <opening.json> <out.pgn>                  an opening as a Lichess study PGN
//   generate --out <dir> [--strict] [--only <id,id>]  generate every test opening
//   score --run <dir> [--compare <dir>]            score a run (and repeatability)
// Lichess and Stockfish answers come from web-build/eval-snapshot (recorded on
// the first run; --strict uses only what is recorded).
import * as fs from 'fs';
import * as path from 'path';
import { Snapshot, installFetch } from './snapshot';
import { NodeStockfish } from './engine';
import { JONAS_RULES, TESTS } from './testset';
import { runCombo, runOpeningMap, runVariations } from './pipelines';
import { goldOpening } from './gold';
import { THRESHOLDS, scoreOpening, setMetricsEngine, type Criterion, type Scores } from './metrics';
import { cloudThenPhone } from '../../src/planMaker';
import { toImportJson } from './exporter';
import { checkPgn, toLichessPgn } from './pgn';
import type { GenOpening } from './spec';

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const SNAPSHOT = path.join(ROOT, 'web-build', 'eval-snapshot');
const GOLD = path.join(ROOT, 'scripts', 'eval', 'gold', 'italian.json');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(name);
const readJson = <T>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T;

async function generate() {
  const out = arg('--out');
  if (!out) throw new Error('generate needs --out <dir>');
  const strict = has('--strict');
  const only = arg('--only');
  const snap = new Snapshot(SNAPSHOT);
  installFetch(snap, strict);
  const eng = new NodeStockfish(snap, strict);
  fs.mkdirSync(out, { recursive: true });
  const timing: Record<string, number> = {};
  try {
    for (const tc of TESTS) {
      if (only && !only.split(',').includes(tc.id)) continue;
      const t0 = Date.now();
      process.stderr.write(`${tc.id} …\n`);
      let o: GenOpening;
      try {
        o = tc.pipeline === 'openingMap' ? await runOpeningMap(tc, eng) : tc.pipeline === 'combo' ? await runCombo(tc, eng) : await runVariations(tc, eng);
      } catch (e) {
        o = { id: tc.id, title: tc.title, color: tc.color, pipeline: tc.pipeline, startMoves: tc.startSans, cards: [], problems: [`crashed: ${e instanceof Error ? e.stack : String(e)}`] };
      }
      timing[tc.id] = Math.round((Date.now() - t0) / 1000);
      try {
        fs.writeFileSync(path.join(out, `${tc.id}.pgn`), toLichessPgn(o));
      } catch (e) {
        o.problems.push(`no PGN: ${e instanceof Error ? e.message : String(e)}`);
      }
      fs.writeFileSync(path.join(out, `${tc.id}.json`), JSON.stringify(o, null, 1));
      fs.writeFileSync(path.join(out, `${tc.id}.import.json`), toImportJson(o));
      snap.save();
      process.stderr.write(`${tc.id}: ${o.cards.length} cards, ${timing[tc.id]} s, ${o.problems.length} problems\n`);
    }
  } finally {
    eng.stop();
    snap.save();
  }
  fs.writeFileSync(path.join(out, 'run.json'), JSON.stringify({ strict, misses: snap.misses, fetched: snap.fetched, engineSearches: eng.searches, timing }, null, 1));
  process.stderr.write(`done: ${snap.fetched} Lichess answers fetched, ${eng.searches} Stockfish searches, ${snap.misses} missing in the snapshot\n`);
}

const fmt = (x: number | null) => (x === null ? '–' : x.toFixed(2));
const mark = (c: Criterion) => (c.pass === null ? '' : c.pass ? ' ✓' : ' ✗');

function table(rows: Scores[]): string {
  const head = '| Opening | a Technical | b Content | c Source | d Like Jonas | e Usable | f Repeatable | g Covers | h Levels | Total |\n|---|---|---|---|---|---|---|---|---|---|';
  const line = (s: Scores) =>
    `| ${s.title} | ${(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const).map((k) => fmt(s[k]?.score ?? null) + (s[k] ? mark(s[k]) : '')).join(' | ')} | ${s.total.toFixed(2)} |`;
  return [head, ...rows.map(line)].join('\n');
}

function details(rows: Scores[]): string {
  const out: string[] = [];
  for (const s of rows) {
    out.push(`\n### ${s.title}`);
    for (const k of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const) {
      const c = s[k];
      if (!c) continue;
      const parts = Object.entries(c.parts)
        .map(([n, v]) => `${n} ${fmt(v)}`)
        .join(', ');
      out.push(`- ${k}: ${fmt(c.score)}${mark(c)}${parts ? ` (${parts})` : ''}`);
      for (const n of c.notes.slice(0, 8)) out.push(`  - ${n}`);
    }
  }
  return out.join('\n');
}

// At most 10 generated cards for Jonas, each with yes/no questions: per
// opening its first plan card (Summary or Variations) and its first answer
// card ("Reactions: first move", "No …"), then a Reactions line, until 10.
function jonasCards(openings: GenOpening[]): string {
  const ask = (kind: string): string[] => {
    if (kind === 'first')
      return [
        'Is every answer on this card the move you would play?',
        'Is every trigger a real threat (not a quiet developing move)?',
        'Would you keep this card as it is?'
      ];
    if (kind === 'line') return ['Is this the critical line you want to know?', 'Is it short enough to remember?', 'Would you keep this card as it is?'];
    return [
      'Are the light arrows the plan you would play here?',
      'Are the colour groups in the order you would play them?',
      'Does the text tell you something the arrows do not?',
      'Would you keep this card as it is?'
    ];
  };
  const picked: { o: GenOpening; ci: number; kind: string }[] = [];
  const kindOf = (name: string, mode: string) => (/^Reactions: first move|^Rules of thumb|^No |^Leaves your/.test(name) ? 'first' : mode === 'reactions' ? 'line' : 'plan');
  for (const want of ['plan', 'first', 'line'])
    for (const o of openings) {
      const ci = o.cards.findIndex((c) => kindOf(c.name, c.mode) === want && c.boards.length > 0);
      if (ci >= 0 && picked.length < 10) picked.push({ o, ci, kind: want });
    }
  const out = ['| # | Opening | Card | Boards | Questions (yes/no) |', '|---|---|---|---|---|'];
  picked.forEach(({ o, ci, kind }, i) => {
    const c = o.cards[ci];
    out.push(`| J${i + 1} | ${o.title} | ${c.name} | ${c.boards.length} | ${ask(kind).join('<br>')} |`);
  });
  return out.join('\n');
}

function sameJson(a: GenOpening, b: GenOpening): boolean {
  const strip = (o: GenOpening) => JSON.stringify({ ...o, problems: [] });
  return strip(a) === strip(b);
}

async function score() {
  const run = arg('--run');
  if (!run) throw new Error('score needs --run <dir>');
  const compare = arg('--compare');
  const snap = new Snapshot(SNAPSHOT);
  installFetch(snap, has('--strict'));
  // Stockfish for b14/b15, the generators' source (cloud, else Node).
  const scoreEngine = new NodeStockfish(snap, has('--strict'));
  setMetricsEngine(cloudThenPhone(() => scoreEngine.analyzeOnce));
  const gold = fs.existsSync(GOLD) ? readJson<GenOpening>(GOLD) : null;
  const rows: Scores[] = [];
  const generatedOpenings: GenOpening[] = [];
  // Jonas's Italian was made before openings had a start position: its start is the test set's.
  if (gold && !gold.startMoves.length) gold.startMoves = TESTS.find((t) => t.gold === 'italian')?.startSans ?? [];
  if (gold) rows.push(await scoreOpening(gold, gold, null));
  for (const tc of TESTS) {
    const file = path.join(run, `${tc.id}.json`);
    if (!fs.existsSync(file)) continue;
    const o = readJson<GenOpening>(file);
    generatedOpenings.push(o);
    let same: boolean | null = null;
    if (compare) {
      const other = path.join(compare, `${tc.id}.json`);
      same = fs.existsSync(other) ? sameJson(o, readJson<GenOpening>(other)) : null;
    }
    const s = await scoreOpening(o, tc.gold ? gold : null, same, tc.rules ? JONAS_RULES[tc.rules] : null);
    if (o.problems.length) s.a.notes.unshift(...o.problems.slice(0, 4).map((p) => `generator: ${p.split('\n')[0]}`));
    rows.push(s);
  }
  scoreEngine.stop();
  setMetricsEngine(null);
  snap.save();
  const engineN = Number(arg('--engine-check') ?? 0);
  let engineLine = '';
  if (engineN > 0) {
    const ec = await engineCheck(snap, engineN);
    engineLine = `Stockfish run again on ${ec.total} recorded searches: ${ec.same} identical.`;
    if (ec.same < ec.total)
      for (const r of rows) {
        if (r.f.score === null) continue;
        r.f.score = (r.f.score + ec.same / ec.total) / 2;
        r.f.pass = r.f.score >= THRESHOLDS.f;
        r.f.notes.push(engineLine);
        const crit = [r.a, r.b, r.c, r.d, r.e, r.f, r.g, r.h];
        const v = crit.map((c) => c.score).filter((x): x is number => x !== null);
        r.total = v.reduce((t, x) => t + x, 0) / v.length;
        r.allPass = crit.every((c) => c.pass !== false);
      }
  }
  const generated = rows.filter((r) => r.id !== 'italian-gold');
  const avg = generated.length ? generated.reduce((t, r) => t + r.total, 0) / generated.length : 0;
  // The same mean without h (levels, 2026-12-19), to compare with older runs.
  const withoutH = (r: Scores) => {
    const v = [r.a, r.b, r.c, r.d, r.e, r.f, r.g].map((c) => c.score).filter((x): x is number => x !== null);
    return v.length ? v.reduce((t, x) => t + x, 0) / v.length : 0;
  };
  const avgAG = generated.length ? generated.reduce((t, r) => t + withoutH(r), 0) / generated.length : 0;
  const report = [
    `# Evaluation ${path.basename(run)}`,
    '',
    table(rows),
    '',
    `Mean total of the generated openings: **${avg.toFixed(3)}** (a–g only: ${avgAG.toFixed(3)}). ${engineLine} Thresholds: ${JSON.stringify(THRESHOLDS)}`,
    details(rows),
    '',
    '## For Jonas to judge',
    '',
    jonasCards(generatedOpenings)
  ].join('\n');
  fs.writeFileSync(path.join(run, 'report.md'), report);
  fs.writeFileSync(path.join(run, 'scores.json'), JSON.stringify({ mean: avg, rows }, null, 1));
  console.log(report);
}

// Repeatability of Stockfish itself: a sample of the recorded searches run
// again live, in a new engine process; the answers must be identical.
async function engineCheck(snap: Snapshot, n: number): Promise<{ same: number; total: number; diffs: string[] }> {
  const keys = Object.keys(snap.engine).sort();
  const step = Math.max(1, Math.floor(keys.length / n));
  const sample = keys.filter((_, i) => i % step === 0).slice(0, n);
  const fresh = new NodeStockfish(new Snapshot(path.join(ROOT, 'web-build', 'eval-snapshot-recheck')), false);
  const diffs: string[] = [];
  let same = 0;
  try {
    for (const key of sample) {
      const [fen, go] = key.split('|');
      const depth = Number(/depth (\d+)/.exec(go)?.[1] ?? 12);
      const searchMoves = /searchmoves (.+)$/.exec(go)?.[1].split(' ');
      const again = await fresh.analyzeOnce(fen, fen.split(' ')[1] as 'w' | 'b', { depth, searchMoves });
      if (JSON.stringify(again) === JSON.stringify(snap.engine[key])) same += 1;
      else diffs.push(key);
    }
  } finally {
    fresh.stop();
  }
  return { same, total: sample.length, diffs };
}

// pgn <opening.json> <out.pgn>: an opening of a run as a Lichess study PGN, checked by replaying it.
function pgn() {
  const [file, out] = process.argv.slice(3);
  if (!file || !out) throw new Error('pgn <opening.json> <out.pgn>');
  const text = toLichessPgn(readJson<GenOpening>(file));
  const chk = checkPgn(text);
  fs.writeFileSync(out, text);
  console.log(`${chk.games} games; problems: ${chk.problems.join('; ') || 'none'}`);
}

function gold() {
  const [store, name, out] = process.argv.slice(3);
  if (!store || !name || !out) throw new Error('gold <store.json> <opening name> <out.json>');
  const o = goldOpening(readJson(store), name, 'italian-gold');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(o, null, 1));
  console.log(`${o.cards.length} cards, ${o.cards.reduce((t, c) => t + c.boards.length, 0)} boards; problems: ${o.problems.join('; ') || 'none'}`);
}

const cmd = process.argv[2];
(cmd === 'generate' ? generate() : cmd === 'score' ? score() : cmd === 'gold' ? Promise.resolve(gold()) : cmd === 'pgn' ? Promise.resolve(pgn()) : Promise.reject(new Error(`unknown command ${cmd}`)))
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.stack : e);
    process.exit(1);
  });
