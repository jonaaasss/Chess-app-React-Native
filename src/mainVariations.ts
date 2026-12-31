// Levels 3 and 4 (Jonas, 2026-12-31, "Nieuwe indeling van de levels",
// docs/levels-voorstel.html):
// 3 "Main variations": every first opponent move after the opening's moves
//   with at least 10% of the games (the explorer at your rating). Each is
//   - a SETUP variation: your pieces and pawns almost always go to the same
//     squares. One Plan card: your moves in order (turn colours, numbered)
//     until you castle (without castling: all your minor pieces but one
//     developed, after at least 4 moves); an
//     opponent move (at least 10% of the games there) after which you play
//     another move is a b-step: that move and your answer in the step's dark
//     tint, belonging to the step's arrow ("3b h3 after !Bg4"). An opponent
//     move after which more than 2 of your moves differ gets a Plan card of
//     its own.
//   - a NON-SETUP variation: a Reactions card, played until the position
//     where Stockfish's best three moves for you are within 0.2 pawn of each
//     other (your move no longer matters much); the opponent's moves with at
//     least 10% of the variation's games are its branches.
//   Setup = (a) at each of your first three moves at least two moves are
//   within 0.3 pawn of Stockfish's best (nothing is forced), and (b) at each
//   of the first three opponent decisions the moves after which more than 2
//   of your moves differ (pieces and c- to f-pawns, by square, any order)
//   have at most 25% of the games.
// 4 "Middlegame plan": from every position where a level 3 card ends, the
//   plan of Generate plan (planMaker.ts makePlan: your next moves by turn,
//   and the opponent moves that change them); end positions with the same
//   plan share one board.
// Your move everywhere: the shared rule (ownMove.ts pickOwnMove), with
// Stockfish the best scoring of the sound moves; no move with 30 games:
// Stockfish's best.
// Plain data only, like openingBuilder.ts.
import { makeMove, type GameState } from './chessEngine';
import { toFen } from './chess';
import { moveForSan, type ExplorerResult } from './lichessExplorer';
import type { LineMove } from './importOpening';
import type { Move } from './planGenerator';
import { pickOwnMove, type EngineEval } from './ownMove';
import { engineLinesFor, makePlan, MAKE_PLAN_OPTIONS, madePlanDescription, turnColor, type EngineLines } from './planMaker';
import type { Arrow, ArrowColor } from './types';
import type { BoardSpec, CardSpec } from './openingBuilder';

export const MAIN_VARIATION_RULES = {
  share: 0.1, // a main variation: at least this share of the games at the opening's start
  branch: 0.1, // a b-step or a branch: at least this share (of the games there / of the variation)
  minGames: 30,
  sound: 30, // centipawns: (a) a move this close to the best is a real choice
  open: 20, // centipawns: Stockfish's best three this close = the line ends
  bShare: 0.25, // (b) the moves after which you play something else, at most this share
  maxOwn: 7, // your moves on a Plan card
  devOwn: 4, // no castling: the setup ends with all minor pieces but one out, after at least this many moves
  altNodes: 4, // b-steps: the first this many opponent decisions
  maxLineOwn: 8, // your moves on a Reactions card
  ownDiff: 2, // more of your moves differing: a Plan card of its own
  maxPositions: 45, // explorer positions per variation
  maxEnds: 8, // level 4: end positions (most played first)
  maxCardBoards: 8
};
const R = MAIN_VARIATION_RULES;
const DARK: Record<string, ArrowColor> = { green: 'darkGreen', orange: 'darkOrange', red: 'darkRed', blue: 'darkBlue' };

const keyOf = (m: { from: string; to: string }) => `${m.from}${m.to}`;
const fenOf = (s: GameState) => toFen(s.pieces, s.turn, s.castling, s.enPassant);
const totalOf = (res: ExplorerResult) => res.moves.reduce((t, m) => t + m.games, 0);

// "4." for White's move, "4..." for Black's (ply from the standard start).
const moveNo = (ply: number) => `${Math.floor(ply / 2) + 1}.${ply % 2 === 0 ? '' : '..'}`;

function play(st: GameState, m: { from: string; to: string; promotion?: Move['promotion'] }): { next: GameState; san: string } | null {
  try {
    const r = makeMove(st, m.from, m.to, m.promotion);
    return { next: r.next, san: r.san };
  } catch {
    return null;
  }
}

