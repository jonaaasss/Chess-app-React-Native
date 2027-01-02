// Levels 2 and 3 by the rules of 2027-01-02 (Jonas: "De terminologie en
// afspraken ... rules-based maken"; docs/begrippen.html, the artifact
// "Level 2 en 3: reacties en main varianten"). All by code, no AI:
//
// Main variants (the tree): every opponent move right after the opening's
//   moves with at least 10% of the games; a variant goes on with your move
//   (the shared rule, ownMove.ts) and the opponent's most played move, and
//   splits where an opponent move has at least 10% of the games there and
//   that position still has at least 1% of the games of the opening's start;
//   it stops once you have castled and your bishops and knights are out, or
//   after move 15.
// Level 2, reactions: an opponent move (the trigger: the same piece from the
//   same square to the same square) in every position of the tree where it
//   comes (together at least 1% of the games).
//   A  a capture you can take back in at least two ways that Stockfish finds
//      at most 0.3 pawn worse than its best: the board asks which, the other
//      ways say why not (a queen trade, or Stockfish's verdict);
//   B  your move is the same in at least 80% of those positions (by games);
//   C  otherwise at most 3 answers, each but the most played with a
//      condition from the fixed list that tells exactly its positions apart
//      (conditionFor); no condition: no reaction (the positions stay in
//      level 3).
// Level 3, per piece: where each of your knights, bishops and your queen
//   goes first in each variant. Everywhere the same square: one board.
//   Otherwise one board per square with a condition; the square with the
//   most games is "else". Then a board with all its squares to draw.
// On the boards (Jonas, "Tekens op het bord"): the opponent's last move in
//   yellow, its threats as red arrows before you answer, your move green,
//   the conditions as dotted lines once you answered (green when it holds,
//   red when not), labelled in words about what the piece does.
// Plain data only, like openingBuilder.ts.
import { createGameState, isSquareAttacked, makeMove, type GameState } from './chessEngine';
import { startingPosition, toFen } from './chess';
import { moveForSan, type ExplorerResult } from './lichessExplorer';
import { lineOf } from './levelCards';
import { captureThreats, threatAnswer, threatsMade } from './moveIdeas';
import { engineEvalsFor, pickOwnMove, type EngineEval } from './ownMove';
import { engineLinesFor, type EngineLines } from './planMaker';
import type { Move } from './planGenerator';
import type { BoardSpec, CardSpec } from './openingBuilder';
import type { Arrow, BoardRule, PieceRoute, RuleCond, RuleTake, RuleThreat } from './types';

export const LEVEL_RULES = {
  share: 0.1, // a main variant / a split: at least this share of the games there
  minWeight: 0.01, // a split, a reaction: at least this share of the opening's games
  maxMove: 15, // a variant stops at this move number at the latest
  minGames: 30, // fewer games in a position: the variant stops there
  sound: 30, // centipawns: another way to take back this close to the best = A
  same: 0.8, // B: the same answer in at least this share (by games)
  maxBranches: 3, // C: at most this many answers
  maxReactions: 12, // reaction cards (most played first)
  maxPositions: 220, // explorer positions for the whole tree
  maxPieceSquares: 4 // level 3: boards per piece (squares), most played first
};
const R = LEVEL_RULES;

