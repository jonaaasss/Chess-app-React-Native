// The two generation pipelines, called exactly as the app's screens call them
// (src/screens/OpeningMapOverlay.tsx and VariationMapOverlay.tsx), with every
// proposed card / plan ticked (the screens' defaults):
// - Opening map: scanOpening → buildOpening (all cards).
// - Variations: scanPlans → the most played plans (at most 8) → per plan a
//   board with its plan from Generate plan (makePlan); by name: one card per
//   name, then the "No …" card (findDeviations).
// The screens' own glue (board texts, the order of plans) is mirrored here;
// keep it in step with VariationMapOverlay.tsx when either changes.
import { DB_LABEL, fetchExplorer, moveForSan, useAccountRatingForTests } from '../../src/lichessExplorer';
import { engineEvaluator } from '../../src/ownMove';
import { DEFAULT_MAP_OPTIONS, scanOpening } from '../../src/openingMap';
import { buildOpening, type CardSpec } from '../../src/openingBuilder';
import { closestPlan, DEFAULT_PLAN_OPTIONS, planChanges, positionShare, scanPlans, type Plan, type VarMove } from '../../src/variationMap';
import { cloudThenPhone, MAKE_PLAN_OPTIONS, makePlan, planSource, withPlanDescription, type MadePlanAnyTime } from '../../src/planMaker';
import { findDeviations } from '../../src/nameDeviations';
import { levelsOf, lineOf, movesText, shortNames, startFromSans, playLine, type NamedLine } from '../../src/openingNames';
import { shareText } from '../../src/boardShare';
import { legalMovesFrom, makeMove, type GameState } from '../../src/chessEngine';
import { toFen } from '../../src/chess';

const toFenOf = (st: GameState) => toFen(st.pieces, st.turn, st.castling, st.enPassant);
import type { OpeningStartPosition } from '../../src/types';
import type { NodeStockfish } from './engine';
import { lineMovesText, type GenArrow, type GenBoard, type GenCard, type GenOpening } from './spec';
import type { TestCase } from './testset';

const DB = 'lichess' as const;
const sourceNow = () => `Lichess explorer (${DB_LABEL[DB]})`;
const fetcher = (fen: string) => fetchExplorer(fen, DB);
const stateOf = (s: OpeningStartPosition): GameState => ({ pieces: s.pieces, turn: s.turn, castling: s.castling, enPassant: s.enPassant });
const MODE: Record<CardSpec['kind'], GenCard['mode']> = { moves: 'reactions', summary: 'summary', setup: 'plan', sheet: 'plan', drill: 'reactions', line: 'reactions', rules: 'plan', firstMove: 'plan', threats: 'plan', reaction: 'plan', variation: 'plan', middlegame: 'plan', reaction2: 'plan', piece: 'plan' };
// A main variation (level 3) is a Plan card (setup) or a Reactions card (a line).
const modeOf = (c: CardSpec) => (c.kind === 'variation' && c.boards[0]?.kind === 'reactions' ? 'reactions' : MODE[c.kind]);

export async function runOpeningMap(tc: TestCase, eng: NodeStockfish): Promise<GenOpening> {
  const start = startFromSans(tc.startSans);
  const played = playLine(tc.startSans);
  if (!start || !played) throw new Error(`${tc.id}: the start moves are not legal`);
  const referee = engineEvaluator((f, turn, o) => eng.analyzeOnce(f, turn, o));
  useAccountRatingForTests(tc.rating ? { ...tc.rating, games: 1000, at: Date.now() } : null);
  // Levels by the rules (levelRules.ts) need only the opening's start, not the scan.
  const r = tc.rating ? ({ root: { state: stateOf(start) } } as unknown as Awaited<ReturnType<typeof scanOpening>>) : await scanOpening(stateOf(start), tc.color, fetcher, new Map(), DEFAULT_MAP_OPTIONS, undefined, () => false, referee);
  let n = 0;
  const setup = start.setupMoves.map((m, i) => ({ from: m.from, to: m.to, promotion: m.promotion, san: played.sans[i] }));
  const built = await buildOpening({ result: r, yourColor: tc.color, setup, fetcher, source: sourceNow(), newId: () => `id${++n}`, engineEval: referee, engineLines: cloudThenPhone(() => eng.analyzeOnce), ...(tc.upTo ? { upTo: tc.upTo } : process.env.EVAL_UP_TO === '2' ? { upTo: '2' as const } : {}), onProgress: (t: string) => process.stderr.write(`  ${t}\n`) });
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
    mode: modeOf(c),
    fastRevision: true,
    ...(c.level ? { level: c.level } : {}),
    ...(c.summaryOf ? { summaryOf: c.summaryOf } : {}),
    boards: c.boards.map((b) =>
      b.kind === 'plan'
        ? { moves: [...played.sans, ...b.path.map((m) => m.san)], text: b.text, arrows: b.arrows.map(linkify), circles: b.circles, ...(b.rule ? { rule: b.rule } : {}), ...(b.pieceRoutes?.length ? { pieceRoutes: b.pieceRoutes } : {}), ...(b.sheet ? { sheet: b.sheet } : {}), ...(b.ghosts ? { ghosts: b.ghosts } : {}) }
        : { moves: b.fromStandard ? [] : [...played.sans, ...b.path.map((m) => m.san)], text: b.text, arrows: [], circles: [], line: lineMovesText(b.line), ...(b.sheet ? { sheet: b.sheet } : {}), ...(b.compare ? { compare: b.compare } : {}) }
    )
  }));
  return { id: tc.id, title: tc.title, color: tc.color, pipeline: tc.pipeline, startMoves: played.sans, summary: built.decisions?.length ? built.decisions.join('\n') : built.openingSummary, cards, problems: [], ...(tc.upTo ? { upTo: tc.upTo } : {}) };
}