// Castled, or all your minor pieces but one off their squares.
function minorsHome(st: GameState, you: 'w' | 'b'): number {
  const r = you === 'w' ? '1' : '8';
  return [`b${r}`, `g${r}`].filter((s) => st.pieces[s] === `${you}N`).length + [`c${r}`, `f${r}`].filter((s) => st.pieces[s] === `${you}B`).length;
}
const isCastle = (st: GameState, m: { from: string; to: string }) => st.pieces[m.from]?.[1] === 'K' && Math.abs(m.to.charCodeAt(0) - m.from.charCodeAt(0)) === 2;

export interface MainVariationsArgs {
  start: GameState; // the opening's start
  startPly: number; // half-moves from the standard start to it
  yourColor: 'w' | 'b';
  fetcher: (fen: string) => Promise<ExplorerResult>;
  engineEval?: EngineEval;
  engineLines?: EngineLines;
  newId: () => string;
  source: string;
  levels: { three: boolean; four: boolean };
  onProgress?: (text: string) => void;
  cancelled?: () => boolean;
}

export interface MainVariationsResult {
  level3: CardSpec[];
  level4: CardSpec[];
  // For the report: per variation what was decided and why.
  decisions: string[];
}

interface Step {
  move: Move;
  ply: number; // from the standard start
  before: GameState;
  path: Move[]; // from the opening's start, up to the position before the move
}
interface Alt {
  at: number; // the step it comes before (index in steps)
  trigger: Move;
  triggerPly: number;
  answer: Move | null;
  share: number; // of the games there
  path: Move[]; // up to the position before the trigger
  before: GameState;
  after: GameState; // after the trigger
  diff?: Step[]; // your moves after it that are not in the main setup
  ansBefore?: GameState; // the position before the b-step's answer
}
interface Walk {
  steps: Step[];
  alts: Alt[];
  forced: number; // (a): your first three moves with only one sound move
  end: { state: GameState; path: Move[] };
  why: 'developed' | 'castled' | 'games' | 'depth' | 'none';
}