type Side = 'w' | 'b';
const PIECE: Record<string, string> = { P: 'Pawn', N: 'Knight', B: 'Bishop', R: 'Rook', Q: 'Queen', K: 'King' };
const piece = (k: string) => PIECE[k] ?? 'Piece';
const lower = (k: string) => piece(k).toLowerCase();
const VALUE: Record<string, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 100 };
const other = (s: Side): Side => (s === 'w' ? 'b' : 'w');
const keyOf = (m: { from: string; to: string }) => `${m.from}${m.to}`;
const fenOf = (s: GameState) => toFen(s.pieces, s.turn, s.castling, s.enPassant);
const bare = (san: string) => san.replace(/[+#]$/, '');
const pct = (x: number) => `${Math.round(x * 100)}%`;
const moveNo = (ply: number) => `${Math.floor(ply / 2) + 1}.${ply % 2 === 0 ? '' : '..'}`;

function play(st: GameState, m: { from: string; to: string; promotion?: Move['promotion'] }): { next: GameState; san: string } | null {
  try {
    const r = makeMove(st, m.from, m.to, m.promotion);
    return { next: r.next, san: r.san };
  } catch {
    return null;
  }
}

// ---------- the tree of main variants ----------

export interface TreeNode {
  state: GameState;
  path: Move[]; // from the opening's start
  ply: number; // from the standard start
  weight: number; // share of the opening's games
  res?: ExplorerResult | null;
  own?: { move: Move; share: number; node: TreeNode };
  opp: { move: Move; share: number; node: TreeNode }[];
  end?: 'developed' | 'move' | 'games' | 'budget';
}

function minorsHome(st: GameState, you: Side): number {
  const r = you === 'w' ? '1' : '8';
  return [`b${r}`, `g${r}`].filter((s) => st.pieces[s] === `${you}N`).length + [`c${r}`, `f${r}`].filter((s) => st.pieces[s] === `${you}B`).length;
}
function castled(path: Move[], st0: GameState, side: Side): Move | null {
  let st = st0;
  for (const m of path) {
    const p = st.pieces[m.from];
    if (p === `${side}K` && Math.abs(m.to.charCodeAt(0) - m.from.charCodeAt(0)) === 2) return m;
    const r = play(st, m);
    if (!r) return null;
    st = r.next;
  }
  return null;
}

export async function buildTree(a: {
  start: GameState;
  startPly: number;
  you: Side;
  fetcher: (fen: string) => Promise<ExplorerResult>;
  engineEval?: EngineEval;
  engineLines?: EngineLines;
  onProgress?: (text: string) => void;
  cancelled?: () => boolean;
}): Promise<TreeNode> {
  const { start, you, fetcher, engineEval, engineLines, onProgress, cancelled } = a;
  let positions = 0;
  const explore = async (st: GameState): Promise<ExplorerResult | null> => {
    positions += 1;
    try {
      return await fetcher(fenOf(st));
    } catch {
      return null;
    }
  };
  const root: TreeNode = { state: start, path: [], ply: a.startPly, weight: 1, opp: [] };
  const queue: TreeNode[] = [root];
  while (queue.length) {
    if (cancelled?.()) break;
    queue.sort((x, y) => y.weight - x.weight);
    const n = queue.shift()!;
    if (positions >= R.maxPositions) {
      n.end = 'budget';
      continue;
    }
    if (positions % 10 === 0) onProgress?.(`Main variants: ${positions} positions…`);
    n.res = await explore(n.state);
    const total = n.res ? n.res.moves.reduce((t, m) => t + m.games, 0) : 0;
    if (n.state.turn === you) {
      let mv: Move | null = null;
      let share = 0;
      if (n.res && total >= R.minGames) {
        const p = await pickOwnMove(n.res, n.state, you, R.minGames, engineEval ? { engine: engineEval } : {});
        const m = p ? moveForSan(n.state, p.move.san) : null;
        const r = m ? play(n.state, m) : null;
        if (m && r && p) {
          mv = { ...m, san: r.san };
          share = p.move.games / total;
        }
      }
      if (!mv && engineLines) {
        const top = await engineLinesFor(engineLines, n.state).catch(() => null);
        const r = top?.[0] ? play(n.state, top[0]) : null;
        if (top?.[0] && r) mv = { from: top[0].from, to: top[0].to, promotion: top[0].promotion, san: r.san };
      }
      if (!mv) {
        n.end = 'games';
        continue;
      }
      const r = play(n.state, mv)!;
      const child: TreeNode = { state: r.next, path: [...n.path, mv], ply: n.ply + 1, weight: n.weight, opp: [] };
      n.own = { move: mv, share, node: child };
      // Stops once you have castled and your minor pieces are out, or at move 15.
      if ((castled(child.path, start, you) && minorsHome(child.state, you) === 0) || Math.floor(child.ply / 2) + 1 > R.maxMove) {
        child.end = castled(child.path, start, you) ? 'developed' : 'move';
        continue;
      }
      queue.push(child);
    } else {
      if (!n.res || total < R.minGames) {
        n.end = 'games';
        continue;
      }
      const moves = [...n.res.moves].sort((x, y) => y.games - x.games);
      for (const [i, m] of moves.entries()) {
        const share = m.games / total;
        const w = n.weight * share;
        // The most played move always; another with 10% there and 1% of all.
        if (i > 0 && (share < R.share || w < R.minWeight)) continue;
        if (n === root && share < R.share) continue;
        const mv = moveForSan(n.state, m.san);
        const r = mv ? play(n.state, mv) : null;
        if (!mv || !r) continue;
        const child: TreeNode = { state: r.next, path: [...n.path, { ...mv, san: r.san }], ply: n.ply + 1, weight: w, opp: [] };
        n.opp.push({ move: { ...mv, san: r.san }, share, node: child });
        queue.push(child);
      }
    }
  }
  return root;
}

function walk(n: TreeNode, f: (n: TreeNode) => void) {
  f(n);
  if (n.own) walk(n.own.node, f);
  for (const c of n.opp) walk(c.node, f);
}

// ---------- the board: attackers, pins, the fixed list of conditions ----------

const FILES = 'abcdefgh';
const at = (f: number, r: number) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? `${FILES[f]}${r + 1}` : null);
const fr = (sq: string) => [sq.charCodeAt(0) - 97, Number(sq[1]) - 1] as const;

// The pieces of `by` that attack `sq` (pawns diagonally, sliders up to the first piece).
export function attackersOf(pieces: GameState['pieces'], sq: string, by: Side): string[] {
  const [f0, r0] = fr(sq);
  const out: string[] = [];
  const dir = by === 'w' ? 1 : -1;
  for (const df of [-1, 1]) {
    const s = at(f0 + df, r0 - dir);
    if (s && pieces[s] === `${by}P`) out.push(s);
  }
  for (const [df, dr] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) {
    const s = at(f0 + df, r0 + dr);
    if (s && pieces[s] === `${by}N`) out.push(s);
  }
  for (const [df, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const diag = df !== 0 && dr !== 0;
    for (let k = 1; k < 8; k++) {
      const s = at(f0 + df * k, r0 + dr * k);
      if (!s) break;
      const p = pieces[s];
      if (!p) continue;
      if (p[0] === by && (p[1] === 'Q' || p[1] === (diag ? 'B' : 'R') || (k === 1 && p[1] === 'K'))) out.push(s);
      break;
    }
  }
  return out;
}

export interface Pin {
  pinner: string;
  pinned: string;
  behind: string; // the king, queen or rook behind it
}
// Every pin on the board, both colours: a bishop, rook or queen, then one
// piece of the other side, then a more valuable piece of that side (or its king).
export function pinsOn(pieces: GameState['pieces']): Pin[] {
  const out: Pin[] = [];
  for (const [sq, p] of Object.entries(pieces)) {
    if (!p || !'BRQ'.includes(p[1])) continue;
    const [f0, r0] = fr(sq);
    for (const [df, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const diag = df !== 0 && dr !== 0;
      if (p[1] === 'B' && !diag) continue;
      if (p[1] === 'R' && diag) continue;
      let first: string | null = null;
      for (let k = 1; k < 8; k++) {
        const s = at(f0 + df * k, r0 + dr * k);
        if (!s) break;
        const q = pieces[s];
        if (!q) continue;
        if (q[0] === p[0]) break;
        if (!first) {
          if (q[1] === 'K') break;
          first = s;
          continue;
        }
        const a = pieces[first]!;
        if (q[1] === 'K' || VALUE[q[1]] > VALUE[a[1]]) out.push({ pinner: sq, pinned: first, behind: s });
        break;
      }
    }
  }
  return out;
}

// One position where a move is chosen: the position (you to move), the path
// from the opening's start (its last move is the opponent's) and the move.
export interface Instance {
  before: GameState; // the position before the opponent's move (or null at the start)
  state: GameState; // you to move
  path: Move[];
  answer: Move;
  weight: number;
}

// A condition from the fixed list (begrippen: "Voorwaarden"): the phrase for
// the rule ("if your bishop defends g4"), a short label for the summary
// board, and per position whether it holds and what to draw.
export interface Condition {
  type: 1 | 2 | 3 | 4 | 5 | 6;
  needsLegal?: boolean; // only tells positions apart where the move is legal
  phrase: string;
  short: string;
  draw: (inst: Instance) => { ok: boolean; conds: RuleCond[]; sentence: string };
}

function safeTest(inst: Instance, y: Move, you: Side): { legal: boolean; safe: boolean; def?: string; att?: string } {
  const r = play(inst.state, y);
  if (!r) return { legal: false, safe: false };
  const opp = other(you);
  const hits = captureThreats(r.next, opp).filter((t) => t.to === y.to);
  const defs = attackersOf(r.next.pieces, y.to, you).filter((s) => s !== y.to);
  if (hits.length === 0) return { legal: true, safe: true, ...(defs[0] ? { def: defs[0] } : {}) };
  return { legal: true, safe: false, att: hits[0].from };
}

function queenTradeAfter(inst: Instance, y: Move, you: Side): { trade: boolean; from?: string; to?: string } {
  const r = play(inst.state, y);
  if (!r) return { trade: false };
  const opp = other(you);
  const qs = Object.entries(r.next.pieces).find(([, p]) => p === `${you}Q`)?.[0];
  const oq = Object.entries(r.next.pieces).find(([, p]) => p === `${opp}Q`)?.[0];
  if (!qs || !oq) return { trade: false };
  if (!attackersOf(r.next.pieces, qs, opp).includes(oq)) return { trade: false };
  return play(r.next, { from: oq, to: qs }) ? { trade: true, from: oq, to: qs } : { trade: false };
}

function hasMove(inst: Instance, m: { piece: string; from: string; to: string }, start: GameState): boolean {
  let st = start;
  for (const x of inst.path) {
    if (x.from === m.from && x.to === m.to && st.pieces[x.from] === m.piece) return true;
    const r = play(st, x);
    if (!r) return false;
    st = r.next;
  }
  return false;
}

// Whether a piece on `sq` (of either side) attacks `target` in `st`.
function attacks(st: GameState, sq: string, target: string): boolean {
  const p = st.pieces[sq];
  return !!p && attackersOf(st.pieces, target, p[0] as Side).includes(sq);
}

// The candidate conditions for the positions of `mine` (chosen move `y`)
// against `others` (the other moves `ys`), simplest first (the list's
// order); the first that holds in all of `mine` and in none of `others`.
export function conditionFor(mine: Instance[], others: Instance[], y: Move, ys: Move[], you: Side, start: GameState): Condition | null {
  const opp = other(you);
  const cands: Condition[] = [];
  const ySan = bare(y.san);
  // 1 the square of your move is safe.
  cands.push({
    type: 1,
    phrase: (() => {
      const t = safeTest(mine[0], y, you);
      const d = t.def ? mine[0].state.pieces[t.def] : undefined;
      return d ? `if your ${lower(d[1])} defends ${y.to}` : `if ${y.to} is safe`;
    })(),
    short: `${y.to} safe`,
    needsLegal: true,
    draw: (inst) => {
      const t = safeTest(inst, y, you);
      if (t.safe) {
        const d = t.def ? inst.state.pieces[t.def] : undefined;
        return { ok: true, conds: d && t.def ? [{ from: t.def, to: y.to, label: `${piece(d[1])} defends`, ok: true }] : [], sentence: d ? `Your ${lower(d[1])} defends ${y.to}` : `${y.to} is safe` };
      }
      const a = t.att ? inst.state.pieces[t.att] : undefined;
      return {
        ok: false,
        conds: a && t.att ? [{ from: t.att, to: y.to, label: `${piece(a[1])} stops ${ySan}`, ok: false }] : [],
        sentence: a && t.att ? `The ${lower(a[1])} on ${t.att} stops ${ySan}: ${y.to} is not safe` : `${y.to} is not safe`
      };
    }
  });
  // 2 after the other move the opponent can trade the queens.
  for (const yo of ys.slice(0, 1)) {
    const yoSan = bare(yo.san);
    cands.push({
      type: 2,
      phrase: `if ${yoSan} allows a queen trade`,
      short: `${yoSan}: queen trade`,
      draw: (inst) => {
        const t = queenTradeAfter(inst, yo, you);
        return t.trade && t.from && t.to
          ? { ok: true, conds: [{ from: t.from, to: t.to, label: 'Queens trade', ok: false }], sentence: `After ${yoSan} the queens come off` }
          : { ok: false, conds: [], sentence: `After ${yoSan} no queen trade` };
      }
    });
  }
  // 3 a piece is pinned.
  // Only a pin that has to do with the move: the pinned piece of theirs
  // attacks its square (so it is safe), or your move answers a pin on your
  // piece (moves what is behind it, or attacks the pinning piece).
  const after0 = play(mine[0].state, y)?.next;
  const pinMatters = (p: Pin): boolean => {
    const pp = mine[0].state.pieces[p.pinner]!;
    if (pp[0] === you) return attacks(mine[0].state, p.pinned, y.to);
    return y.from === p.behind || y.from === p.pinned || (!!after0 && attacks(after0, y.to, p.pinner));
  };
  for (const p of pinsOn(mine[0].state.pieces).filter(pinMatters)) {
    const pp = mine[0].state.pieces[p.pinner]!;
    const owner = pp[0] === you ? 'your' : 'their';
    const pinnedName = lower(mine[0].state.pieces[p.pinned]![1]);
    cands.push({
      type: 3,
      phrase: `if ${owner} ${lower(pp[1])} pins the ${pinnedName} on ${p.pinned}`,
      short: `${piece(pp[1])} pins ${p.pinned}`,
      draw: (inst) => {
        const q = pinsOn(inst.state.pieces).find((x) => x.pinner === p.pinner && x.pinned === p.pinned);
        return q
          ? { ok: true, conds: [{ from: q.pinner, to: q.behind, label: `${piece(pp[1])} pins ${p.pinned}`, ok: true }], sentence: `${owner === 'your' ? 'Your' : 'Their'} ${lower(pp[1])} pins the ${pinnedName} on ${p.pinned}` }
          : { ok: false, conds: [], sentence: `No pin on ${p.pinned}` };
      }
    });
  }
  // 4 a certain move is already on the board (latest first).
  {
    let st = start;
    const moves: { piece: string; from: string; to: string; san: string; theirs: boolean }[] = [];
    for (const x of mine[0].path) {
      const p = st.pieces[x.from];
      if (p) moves.push({ piece: p, from: x.from, to: x.to, san: bare(x.san), theirs: p[0] !== you });
      const r = play(st, x);
      if (!r) break;
      st = r.next;
    }
    // Only a move that has to do with yours: your piece came there with it,
    // or after your move your piece attacks its square, or the piece it
    // moved attacks your piece or its square.
    const moveMatters = (m: { from: string; to: string; theirs: boolean }) =>
      m.theirs ? (!!after0 && attacks(after0, y.to, m.to)) || attacks(mine[0].state, m.to, y.from) || attacks(mine[0].state, m.to, y.to) : m.to === y.from;
    for (const m of moves.reverse().filter(moveMatters)) {
      cands.push({
        type: 4,
        phrase: `after ${m.theirs ? '!' : ''}${m.san}`,
        short: `${m.theirs ? '!' : ''}${m.san}`,
        draw: (inst) =>
          hasMove(inst, m, start)
            ? { ok: true, conds: inst.state.pieces[m.to] === m.piece ? [{ from: m.from, to: m.to, label: `${piece(m.piece[1])} on ${m.to}`, ok: true }] : [], sentence: `${m.theirs ? 'They' : 'You'} played ${m.san}` }
            : { ok: false, conds: [], sentence: `No ${m.san}` }
      });
    }
  }
  // 5 you or the opponent has castled.
  for (const side of (mine[0].state.pieces[y.from]?.[1] === 'K' ? [opp, you] : [opp]) as Side[]) {
    if (side === opp && !(after0 && Object.entries(after0.pieces).some(([sq, p]) => p === `${opp}K` && (attacks(after0, y.to, sq) || Math.abs(sq.charCodeAt(0) - y.to.charCodeAt(0)) <= 1)))) continue;
    const who = side === you ? 'you have' : 'they have';
    cands.push({
      type: 5,
      phrase: `if ${who} castled`,
      short: side === you ? 'castled' : '!O-O',
      draw: (inst) => {
        const c = castled(inst.path, start, side);
        return c ? { ok: true, conds: [{ from: c.from, to: c.to, label: 'King castled', ok: true }], sentence: `${side === you ? 'You have' : 'They have'} castled` } : { ok: false, conds: [], sentence: 'Not castled' };
      }
    });
  }
  // 6 a piece of yours is attacked.
  for (const t of captureThreats(mine[0].state, opp).filter((x) => y.from === x.to || y.to === x.from)) {
    const target = mine[0].state.pieces[t.to];
    const att = mine[0].state.pieces[t.from];
    if (!target || !att) continue;
    cands.push({
      type: 6,
      phrase: `if your ${lower(target[1])} on ${t.to} is attacked`,
      short: `${t.to} attacked`,
      draw: (inst) => {
        const h = captureThreats(inst.state, opp).find((x) => x.to === t.to && inst.state.pieces[t.to] === target);
        const a = h ? inst.state.pieces[h.from] : undefined;
        return h && a ? { ok: true, conds: [{ from: h.from, to: t.to, label: `${piece(a[1])} attacks ${lower(target[1])}`, ok: false }], sentence: `The ${lower(a[1])} attacks your ${lower(target[1])} on ${t.to}` } : { ok: false, conds: [], sentence: `${t.to} not attacked` };
      }
    });
  }
  for (const c of cands) {
    const rest = c.needsLegal ? others.filter((i) => play(i.state, y)) : others;
    if (rest.length === 0) continue;
    if (mine.every((i) => c.draw(i).ok) && rest.every((i) => !c.draw(i).ok)) return c;
  }
  return null;
}

// ---------- building the cards ----------

export interface LevelRulesArgs {
  start: GameState;
  startPly: number;
  setup: Move[];
  yourColor: Side;
  fetcher: (fen: string) => Promise<ExplorerResult>;
  engineEval?: EngineEval;
  engineLines?: EngineLines;
  newId: () => string;
  source: string;
  onProgress?: (text: string) => void;
  cancelled?: () => boolean;
  tree?: TreeNode; // already built (the eval)
}

export interface LevelRulesResult {
  level2: CardSpec[];
  level3: CardSpec[];
  tree: TreeNode;
  decisions: string[];
}

const BISHOP_NAME = (sq: string) => ((sq.charCodeAt(0) - 97 + Number(sq[1])) % 2 === 0 ? 'light' : 'dark');

export async function levelRuleCards(a: LevelRulesArgs): Promise<LevelRulesResult> {
  const { start, yourColor: you, fetcher, engineEval, newId, source, onProgress, cancelled } = a;
  const opp = other(you);
  const decisions: string[] = [];
  const tree = a.tree ?? (await buildTree({ start, startPly: a.startPly, you, fetcher, engineEval, engineLines: a.engineLines, onProgress, cancelled }));
  const plyAt = (path: Move[]) => a.startPly + path.length;
  const lineText = (path: Move[]) => path.map((m, i) => (i === 0 || plyAt(path.slice(0, i)) % 2 === 0 ? `${moveNo(plyAt(path.slice(0, i)))}${m.san}` : m.san)).join(' ');
  const shareOf = (n: TreeNode, san: string) => {
    const total = n.res ? n.res.moves.reduce((t, m) => t + m.games, 0) : 0;
    const g = n.res?.moves.find((m) => bare(m.san) === bare(san))?.games ?? 0;
    return total ? g / total : 0;
  };

  // ----- level 2: reactions -----
  type Trig = { key: string; san: string; insts: (Instance & { node: TreeNode })[]; weight: number };
  const trigs = new Map<string, Trig>();
  walk(tree, (n) => {
    for (const c of n.opp) {
      if (!c.node.own) continue;
      const p = n.state.pieces[c.move.from];
      if (!p) continue;
      const k = `${p}${keyOf(c.move)}`;
      const t = trigs.get(k) ?? { key: k, san: bare(c.move.san), insts: [], weight: 0 };
      t.insts.push({ before: n.state, state: c.node.state, path: c.node.path, answer: c.node.own.move, weight: c.node.weight, node: c.node });
      t.weight += c.node.weight;
      trigs.set(k, t);
    }
  });
  const level2: CardSpec[] = [];
  const sorted = [...trigs.values()].filter((t) => t.weight >= R.minWeight).sort((x, y) => y.weight - x.weight);
  for (const t of sorted) {
    if (level2.length >= R.maxReactions || cancelled?.()) break;
    onProgress?.(`Reactions: !${t.san}…`);
    t.insts.sort((x, y) => y.weight - x.weight);
    const groups = new Map<string, typeof t.insts>();
    for (const i of t.insts) groups.set(keyOf(i.answer), [...(groups.get(keyOf(i.answer)) ?? []), i]);
    const gs = [...groups.values()].sort((x, y) => y.reduce((s, i) => s + i.weight, 0) - x.reduce((s, i) => s + i.weight, 0));
    const gw = (g: typeof t.insts) => g.reduce((s, i) => s + i.weight, 0);
    const main = t.insts[0];
    const trigMove = main.path[main.path.length - 1];
    const threatsOf = (i: Instance): RuleThreat[] =>
      threatsMade(i.before, trigMove.from === i.path[i.path.length - 1].from ? i.path[i.path.length - 1] : trigMove, opp)
        .slice(0, 2)
        .map((th) => ({ from: th.from, to: th.to, label: th.san, ...(threatAnswer(i.state, i.answer, th, you) ? { gone: true } : {}) }));
    const answerPins = (i: Instance): RuleCond[] => {
      const r = play(i.state, i.answer);
      if (!r) return [];
      return pinsOn(r.next.pieces)
        .filter((p) => p.pinner === i.answer.to)
        .slice(0, 1)
        .map((p) => ({ from: p.pinner, to: p.behind, label: `${piece(r.next.pieces[p.pinner]![1])} pins ${p.pinned}`, ok: true }));
    };
    const whyOf = (i: Instance, extra: string[]): string => {
      const parts = [...extra];
      for (const th of threatsMade(i.before, i.path[i.path.length - 1], opp).slice(0, 1)) {
        const ans = threatAnswer(i.state, i.answer, th, you);
        parts.push(ans ? `!${t.san} threatens ${th.san}; ${ans}` : `!${t.san} threatens ${th.san}`);
      }
      const s = parts.filter(Boolean).join('. ');
      return s ? `${/^[a-h][1-8]/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1)}.` : '';
    };
    const boardFor = (i: (typeof t.insts)[number], rule: BoardRule, text: string[]): BoardSpec => ({
      id: newId(),
      kind: 'plan',
      path: i.path,
      final: i.state,
      text: [...text, `Source: ${source}`].filter(Boolean).join('\n'),
      arrows: [{ from: i.answer.from, to: i.answer.to, color: 'green' } as Arrow],
      circles: [],
      rule
    });
    const last = (i: Instance): [string, string] => [i.path[i.path.length - 1].from, i.path[i.path.length - 1].to];
    const positions = t.insts.length;

    // A: a capture of your piece you can take back in two sound ways.
    const captured = main.before.pieces[trigMove.to];
    if (captured && captured[0] === you && gw(gs[0]) / t.weight >= R.same) {
      const backs = Object.entries(main.state.pieces)
        .filter(([sq, p]) => p?.[0] === you && sq !== trigMove.to)
        .map(([sq]) => ({ from: sq, to: trigMove.to }))
        .map((m) => {
          const r = play(main.state, m);
          return r ? { ...m, san: r.san } : null;
        })
        .filter((m): m is Move => !!m);
      if (backs.length >= 2 && engineEval) {
        const ev = await engineEvalsFor(main.state, backs.map((m) => m.san), engineEval);
        const forYou = (san: string) => {
          const v = ev?.get(san);
          return v === undefined ? undefined : you === 'w' ? v : -v;
        };
        const best = Math.max(...backs.map((m) => forYou(m.san) ?? -99999));
        const sound = backs.filter((m) => (forYou(m.san) ?? -99999) >= best - R.sound);
        const chosen = main.answer;
        if (sound.length >= 2 && sound.some((m) => keyOf(m) === keyOf(chosen))) {
          const takes: RuleTake[] = sound
            .filter((m) => keyOf(m) !== keyOf(chosen))
            .map((m) => {
              const q = queenTradeAfter(main, m, you);
              const sh = shareOf(main.node, m.san);
              if (q.trade && q.from && q.to) return { san: bare(m.san), text: `After ${bare(m.san)}, the queens come off (${pct(sh)} of the players take back this way).`, conds: [{ from: q.from, to: q.to, label: 'Queens trade', ok: false }] };
              const d = (forYou(chosen.san) ?? 0) - (forYou(m.san) ?? 0);
              return { san: bare(m.san), text: `${bare(m.san)} is ${d > 0 ? `${(d / 100).toFixed(1)} pawn worse for Stockfish` : 'as good for Stockfish'}; players take back this way in ${pct(sh)} of the games.` };
            });
          const share = shareOf(main.node, chosen.san);
          const rule: BoardRule = {
            kind: 'recapture',
            trigger: t.san,
            answer: bare(chosen.san),
            last: last(main),
            full: `!${t.san} => ${bare(chosen.san)}`,
            why: whyOf(main, [takes[0]?.conds ? `${bare(chosen.san)} keeps the queens on` : '']),
            share: `Taken back this way in ${pct(share)} of the games there`,
            takes
          };
          level2.push({
            id: newId(),
            kind: 'reaction2',
            name: `Reaction: !${t.san}`,
            info: `Two ways to take back: ${bare(chosen.san)}`,
            level: '2',
            boards: [boardFor(main, rule, [`!${t.san} => ${bare(chosen.san)}: two ways to take back.`, ...takes.map((x) => x.text), `After ${lineText(main.path)}.`])]
          });
          decisions.push(`!${t.san}: A (take back ${bare(chosen.san)}; also ${takes.map((x) => x.san).join(', ')})`);
          continue;
        }
      }
    }
    // B: the same answer in at least 80% of the positions.
    if (gw(gs[0]) / t.weight >= R.same) {
      const y = gs[0][0].answer;
      const share = shareOf(main.node, y.san);
      const rule: BoardRule = {
        kind: 'reaction',
        trigger: t.san,
        answer: bare(y.san),
        last: last(main),
        threats: threatsOf(main),
        conds: answerPins(main),
        full: `!${t.san} => ${bare(y.san)}`,
        why: whyOf(main, []),
        share: positions > 1 ? `The same answer in ${positions} positions (${pct(gw(gs[0]) / t.weight)} of the games)` : `Played in ${pct(share)} of the games there`
      };
      level2.push({
        id: newId(),
        kind: 'reaction2',
        name: `Reaction: !${t.san}`,
        info: `!${t.san} => ${bare(y.san)}${positions > 1 ? `, in ${positions} positions` : ''}`,
        level: '2',
        boards: [boardFor(main, rule, [`!${t.san} => ${bare(y.san)}${positions > 1 ? ` (the same in ${positions} positions: ${t.insts.map((i) => `after ${lineText(i.path)}`).slice(0, 3).join('; ')})` : ''}.`])]
      });
      decisions.push(`!${t.san}: B (${bare(y.san)} in ${pct(gw(gs[0]) / t.weight)})`);
      continue;
    }
    // C: at most 3 answers, each but the most played with a condition.
    // Answers played in less than 10% of the trigger's games are left out.
    const kept = gs.filter((g, k) => k === 0 || gw(g) / t.weight >= R.share).slice(0, R.maxBranches);
    if (kept.length === 1) {
      decisions.push(`!${t.san}: no reaction (${bare(kept[0][0].answer.san)} in ${pct(gw(kept[0]) / t.weight)}, the rest spread over answers under 10%)`);
      continue;
    }
    // Each lighter answer needs a condition that tells its positions apart
    // from those of the other answers; an answer without one is left out
    // (its positions stay in level 3). None: no reaction.
    let conds = new Map<number, Condition>();
    const dropped: string[] = [];
    for (let k = 1; k < kept.length; k++) {
      const others = kept.filter((_, j) => j !== k).flat();
      const c = conditionFor(kept[k], others, kept[k][0].answer, kept.filter((_, j) => j !== k).map((g) => g[0].answer), you, start);
      if (c) conds.set(k, c);
      else dropped.push(bare(kept[k][0].answer.san));
    }
    if (conds.size === 0 && kept.length === 2) {
      // The other way round: the most played answer with the condition.
      const c = conditionFor(kept[0], kept[1], kept[0][0].answer, [kept[1][0].answer], you, start);
      if (c) {
        conds = new Map([[0, c]]);
        dropped.length = 0;
      }
    }
    if (conds.size === 0) {
      decisions.push(`!${t.san}: no reaction (${kept.map((g) => bare(g[0].answer.san)).join(' / ')}: no condition from the list tells them apart)`);
      continue;
    }
    const keptIdx = [...kept.keys()].filter((k) => conds.has(k) || k === 0 || (conds.has(0) && k === 1));
    // The one with a condition first, "else" last.
    const order = keptIdx.sort((x, y) => (conds.has(y) ? 1 : 0) - (conds.has(x) ? 1 : 0) || x - y);
    const full = `!${t.san} => ${order.map((k) => (conds.has(k) ? `${bare(kept[k][0].answer.san)} ${conds.get(k)!.phrase}` : `else ${bare(kept[k][0].answer.san)}`)).join(' · ')}`;
    const boards: BoardSpec[] = order.map((k, n) => {
      const i = kept[k][0];
      // On the "else" board the other branches' conditions, not holding (red).
      const drawn = conds.has(k) ? [conds.get(k)!.draw(i)] : order.filter((j) => conds.has(j)).map((j) => conds.get(j)!.draw(i));
      const share = shareOf(i.node, i.answer.san);
      const rule: BoardRule = {
        kind: 'reaction',
        trigger: t.san,
        answer: bare(i.answer.san),
        last: last(i),
        threats: threatsOf(i),
        conds: [...drawn.flatMap((d) => d.conds), ...answerPins(i)].slice(0, 3),
        branch: { n: n + 1, of: order.length },
        full,
        ...(conds.has(k) ? { when: conds.get(k)!.phrase } : {}),
        why: whyOf(i, drawn.map((d) => d.sentence)),
        share: `Played in ${pct(share)} of the games there`
      };
      return boardFor(i, rule, [full, `Branch ${n + 1}: after ${lineText(i.path)}.`]);
    });
    level2.push({
      id: newId(),
      kind: 'reaction2',
      name: `Reaction: !${t.san}`,
      info: full,
      level: '2',
      boards
    });
    decisions.push(`!${t.san}: C (${full})${dropped.length ? ` (left out, no condition: ${dropped.join(', ')})` : ''}`);
  }

  // ----- level 3: per piece -----
  const level3: CardSpec[] = [];
  onProgress?.('Level 3: where each piece goes…');
  type Go = { to: string; san: string; insts: (Instance & { node: TreeNode })[]; weight: number };
  const homes = Object.entries(start.pieces).filter(([, p]) => p && p[0] === you && 'NBQ'.includes(p[1])).map(([sq]) => sq);
  for (const home of homes) {
    const code = start.pieces[home]!;
    const goes = new Map<string, Go>();
    // The first move of this piece in each variant (following your moves).
    const visit = (n: TreeNode, sq: string | null) => {
      if (sq === null) return;
      if (n.own) {
        if (n.own.move.from === sq) {
          const prev = n.path[n.path.length - 1];
          if (prev) {
            const g = goes.get(n.own.move.to) ?? { to: n.own.move.to, san: bare(n.own.move.san), insts: [], weight: 0 };
            g.insts.push({ before: n.state, state: n.state, path: n.path, answer: n.own.move, weight: n.weight, node: n });
            g.weight += n.weight;
            goes.set(n.own.move.to, g);
          }
          return;
        }
        visit(n.own.node, sq);
      }
      for (const c of n.opp) visit(c.node, c.move.to === sq ? null : sq);
    };
    visit(tree, home);
    if (goes.size === 0) continue;
    const all = [...goes.values()].sort((x, y) => y.weight - x.weight);
    const pieceW = all.reduce((t, g) => t + g.weight, 0);
    // A piece that moves in less than 10% of the games (in the main variants) gets no card.
    if (pieceW < R.share) {
      decisions.push(`${code[1] === 'Q' ? 'Your queen' : `The piece on ${home}`}: no card (it moves in ${pct(pieceW)} of the games)`);
      continue;
    }
    const list = all.filter((g, k) => k === 0 || g.weight / pieceW >= R.share).slice(0, R.maxPieceSquares);
    for (const g of list) g.insts.sort((x, y) => y.weight - x.weight);
    const name = code[1] === 'B' ? `Your ${BISHOP_NAME(home)} bishop` : code[1] === 'Q' ? 'Your queen' : `Your knight on ${home}`;
    // Conditions: every square but the most played one.
    const conds = new Map<string, Condition>();
    for (const g of list.slice(1)) {
      const others = list.filter((x) => x !== g).flatMap((x) => x.insts);
      const c = conditionFor(g.insts, others, g.insts[0].answer, list.filter((x) => x !== g).map((x) => x.insts[0].answer), you, start);
      if (c) conds.set(g.to, c);
    }
    const shown = list.filter((g, k) => k === 0 || conds.has(g.to));
    const order = [...shown.slice(1), shown[0]];
    const boards: BoardSpec[] = order.map((g, n) => {
      const i = g.insts[0];
      const c = conds.get(g.to);
      const d = c ? c.draw(i) : null;
      const prev = i.path[i.path.length - 1];
      const rule: BoardRule = {
        kind: 'piece',
        trigger: bare(prev.san),
        answer: g.san,
        title: name,
        last: [prev.from, prev.to],
        conds: d ? d.conds : [],
        branch: { n: n + 1, of: order.length },
        when: c ? c.phrase : order.length > 1 ? 'else' : 'always',
        why: d ? `${d.sentence}.` : order.length > 1 ? `In the other main variants.` : `Its square in the main variants where it moves (${pct(g.weight / pieceW)} of them).`,
        share: `Played in ${pct(shareOf(i.node, i.answer.san))} of the games there`
      };
      return {
        id: newId(),
        kind: 'plan',
        path: i.path,
        final: i.state,
        text: [`${name}: ${g.san} ${c ? c.phrase : order.length > 1 ? '(else)' : '(always)'}.`, `After ${lineText(i.path)}.`, `Source: ${source}`].join('\n'),
        arrows: [{ from: i.answer.from, to: i.answer.to, color: 'green' }],
        circles: [],
        rule
      };
    });
    if (order.length > 1) {
      // The summary: every square to draw from the opening's start, with its condition.
      const routes: PieceRoute = {
        square: home,
        routes: order.map((g) => ({ to: g.to, san: g.san, when: conds.get(g.to)?.phrase ?? 'else', label: conds.get(g.to)?.short ?? 'else', share: pct(g.weight), color: 'green' }))
      };
      boards.push({
        id: newId(),
        kind: 'plan',
        path: [],
        final: start,
        text: [`Where ${name.replace(/^Your/, 'your')} goes, per main variant:`, ...order.map((g) => `${g.san} ${conds.get(g.to)?.phrase ?? '(else)'} (${pct(g.weight)} of the games)`), `Source: ${source}`].join('\n'),
        arrows: order.map((g) => ({ from: home, to: g.to, color: 'green' })),
        circles: [],
        pieceRoutes: [routes]
      });
    }
    level3.push({
      id: newId(),
      kind: 'piece',
      name,
      info: order.map((g) => `${g.san}${conds.get(g.to) ? ` ${conds.get(g.to)!.short}` : order.length > 1 ? ' else' : ''}`).join(' · '),
      level: '3',
      boards
    });
    decisions.push(`${name}: ${order.map((g) => `${g.san} ${conds.get(g.to)?.phrase ?? (order.length > 1 ? 'else' : 'always')}`).join(', ')}${list.length > shown.length ? ` (left out, no condition: ${list.filter((g) => !shown.includes(g)).map((g) => g.san).join(', ')})` : ''}`);
  }
  return { level2, level3, tree, decisions };
}

// The level 1 card: the moves from the standard start to the opening's start.
export async function movesCard(setup: Move[], yourColor: Side, fetcher: (fen: string) => Promise<ExplorerResult>, newId: () => string, source: string): Promise<CardSpec | null> {
  if (setup.length === 0) return null;
  const std = createGameState(startingPosition(), 'w');
  const line = lineOf(std, setup);
  if (!line) return null;
  const numbered = (sans: string[]) => sans.map((san, i) => `${i % 2 === 0 ? `${i / 2 + 1}.` : ''}${san}`).join(' ');
  const shares: string[] = [];
  let st = std;
  for (const [i, m] of setup.entries()) {
    if (st.turn !== yourColor) {
      const res = await fetcher(fenOf(st)).catch(() => null);
      const total = res?.moves.reduce((t, x) => t + x.games, 0) ?? 0;
      const games = res?.moves.find((x) => bare(x.san) === bare(m.san))?.games ?? 0;
      if (total > 0) shares.push(`${i % 2 === 0 ? `${i / 2 + 1}.` : `${Math.floor(i / 2) + 1}...`}${m.san} ${pct(games / total)}`);
    }
    const r = play(st, m);
    if (!r) return null;
    st = r.next;
  }
  return {
    id: newId(),
    kind: 'moves',
    name: 'The moves',
    level: '1',
    info: `The moves to the opening's start, ${numbered(setup.map((m) => m.san))}`,
    boards: [
      {
        id: newId(),
        kind: 'reactions',
        fromStandard: true,
        path: [],
        start: std,
        line,
        text: [`The moves to the opening's start: ${numbered(setup.map((m) => m.san))}.`, shares.length ? `How often the opponent plays them: ${shares.join(', ')}.` : '', `Source: ${source}`].filter(Boolean).join('\n')
      }
    ]
  };
}

// isSquareAttacked is re-exported for the tests of the conditions.
export { isSquareAttacked };