interface Step {
  line: NamedLine | null;
  start: OpeningStartPosition;
  sans: string[];
  label: string;
}

// The position of a board or plan, for spotting the same position twice.
const posKey = (st: GameState) =>
  Object.entries(st.pieces)
    .filter(([, x]) => x)
    .map(([sq, x]) => sq + x)
    .sort()
    .join('') + st.turn;

// An "any time" reaction found by Generate plan on a board (`moves`: the
// board's moves from the standard start).
export interface AnyTimeFound {
  moves: string[];
  a: MadePlanAnyTime;
}

// skip: positions already on other cards (the combined pipeline), with the
// name to compare with instead ("the Summary"); no board is made there.
// A recorded line of a Specific line card, as every path from its start to a
// leaf (SANs from the standard start), the main line first.
export interface RecordedLine {
  name: string;
  paths: string[][];
}

export function linePaths(start: string[], text: string): string[][] {
  const toks = text.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').split(/\s+/).filter(Boolean);
  let i = 0;
  const out: string[][] = [];
  const walk = (prefix: string[]) => {
    const seq = [...prefix];
    while (i < toks.length) {
      const t = toks[i++];
      if (t === ')') break;
      if (t === '(') walk(seq.slice(0, -1));
      else seq.push(t);
    }
    out.push(seq);
  };
  walk([...start]);
  return [out[out.length - 1], ...out.slice(0, -1)];
}

