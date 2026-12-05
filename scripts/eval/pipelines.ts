// The two generation pipelines, called exactly as the app's screens call them
// (src/screens/OpeningMapOverlay.tsx and VariationMapOverlay.tsx), with every
// proposed card / plan ticked (the screens' defaults):
// - Opening map: scanOpening → buildOpening (all cards).
// - Variations: scanPlans → the most played plans (at most 8) → per plan a
//   board with its plan from Generate plan (makePlan); by name: one card per
//   name, then the "No …" card (findDeviations).
// The screens' own glue (board texts, the order of plans) is mirrored here;
// keep it in step with VariationMapOverlay.tsx when either changes.
import { DB_LABEL, fetchExplorer } from '../../src/lichessExplorer';
import { engineEvaluator } from '../../src/ownMove';
import { DEFAULT_MAP_OPTIONS, scanOpening } from '../../src/openingMap';
import { buildOpening, type CardSpec } from '../../src/openingBuilder';
import { closestPlan, DEFAULT_PLAN_OPTIONS, planChanges, positionShare, scanPlans, type Plan, type VarMove } from '../../src/variationMap';
import { cloudThenPhone, MAKE_PLAN_OPTIONS, makePlan, planSource, withPlanDescription } from '../../src/planMaker';
import { findDeviations } from '../../src/nameDeviations';
import { levelsOf, lineOf, movesText, shortNames, startFromSans, playLine, type NamedLine } from '../../src/openingNames';
import { shareText } from '../../src/boardShare';
import type { GameState } from '../../src/chessEngine';
import type { OpeningStartPosition } from '../../src/types';
import type { NodeStockfish } from './engine';
import { lineMovesText, type GenArrow, type GenCard, type GenOpening } from './spec';
import type { TestCase } from './testset';

const DB = 'lichess' as const;
const SOURCE = `Lichess explorer (${DB_LABEL[DB]})`;
const fetcher = (fen: string) => fetchExplorer(fen, DB);
const stateOf = (s: OpeningStartPosition): GameState => ({ pieces: s.pieces, turn: s.turn, castling: s.castling, enPassant: s.enPassant });
const MODE: Record<CardSpec['kind'], GenCard['mode']> = { summary: 'summary', line: 'reactions', firstMove: 'plan', reaction: 'plan' };

export async function runOpeningMap(tc: TestCase, eng: NodeStockfish): Promise<GenOpening> {
  const start = startFromSans(tc.startSans);
  const played = playLine(tc.startSans);
  if (!start || !played) throw new Error(`${tc.id}: the start moves are not legal`);
  const referee = engineEvaluator((f, turn, o) => eng.analyzeOnce(f, turn, o));
  const r = await scanOpening(stateOf(start), tc.color, fetcher, new Map(), DEFAULT_MAP_OPTIONS, undefined, () => false, referee);
  let n = 0;
  const setup = start.setupMoves.map((m, i) => ({ from: m.from, to: m.to, promotion: m.promotion, san: played.sans[i] }));
  const built = await buildOpening({ result: r, yourColor: tc.color, setup, fetcher, source: SOURCE, newId: () => `id${++n}`, engineEval: referee });
  const nameOf = new Map(built.cards.map((c) => [c.id, c]));
  const linkify = (a: GenArrow): GenArrow => {
    if (!a.notes?.linkCardId) return a;
    const { linkCardId, linkBoardId, ...rest } = a.notes;
    const card = nameOf.get(linkCardId);
    const board = card && linkBoardId ? card.boards.findIndex((b) => b.id === linkBoardId) : -1;
    return {
      from: a.from,
      to: a.to,
      color: a.color,
      ...(Object.keys(rest).length ? { notes: rest } : {}),
      ...(card ? { link: card.name } : {}),
      ...(board >= 0 ? { linkBoard: board + 1 } : {})
    };
  };
  const cards: GenCard[] = built.cards.map((c) => ({
    name: c.name,
    mode: MODE[c.kind],
    fastRevision: true,
    boards: c.boards.map((b) =>
      b.kind === 'plan'
        ? { moves: [...played.sans, ...b.path.map((m) => m.san)], text: b.text, arrows: b.arrows.map(linkify), circles: b.circles }
        : { moves: [...played.sans, ...b.path.map((m) => m.san)], text: b.text, arrows: [], circles: [], line: lineMovesText(b.line) }
    )
  }));
  return { id: tc.id, title: tc.title, color: tc.color, pipeline: tc.pipeline, startMoves: played.sans, summary: built.openingSummary, cards, problems: [] };
}

interface Step {
  line: NamedLine | null;
  start: OpeningStartPosition;
  sans: string[];
  label: string;
}