export async function mainVariations(a: MainVariationsArgs): Promise<MainVariationsResult> {
  const { yourColor: you, fetcher, engineEval, engineLines, newId, source, onProgress, cancelled } = a;
  const forYou = (cp: number) => (you === 'w' ? cp : -cp);
  const decisions: string[] = [];
  let positions = 0;
  const explore = async (st: GameState): Promise<ExplorerResult | null> => {
    if (cancelled?.()) return null;
    positions += 1;
    try {
      return await fetcher(fenOf(st));
    } catch {
      return null;
    }
  };
  const label = (ply: number, san: string) => `${moveNo(ply)}${san}`;
  const lineText = (path: Move[], fromPly: number) => path.map((m, i) => (i === 0 || (fromPly + i) % 2 === 0 ? label(fromPly + i, m.san) : m.san)).join(' ');

  // Your move here (ownMove.ts); without one with enough games, Stockfish's best.
  const ownPick = async (st: GameState, res: ExplorerResult | null): Promise<Move | null> => {
    if (res && totalOf(res) >= R.minGames) {
      const p = await pickOwnMove(res, st, you, R.minGames, engineEval ? { engine: engineEval } : {});
      const mv = p ? moveForSan(st, p.move.san) : null;
      if (mv) {
        const r = play(st, mv);
        if (r) return { ...mv, san: r.san };
      }
    }
    const top = engineLines ? await engineLinesFor(engineLines, st).catch(() => null) : null;
    if (!top || top.length === 0) return null;
    const r = play(st, top[0]);
    return r ? { from: top[0].from, to: top[0].to, promotion: top[0].promotion, san: r.san } : null;
  };
  // Stockfish's best lines for you (centipawns, best first), or null.
  const tops = async (st: GameState): Promise<number[] | null> => {
    const top = engineLines ? await engineLinesFor(engineLines, st).catch(() => null) : null;
    return top && top.length ? top.map((l) => forYou(l.cp)).sort((x, y) => y - x) : null;
  };

  // Your setup from `st` (after the opponent's move): the main line (the
  // opponent's most played move), with the opponent's other moves (b-steps).
  const walkSetup = async (st0: GameState, path0: Move[], ply0: number, maxOwn: number, withAlts: boolean): Promise<Walk> => {
    const steps: Step[] = [];
    const alts: Alt[] = [];
    let forced = 0;
    let st = st0;
    let path = [...path0];
    let ply = ply0;
    let why: Walk['why'] = 'none';
    const budget = positions + R.maxPositions;
    for (let guard = 0; guard < 2 * maxOwn + 2; guard++) {
      if (positions >= budget) {
        why = 'depth';
        break;
      }
      const res = await explore(st);
      if (st.turn === you) {
        if (steps.length >= maxOwn) {
          why = 'depth';
          break;
        }
        if (steps.length < 3) {
          const t = await tops(st);
          if (t && (t.length < 2 || t[1] < t[0] - R.sound)) forced += 1;
        }
        const pick = await ownPick(st, res);
        if (!pick) {
          why = 'games';
          break;
        }
        const r = play(st, pick);
        if (!r) break;
        steps.push({ move: pick, ply, before: st, path: [...path] });
        const castled = isCastle(st, pick);
        st = r.next;
        path = [...path, pick];
        ply += 1;
        if (castled) {
          why = 'castled';
          break;
        }
        if (steps.length >= R.devOwn && minorsHome(st, you) <= 1) {
          why = 'developed';
          break;
        }
        continue;
      }
      if (!res || totalOf(res) < R.minGames) {
        why = 'games';
        break;
      }
      const total = totalOf(res);
      const kids = res.moves
        .map((m) => ({ m, mv: moveForSan(st, m.san), share: m.games / total }))
        .filter((k): k is { m: typeof k.m; mv: NonNullable<typeof k.mv>; share: number } => !!k.mv);
      if (kids.length === 0) break;
      const main = kids[0];
      if (withAlts && steps.length < Math.min(maxOwn, R.altNodes)) {
        for (const k of kids.slice(1, 4)) {
          if (k.share < R.branch || k.m.games < R.minGames) continue;
          const r = play(st, k.mv);
          if (!r) continue;
          const res2 = await explore(r.next);
          const answer = await ownPick(r.next, res2);
          alts.push({ at: steps.length, trigger: { ...k.mv, san: r.san }, triggerPly: ply, answer, share: k.share, path: [...path], before: st, after: r.next });
        }
      }
      const r = play(st, main.mv);
      if (!r) break;
      path = [...path, { ...main.mv, san: r.san }];
      st = r.next;
      ply += 1;
    }
    return { steps, alts, forced, end: { state: st, path }, why };
  };

  // A non-setup variation: the line, with the opponent's branches.
  const ends: { state: GameState; path: Move[]; share: number; title: string }[] = [];
  const reactionLine = async (root: GameState, rootPath: Move[], rootPly: number, first: Move, share: number, title: string): Promise<{ line: LineMove[]; stops: string[] }> => {
    const stops: string[] = [];
    const budget = positions + R.maxPositions;
    // `answer`: right after a branch your answer is always played (the branch's ⇒).
    const rec = async (st: GameState, w: number, own: number, path: Move[], ply: number, answer = false): Promise<LineMove[]> => {
      if (cancelled?.() || positions >= budget) return [];
      const res = await explore(st);
      if (!res || totalOf(res) < R.minGames) {
        if (st.turn === you && own > 0) ends.push({ state: st, path, share: share * w, title });
        return [];
      }
      if (st.turn === you) {
        if (own >= R.maxLineOwn) {
          ends.push({ state: st, path, share: share * w, title });
          return [];
        }
        if (own > 0 && !answer) {
          const t = await tops(st);
          if (t && t.length >= 3 && t[2] >= t[0] - R.open) {
            stops.push(`after ${lineText(path.slice(rootPath.length), rootPly)}`);
            ends.push({ state: st, path, share: share * w, title });
            return [];
          }
        }
        const pick = await ownPick(st, res);
        const r = pick ? play(st, pick) : null;
        if (!pick || !r) return [];
        return [{ san: r.san, from: pick.from, to: pick.to, promotion: pick.promotion, after: r.next, children: await rec(r.next, w, own + 1, [...path, pick], ply + 1) }];
      }
      const total = totalOf(res);
      const kids = res.moves
        .map((m) => ({ m, mv: moveForSan(st, m.san), share: m.games / total }))
        .filter((k): k is { m: typeof k.m; mv: NonNullable<typeof k.mv>; share: number } => !!k.mv && k.m.games >= R.minGames);
      let pick = kids.filter((k) => w * k.share >= R.branch).slice(0, 4);
      if (pick.length === 0 && kids[0] && kids[0].share >= 0.5) pick = [kids[0]];
      const out: LineMove[] = [];
      for (const k of pick) {
        const r = play(st, k.mv);
        if (!r) continue;
        out.push({ san: r.san, from: k.mv.from, to: k.mv.to, promotion: k.mv.promotion, after: r.next, children: await rec(r.next, w * k.share, own, [...path, { ...k.mv, san: r.san }], ply + 1, pick.length > 1) });
      }
      return out;
    };
    const r = play(root, first);
    if (!r) return { line: [], stops };
    const line = [{ san: r.san, from: first.from, to: first.to, promotion: first.promotion, after: r.next, children: await rec(r.next, 1, 0, [...rootPath, first], rootPly + 1) }];
    return { line, stops };
  };

  // Your own moves first when the opening's start is yours to play.
  let root = a.start;
  let rootPath: Move[] = [];
  let rootPly = a.startPly;
  for (let i = 0; i < 2 && root.turn === you; i++) {
    const res = await explore(root);
    const pick = await ownPick(root, res);
    const r = pick ? play(root, pick) : null;
    if (!pick || !r) return { level3: [], level4: [], decisions: ['No move of yours at the start: no main variations.'] };
    rootPath = [...rootPath, pick];
    root = r.next;
    rootPly += 1;
  }
  const rootRes = await explore(root);
  if (!rootRes || totalOf(rootRes) < R.minGames) return { level3: [], level4: [], decisions: ['Too few games at the start: no main variations.'] };
  const rootTotal = totalOf(rootRes);
  const variations = rootRes.moves
    .map((m) => ({ m, mv: moveForSan(root, m.san), share: m.games / rootTotal }))
    .filter((k): k is { m: typeof k.m; mv: NonNullable<typeof k.mv>; share: number } => !!k.mv && k.share >= R.share);

  const level3: CardSpec[] = [];
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const prefix = rootPath.length ? `${lineText(rootPath, a.startPly)} ` : '';

  // A Plan card of a setup walk.
  const setupCard = (title: string, intro: string, boardPath: Move[], board: GameState, w: Walk, bsteps: Alt[], extraLines: string[]): CardSpec => {
    const arrows: Arrow[] = [];
    const lines: string[] = [];
    // Your pieces' squares on the board, followed through your own steps.
    const mine = new Set(Object.entries(board.pieces).filter(([, p]) => p?.[0] === you).map(([s]) => s));
    w.steps.forEach((s, i) => {
      const color = turnColor(i + 1);
      arrows.push({ from: s.move.from, to: s.move.to, color });
      const bs = bsteps.filter((b) => b.at === i && b.answer);
      const bText: string[] = [];
      for (const b of bs) {
        const ans = b.answer!;
        const at = b.ansBefore ?? b.after;
        const drawable = board.pieces[b.trigger.from] === b.before.pieces[b.trigger.from] && (mine.has(ans.from) || board.pieces[ans.from] === at.pieces[ans.from]);
        if (drawable && !arrows.some((x) => keyOf(x) === keyOf(b.trigger) || keyOf(x) === keyOf(ans))) {
          arrows.push({ from: b.trigger.from, to: b.trigger.to, color: DARK[color], belongsTo: keyOf(s.move) });
          arrows.push({ from: ans.from, to: ans.to, color: DARK[color], belongsTo: keyOf(s.move) });
        }
        // Not straight after the opponent's move: the moves in between too.
        const d0 = b.diff?.[0];
        const later = d0 && b.ansBefore && b.ansBefore !== b.after ? ` (${lineText([...d0.path.slice(b.path.length), d0.move], b.triggerPly)})` : '';
        bText.push(`${i + 1}b !${b.trigger.san} => ${ans.san}${later || ` (${pct(b.share)})`}`);
      }
      lines.push(`${i + 1}${bs.length ? 'a' : ''} ${s.move.san}${bText.length ? ` · ${bText.join(' · ')}` : ''}`);
      if (mine.has(s.move.from)) {
        mine.delete(s.move.from);
        mine.add(s.move.to);
      }
    });
    const ending = w.why === 'castled' ? 'Until you castle.' : w.why === 'developed' ? 'Until all your minor pieces but one are developed (no castling yet).' : w.why === 'games' ? 'Until the games run out.' : '';
    const board1: BoardSpec = {
      id: newId(),
      kind: 'plan',
      path: boardPath,
      final: board,
      text: [intro, ...lines, ending, ...extraLines, `Source: ${source} and Stockfish`].filter(Boolean).join('\n'),
      arrows,
      circles: []
    };
    return { id: newId(), kind: 'variation', name: title, info: lines.join(', '), boards: [board1], level: '3' };
  };

  for (const v of variations) {
    if (cancelled?.()) break;
    const first: Move = { ...v.mv, san: play(root, v.mv)?.san ?? v.m.san };
    const after = play(root, first)!.next;
    const vPath = [...rootPath, first];
    const vPly = rootPly + 1;
    const title = `${prefix}${label(rootPly, first.san)}`;
    onProgress?.(`Main variation ${title}: your setup…`);
    const w = await walkSetup(after, vPath, vPly, R.maxOwn, true);
    // The opponent's other moves: your setup after each (a short walk) compared
    // with the main one, by piece and square (another order is the same setup).
    const pkey = (s: Step) => `${s.before.pieces[s.move.from]?.[1] ?? ''}${s.move.to}`;
    const mainKeys = new Set(w.steps.map(pkey));
    const subs = new Map<Alt, Walk>();
    for (const x of w.alts) {
      if (cancelled?.() || !x.answer) continue;
      const sub = await walkSetup(x.after, [...x.path, x.trigger], x.triggerPly + 1, Math.max(2, w.steps.length - x.at), false);
      subs.set(x, sub);
      // Castling is part of every setup (the main walk may end before it).
      x.diff = sub.steps.filter((st) => !mainKeys.has(pkey(st)) && !isCastle(st.before, st.move));
    }
    const differ = w.alts.filter((x) => (x.diff?.length ?? 0) > 0);
    // (b) counts your pieces and central pawns (c- to f-file) only: a6 instead of h6 is the same setup.
    const core = (st: Step) => st.before.pieces[st.move.from]?.[1] !== 'P' || 'cdef'.includes(st.move.from[0]);
    const bByNode = new Map<number, number>();
    // One or two moves of yours differing is a b-step inside the setup (Q2); more is another setup.
    const otherSetup = (x: Alt) => x.at < 3 && x.diff!.filter(core).length > R.ownDiff;
    for (const x of differ) if (otherSetup(x)) bByNode.set(x.at, (bByNode.get(x.at) ?? 0) + x.share);
    const worst = differ.filter(otherSetup).sort((p, q) => q.share - p.share)[0];
    const bMax = Math.max(0, ...bByNode.values());
    const setup = w.steps.length >= 1 && w.forced === 0 && bMax <= R.bShare;
    const reason = setup
      ? `setup (nothing forced at your first moves; ${bMax > 0 ? `the moves that change your plan have at most ${pct(bMax)} of the games` : 'your plan stays the same after every move'})`
      : w.forced > 0
        ? `no setup (${w.forced} of your first moves ${w.forced === 1 ? 'is' : 'are'} forced: only one move within 0.3 pawn)`
        : `no setup (${pct(bMax)} of the games at one decision change your setup${worst ? `: after !${worst.trigger.san} ${worst.diff!.filter(core).map((d) => d.move.san).join(' ')}` : ''})`;
    decisions.push(`${title} (${pct(v.share)}): ${reason}.`);
    const intro = `!${first.san} (${pct(v.share)} of the games): ${setup ? 'your setup, in order.' : ''}`;
    if (setup) {
      // A b-step changes at most R.ownDiff of your moves; else a Plan card of its own.
      const bsteps: Alt[] = [];
      const own: CardSpec[] = [];
      for (const x of differ) {
        const sub = subs.get(x)!;
        const diff = x.diff!;
        // The b-step: your first move there that is not in the main setup.
        const same = bsteps.some((b) => b.trigger.san === x.trigger.san && b.answer?.san === diff[0].move.san);
        if (diff.length <= R.ownDiff || x.share * v.share < R.share) {
          if (!same) bsteps.push({ ...x, answer: diff[0].move, ansBefore: diff[0].before });
        }
        else if (sub.steps.length > 0) {
          const t = `${title} ${lineText([...x.path.slice(vPath.length), x.trigger], vPly)}`;
          own.push(setupCard(t, `!${x.trigger.san} (${pct(x.share)} of the games after ${title}): your setup, in order.`, [...x.path, x.trigger], x.after, sub, [], []));
          ends.push({ state: sub.end.state, path: sub.end.path, share: v.share * x.share, title: t });
        }
      }
      if (a.levels.three) level3.push(setupCard(title, intro, vPath, after, w, bsteps, own.length ? [`Own setup: ${own.map((c) => c.name).join(', ')}`] : []), ...own);
      ends.push({ state: w.end.state, path: w.end.path, share: v.share, title });
    } else {
      onProgress?.(`Main variation ${title}: the line…`);
      const { line, stops } = await reactionLine(root, rootPath, rootPly, first, v.share, title);
      if (a.levels.three && line.length > 0) {
        const branches: string[] = [];
        const walk = (n: LineMove[]) =>
          n.forEach((x) => {
            const t = `!${x.san} => ${x.children[0]?.san ?? '…'}`;
            if (x.after.turn === you && n.length > 1 && !branches.includes(t)) branches.push(t);
            walk(x.children);
          });
        walk(line[0].children);
        level3.push({
          id: newId(),
          kind: 'variation',
          name: title,
          info: `Line${branches.length ? `, ${branches.length} branches` : ''}`,
          level: '3',
          boards: [
            {
              id: newId(),
              kind: 'reactions',
              path: rootPath,
              start: root,
              text: [
                `!${first.san} (${pct(v.share)} of the games): play the line; the opponent's moves with at least 10% of these games are its branches.`,
                branches.length ? `Branches: ${branches.join(', ')}` : '',
                stops.length ? `The line ends where Stockfish's best three moves are within 0.2 pawn: ${stops.slice(0, 3).join('; ')}.` : '',
                `Source: ${source} and Stockfish`
              ]
                .filter(Boolean)
                .join('\n'),
              line
            }
          ]
        });
      }
    }
  }

  // Level 4: the middlegame plan from every end position (most played first).
  const level4: CardSpec[] = [];
  if (a.levels.four && engineLines) {
    const seen = new Map<string, { board: BoardSpec; titles: string[] }>();
    const order: string[] = [];
    const picked = [...ends].sort((x, y) => y.share - x.share).filter((e, i, all) => all.findIndex((o) => fenOf(o.state) === fenOf(e.state)) === i).slice(0, R.maxEnds);
    for (const e of picked) {
      if (cancelled?.()) break;
      onProgress?.(`Middlegame plan after ${e.title}…`);
      const plan = await makePlan(e.state, you, fetcher, { ...MAKE_PLAN_OPTIONS, depth: 3, maxRequests: 80 }, undefined, engineLines, cancelled);
      if (plan.problem || plan.arrows.length === 0) continue;
      const key = plan.keyMoves.join(' ');
      const where = lineText(e.path.slice(rootPath.length), rootPly);
      const hit = seen.get(key);
      if (hit) {
        hit.titles.push(where);
        continue;
      }
      const board: BoardSpec = { id: newId(), kind: 'plan', path: e.path, final: e.state, text: '', arrows: plan.arrows, circles: [] };
      seen.set(key, { board, titles: [where] });
      order.push(key);
      (board as { plan?: string }).plan = madePlanDescription(plan, source);
    }
    const boards = order.map((k) => {
      const x = seen.get(k)!;
      const b = x.board as BoardSpec & { plan?: string };
      b.text = [`After ${x.titles[0]}${x.titles.length > 1 ? ` (the same plan after ${x.titles.slice(1).join(', ')})` : ''}: where your pieces still go, and the opponent moves that change it.`, b.plan ?? ''].filter(Boolean).join('\n');
      delete b.plan;
      return b as BoardSpec;
    });
    for (let c = 0; c * R.maxCardBoards < boards.length; c++) {
      const part = boards.slice(c * R.maxCardBoards, (c + 1) * R.maxCardBoards);
      level4.push({ id: newId(), kind: 'middlegame', name: c === 0 ? 'Middlegame plan' : `Middlegame plan (${c + 1})`, info: `${part.length} end position${part.length === 1 ? '' : 's'} of level 3`, boards: part, level: '4' });
    }
  }
  return { level3, level4, decisions };
}