export async function runVariations(
  tc: TestCase,
  eng: NodeStockfish,
  skip?: Map<string, string>,
  lines: RecordedLine[] = []
): Promise<GenOpening & { anyTime?: AnyTimeFound[] }> {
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
  const anyTime: AnyTimeFound[] = [];
  for (const step of steps) {
    const start = step.start;
    const startState = stateOf(start);
    const startPly = start.setupMoves.length;
    const opts = { ...DEFAULT_PLAN_OPTIONS, minPlan: 0.02, minWeight: Math.min(DEFAULT_PLAN_OPTIONS.minWeight, 0.02), maxRequests: 800 };
    const r = await scanPlans(startState, tc.color, start.setupMoves, fetcher, new Map(), opts, undefined, () => false, referee);
    const plans = [...r.plans].sort((a, b) => positionShare(b) - positionShare(a));
    const planState = (p: Plan): GameState => (p.end > 0 ? p.line[p.end - 1].after : startState);
    const picked: { p: Plan; i: number; skipAs: string | null }[] = [];
    let made = 0;
    for (const [k, p] of plans.entries()) {
      if (made >= 8) break;
      // Only the plans in at least 10% of the games, as the Variations screen ticks them (the most played one always).
      if (k > 0 && positionShare(p) < 0.095) continue; // 0.095: shown as 10%
      const skipAs = skip?.get(posKey(planState(p))) ?? null;
      if (!skipAs) made += 1;
      picked.push({ p, i: skipAs ? -1 : made - 1, skipAs });
    }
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
      const { p, i, skipAs } = picked[k];
      if (skipAs) continue;
      const earlier = picked.slice(0, k).map((e) => ({ p: e.p, label: e.skipAs ?? `plan ${e.i + 1}` }));
      const best = earlier.length ? earlier[closestPlan(r.pieces, p, earlier.map((x) => x.p))] : null;
      const diff = best ? planChanges(r.pieces, p, best.p, best.label, startPly, DEFAULT_PLAN_OPTIONS.planMoves) : [];
      // Inside a Specific line (the line goes on with your move here): the
      // board moves to the line's end (its last opponent move), so the plan
      // continues the line.
      const here = [...step.sans, ...p.line.slice(0, p.end).map((m) => m.san)];
      let ext: string[] = [];
      let extName = '';
      for (const l of lines) {
        const path = l.paths.find((x) => x.length > here.length + 1 && here.every((san, k) => x[k] === san));
        if (!path) continue;
        let more = path.slice(here.length);
        // End on an opponent move: the board is at your move.
        if (more.length % 2 === 1) more = more.slice(0, -1);
        if (more.length === 0) continue;
        ext = more;
        extName = l.name;
        break;
      }
      let boardState = planState(p);
      let share = positionShare(p);
      for (const san of ext) {
        const mv = moveForSan(boardState, san);
        if (!mv) throw new Error(`${tc.id}: ${san} is not legal after the plan's position`);
        if (boardState.turn !== tc.color) {
          const res = await fetcher(toFenOf(boardState));
          const games = res.moves.find((m) => m.san === san)?.games ?? 0;
          share *= games / Math.max(1, res.games);
        }
        boardState = makeMove(boardState, mv.from, mv.to, mv.promotion).next;
      }
      const extText = ext.length
        ? ext
            .map((san, k) => {
              const ply = startPly + p.end + k;
              const n = Math.floor(ply / 2) + 1;
              // 8.c4 Ba6 9.b3: no second move number right after the plan's last move.
              return ply % 2 === 0 ? `${n}.${san}` : k === 0 && p.end === 0 ? `${n}...${san}` : san;
            })
            .join(' ')
        : '';
      let text = [
        title(p, i),
        ext.length ? `${afterText(p)} ${extText}: the end of the card ${extName}, the plan goes on from there.` : `${afterText(p)}.`,
        best && diff.length ? `Your plan here, different from ${best.label}:\n${diff.join('\n')}` : '',
        alsoText(p) ? `${alsoText(p)}.` : '',
        `About ${shareText(share)} of the games from ${byName ? "this name's position" : "the opening's start position"}. Source: Lichess explorer (${DB_LABEL[DB]})`
      ]
        .filter(Boolean)
        .join('\n');
      let arrows: GenArrow[] = [];
      try {
        const res = await makePlan(boardState, tc.color, fetcher, { ...MAKE_PLAN_OPTIONS, depth: 4 }, undefined, engineLines, () => false);
        if (!res.problem) {
          arrows = res.arrows;
          text = withPlanDescription(text, res, planSource(DB_LABEL[DB], res));
          for (const a of res.anyTime ?? []) anyTime.push({ moves: [...here, ...ext], a });
        } else {
          text = `${text}\nNo plan drawn: ${res.problem}`;
          problems.push(`${step.label} plan ${i + 1}: ${res.problem}`);
        }
      } catch (e) {
        text = `${text}\nNo plan drawn: ${e instanceof Error ? e.message : String(e)}`;
        problems.push(`${step.label} plan ${i + 1}: ${String(e)}`);
      }
      boards.push({ moves: [...here, ...ext], text, arrows, circles: [] });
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
  return { id: tc.id, title: tc.title, color: tc.color, pipeline: tc.pipeline, startMoves, cards, problems, ...(byName ? { byName: true } : {}), ...(anyTime.length ? { anyTime } : {}) };
}

// Opening map's cards (Summary, Specific lines, Reaction cards, Reactions:
// first move) plus Variations' plan boards from the same start as one card
// "Key plans" right after the Summary; a plan whose position is already on a
// map card gets no board (its text compares with that card instead).
export async function runCombo(tc: TestCase, eng: NodeStockfish): Promise<GenOpening> {
  const map = await runOpeningMap(tc, eng);
  const skip = new Map<string, string>();
  // Plan-like cards only: a Rules of thumb or Reactions: first move board
  // holds one answer, not a plan (the Scotch's Mieses plan after 8.c4 lost its
  // board to "If !c4 => …").
  for (const c of map.cards.filter((x) => !/^Rules of thumb|^Reactions: first move|^Your threats/.test(x.name)))
    for (const b of c.boards) {
      const p = playLine(b.moves);
      if (!p) continue;
      const k = posKey(p.states[p.states.length - 1]);
      if (!skip.has(k)) skip.set(k, c.mode === 'summary' ? 'the Summary' : `the card ${c.name}`);
    }
  const lines: RecordedLine[] = map.cards
    .filter((c) => c.mode === 'reactions')
    .flatMap((c) => c.boards.filter((b) => b.line).map((b) => ({ name: c.name, paths: linePaths(b.moves, b.line!) })));
  const vars = await runVariations({ ...tc, names: undefined }, eng, skip, lines);
  const boards = vars.cards.flatMap((c) => c.boards);
  const cards = [...map.cards];
  const levels = cards.some((c) => c.level);
  // With levels, where your pieces go in the other variations is the
  // Opening map's level 4 ("Other variations"): no Key plans card, only the
  // any-time rules from Variations.
  if (boards.length && !levels) {
    const at = cards.findIndex((c) => c.mode === 'summary') + 1;
    cards.splice(at, 0, { name: 'Key plans', mode: 'plan', fastRevision: true, boards });
  }
  addAnyTime(cards, vars.anyTime ?? [], tc.color, levels);
  return { ...map, pipeline: tc.pipeline, cards, problems: [...map.problems, ...vars.problems] };
}

// "Any time" reactions (Generate plan on the Key plans boards): a board on
// "Rules of thumb" (red circle on the opponent's square, green arrow,
// "If !X => Y"), and an opponent threat on the Summary, linked to that board,
// when both moves can be played from the Summary's position (the opponent's
// piece on its square, your answer legal right after it).
const MAX_RULE_BOARDS = 8; // a card holds at most 8 boards (MAX_BOARDS)
function addAnyTime(cards: GenCard[], found: AnyTimeFound[], you: 'w' | 'b', levels = false) {
  if (found.length === 0) return;
  // The card of rules that hold wherever the move comes (not the steps along a line).
  let first = cards.find((c) => c.name === 'Rules of thumb');
  if (!first) {
    first = { name: 'Rules of thumb', mode: 'plan', fastRevision: true, ...(levels ? { level: '3a' as const } : {}), boards: [] };
    const at = levels ? cards.findIndex((c) => c.level === '3b' || c.level === '4' || /^Reactions: first move/.test(c.name)) : cards.findIndex((c) => /^Rules of thumb: step by step|^Reactions: first move|^Reaction: /.test(c.name));
    cards.splice(at < 0 ? cards.length : at, 0, first);
  }
  const allBoards = cards.filter((c) => /^Rules of thumb|^Reactions: first move/.test(c.name)).flatMap((c) => c.boards);
  // With levels the Summary (level 2) shows no threats: they are level 3a.
  const summary = levels ? undefined : cards.find((c) => c.mode === 'summary')?.boards[0];
  const sumPlayed = summary ? playLine(summary.moves) : null;
  const sumState = sumPlayed ? sumPlayed.states[sumPlayed.states.length - 1] : null;
  const opp = you === 'w' ? 'b' : 'w';
  const playableFrom = (st: GameState, a: MadePlanAnyTime): boolean => {
    try {
      if (st.pieces[a.trigger.from]?.[0] !== opp || st.pieces[a.answer.from]?.[0] !== you) return false;
      const base: GameState = st.turn === opp ? st : { ...st, turn: opp, enPassant: null };
      if (!legalMovesFrom(base, a.trigger.from).includes(a.trigger.to)) return false;
      const after = makeMove(base, a.trigger.from, a.trigger.to, a.trigger.promotion).next;
      return legalMovesFrom(after, a.answer.from).includes(a.answer.to);
    } catch {
      return false;
    }
  };
  const sameMove = (x: { from: string; to: string }, y: { from: string; to: string }) => x.from === y.from && x.to === y.to;
  const seen = new Set<string>();
  for (const { moves, a } of found) {
    const k = `${a.trigger.from}${a.trigger.to}>${a.answer.from}${a.answer.to}`;
    if (seen.has(k)) continue;
    seen.add(k);
    // Not next to another rule for the same opponent move (If !d4 => Bxd4
    // already there: no "If !d4 => Ba7").
    const title = `If !${a.trigger.san} => ${a.answer.san}`;
    if (allBoards.some((b) => b.text.split('\n')[0].startsWith(`If !${a.trigger.san} =>`))) continue;
    if (first.boards.length >= MAX_RULE_BOARDS) break;
    const all = [...moves, ...a.line];
    if (!playLine(all)) continue;
    const board: GenBoard = {
      moves: all,
      text: [
        title,
        `${a.reason ? `!${a.trigger.san} ${a.reason}. ` : ''}${a.answer.san} is about Stockfish's best whenever !${a.trigger.san} comes (checked at ${a.moments} moments in the lines).`,
        `Source: ${sourceNow()} and Stockfish`
      ].join('\n'),
      arrows: [{ from: a.answer.from, to: a.answer.to, color: 'green' }],
      circles: [{ square: a.trigger.to, color: 'red' }]
    };
    first.boards.push(board);
    if (!summary || !sumState || !playableFrom(sumState, a)) continue;
    const letters = new Set(summary.arrows.map((x) => x.notes?.threat).filter((x): x is string => typeof x === 'string'));
    if (summary.arrows.some((x) => typeof x.notes?.threat === 'string' && sameMove(x, a.trigger))) continue;
    const letter = 'ABCDEFGHIJ'.split('').find((l) => !letters.has(l));
    if (!letter) continue;
    summary.arrows.push(
      { from: a.trigger.from, to: a.trigger.to, color: 'purple', notes: { threat: letter }, link: first.name, linkBoard: first.boards.length },
      { from: a.answer.from, to: a.answer.to, color: 'purple', notes: { threat: letter } }
    );
  }
}