export async function runVariations(tc: TestCase, eng: NodeStockfish): Promise<GenOpening> {
  const referee = engineEvaluator((f, turn, o) => eng.analyzeOnce(f, turn, o));
  const engineLines = cloudThenPhone(() => eng.analyzeOnce);
  const problems: string[] = [];
  // As the name picker does: a level's line (lineOf), also for a level that
  // only exists through deeper names (Kan Variation, Maróczy Bind).
  const names = (tc.names ?? []).map((n) => {
    const line = lineOf(levelsOf(n));
    if (!line) throw new Error(`${tc.id}: no named line "${n}"`);
    return line;
  });
  const labels = shortNames(names);
  const steps: Step[] = names.length
    ? names.map((line, i) => ({ line, start: startFromSans(line.sans)!, sans: playLine(line.sans)!.sans, label: labels[i] }))
    : [{ line: null, start: startFromSans(tc.startSans)!, sans: playLine(tc.startSans)!.sans, label: 'Variations' }];
  const byName = names.length > 1;
  const cards: GenCard[] = [];
  for (const step of steps) {
    const start = step.start;
    const startState = stateOf(start);
    const startPly = start.setupMoves.length;
    const opts = { ...DEFAULT_PLAN_OPTIONS, minPlan: 0.02, minWeight: Math.min(DEFAULT_PLAN_OPTIONS.minWeight, 0.02), maxRequests: 800 };
    const r = await scanPlans(startState, tc.color, start.setupMoves, fetcher, new Map(), opts, undefined, () => false, referee);
    const plans = [...r.plans].sort((a, b) => positionShare(b) - positionShare(a));
    const picked = plans.slice(0, 8).map((p, i) => ({ p, i }));
    const planState = (p: Plan): GameState => (p.end > 0 ? p.line[p.end - 1].after : startState);
    const formatMoves = (moves: VarMove[], from = 0, to = moves.length) =>
      moves
        .slice(from, to)
        .map((m, k) => {
          const ply = startPly + from + k;
          const n = Math.floor(ply / 2) + 1;
          if (ply % 2 === 0) return `${n}.${m.san}`;
          return k === 0 ? `${n}...${m.san}` : m.san;
        })
        .join(' ');
    const title = (p: Plan, i: number) => `Plan ${i + 1}${p.name ? `: ${p.name}` : ''}`;
    const afterText = (p: Plan) => (p.end > 0 ? `After ${formatMoves(p.line, 0, p.end)}` : 'The start position');
    const alsoText = (p: Plan) => (p.alsoAfter.length ? `Also after ${p.alsoAfter.map((a) => formatMoves(a.moves, a.at, a.at + 1)).join(', ')}` : '');
    const boards = [];
    for (let k = 0; k < picked.length; k++) {
      const { p, i } = picked[k];
      const earlier = picked.slice(0, k).map((e) => ({ p: e.p, label: `plan ${e.i + 1}` }));
      const best = earlier.length ? earlier[closestPlan(r.pieces, p, earlier.map((x) => x.p))] : null;
      const diff = best ? planChanges(r.pieces, p, best.p, best.label, startPly, DEFAULT_PLAN_OPTIONS.planMoves) : [];
      let text = [
        title(p, i),
        `${afterText(p)}.`,
        best && diff.length ? `Your plan here, different from ${best.label}:\n${diff.join('\n')}` : '',
        alsoText(p) ? `${alsoText(p)}.` : '',
        `About ${shareText(positionShare(p))} of the games from ${byName ? "this name's position" : "the opening's start position"}. Source: Lichess explorer (${DB_LABEL[DB]})`
      ]
        .filter(Boolean)
        .join('\n');
      let arrows: GenArrow[] = [];
      try {
        const res = await makePlan(planState(p), tc.color, fetcher, { ...MAKE_PLAN_OPTIONS, depth: 4 }, undefined, engineLines, () => false);
        if (!res.problem) {
          arrows = res.arrows;
          text = withPlanDescription(text, res, planSource(DB_LABEL[DB], res));
        } else {
          text = `${text}\nNo plan drawn: ${res.problem}`;
          problems.push(`${step.label} plan ${i + 1}: ${res.problem}`);
        }
      } catch (e) {
        text = `${text}\nNo plan drawn: ${e instanceof Error ? e.message : String(e)}`;
        problems.push(`${step.label} plan ${i + 1}: ${String(e)}`);
      }
      boards.push({ moves: [...step.sans, ...p.line.slice(0, p.end).map((m) => m.san)], text, arrows, circles: [] });
    }
    if (boards.length) cards.push({ name: step.label, mode: 'plan', fastRevision: true, boards });
  }
  let startMoves = playLine(tc.startSans)!.sans;
  if (byName) {
    const base = startFromSans(tc.startSans)!;
    startMoves = playLine(tc.startSans)!.sans;
    const last = names.map((l) => l.levels[l.levels.length - 1]);
    const devTitle = last.every((l) => l === last[0]) ? `No ${last[0]}` : 'Leaves your variations';
    const devs = await findDeviations(base, steps.map((s) => ({ line: s.line!, label: s.label })), tc.color, fetcher, referee);
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    const devBoards = devs.map((d) => {
      const why = d.answer.why === 'engine' ? "Stockfish's choice" : d.answer.why === 'score' ? 'scores best' : 'most played';
      const text = [
        `${devTitle} after ${movesText(d.sans, base.setupMoves.length)}.`,
        `Play ${movesText([d.answer.san], d.moves.length)} (${why}, ${pct(d.answer.share)} of the games).`,
        d.transposes ? `It can still become ${d.transposes.name} after ${movesText(d.transposes.via, d.moves.length)} (${pct(d.transposes.share)}).` : '',
        `About ${shareText(d.share)} of the games from the opening's start position. Source: Lichess explorer (${DB_LABEL[DB]})`
      ]
        .filter(Boolean)
        .join('\n');
      const sans = [...startMoves, ...d.sans];
      return { moves: sans, text, arrows: [{ from: d.answer.from, to: d.answer.to, color: 'green' as const }], circles: [] };
    });
    if (devBoards.length) cards.push({ name: devTitle, mode: 'plan', fastRevision: true, boards: devBoards });
  }
  return { id: tc.id, title: tc.title, color: tc.color, pipeline: tc.pipeline, startMoves, cards, problems };
}
