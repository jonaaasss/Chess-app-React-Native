// The "No …" card of Variations by name (e.g. "No Maróczy Bind"): every
// opponent move that leaves the chosen named lines, with the move you play
// there instead.
// - The trunk: every position on the chosen lines from the opening's start
//   (their shared moves) up to each line's end. Positions are compared, not
//   move orders, so 2...g6 3.d4 cxd4 4.Nxd4 Nc6 counts as the Accelerated
//   Dragon (same position).
// - Walk the trunk: on your move the lines' own move; on the opponent's move
//   every move in at least `minShare` of the games from the start (and
//   `minGames` games). One that lands on the trunk again goes on; any other is
//   a deviation.
// - A deviation that, with your usual moves (ownMove.ts) and the opponent's
//   popular replies (at least 15% there), gets back onto the trunk within
//   `look` of your moves in most lines (at least half) is a transposition,
//   not a deviation; less often (at least 15%) it is noted ("It can still
//   become …").
// - Your move after a deviation: the shared rule (ownMove.ts), with
//   Stockfish as referee when given.
import { toFen } from './chess';
import { makeMove, type GameState } from './chessEngine';
import { moveForSan, type ExplorerResult } from './lichessExplorer';
import { pickOwnMove, type EngineEval, type OwnMoveWhy } from './ownMove';
import { playLine, type NamedLine } from './openingNames';
import type { BoardMove, OpeningStartPosition, PromotionPiece } from './types';

export interface Deviation {
  moves: BoardMove[]; // from the standard start up to and including the opponent's move
  state: GameState; // the position after it
  sans: string[]; // the moves from the opening's start up to it
  share: number; // of the games from the opening's start
  answer: { from: string; to: string; promotion?: PromotionPiece; san: string; share: number; why: OwnMoveWhy };
  transposes?: { name: string; via: string[]; share: number };
}

export interface DeviationOptions {
  minShare: number;
  minGames: number;
  maxRequests: number;
  look: number; // your moves looked ahead for a transposition
  maxDeviations: number;
}

export const DEVIATION_OPTIONS: DeviationOptions = { minShare: 0.02, minGames: 30, maxRequests: 160, look: 2, maxDeviations: 8 };

// Position key without the en-passant square and move counters, so move
// orders meet.
const keyOf = (st: GameState) => toFen(st.pieces, st.turn, st.castling, null).split(' ').slice(0, 3).join(' ');

function boardMove(mv: { from: string; to: string; promotion?: PromotionPiece }, next: GameState): BoardMove {
  return {
    from: mv.from,
    to: mv.to,
    promotion: mv.promotion,
    piecesAfter: next.pieces,
    turnAfter: next.turn,
    castlingAfter: next.castling,
    enPassantAfter: next.enPassant,
    arrowsAfter: [],
    circlesAfter: []
  };
}

function play(st: GameState, san: string): { next: GameState; bm: BoardMove; san: string; mv: { from: string; to: string; promotion?: PromotionPiece } } | null {
  const mv = moveForSan(st, san);
  if (!mv) return null;
  try {
    const r = makeMove(st, mv.from, mv.to, mv.promotion);
    return { next: r.next, bm: boardMove(mv, r.next), san: r.san, mv };
  } catch {
    return null;
  }
}

export async function findDeviations(
  base: OpeningStartPosition,
  names: { line: NamedLine; label: string }[],
  yourColor: 'w' | 'b',
  fetcher: (fen: string) => Promise<ExplorerResult>,
  referee: EngineEval | undefined,
  onProgress?: (text: string) => void,
  cancelled?: () => boolean,
  opts: DeviationOptions = DEVIATION_OPTIONS
): Promise<Deviation[]> {
  const basePly = base.setupMoves.length;
  // The trunk, your moves on it, the lines' ends, and which name a position belongs to.
  const trunk = new Set<string>();
  const ends = new Set<string>();
  const yourNext = new Map<string, Set<string>>();
  const nameAt = new Map<string, string>();
  for (const { line, label } of names) {
    const p = playLine(line.sans);
    if (!p) continue;
    for (let i = basePly; i < p.states.length; i++) {
      const k = keyOf(p.states[i]);
      if (i >= basePly + 1 || !nameAt.has(k)) nameAt.set(k, label);
      if (i === p.states.length - 1) {
        ends.add(k);
        continue;
      }
      trunk.add(k);
      if (p.states[i].turn === yourColor) yourNext.set(k, new Set([...(yourNext.get(k) ?? []), p.sans[i]]));
    }
  }
  const onTrunk = (st: GameState) => trunk.has(keyOf(st)) || ends.has(keyOf(st));

  let requests = 0;
  async function explore(st: GameState): Promise<ExplorerResult | null> {
    if (requests >= opts.maxRequests || cancelled?.()) return null;
    requests += 1;
    onProgress?.(`Looking for the moves that leave your variations… ${requests} positions`);
    try {
      return await fetcher(toFen(st.pieces, st.turn, st.castling, st.enPassant));
    } catch {
      return null;
    }
  }
  async function yourMove(st: GameState) {
    const res = await explore(st);
    if (!res || res.games < opts.minGames) return null;
    const pick = await pickOwnMove(res, st, yourColor, opts.minGames, { engine: referee });
    const move = pick?.move ?? (res.moves[0] && res.moves[0].games >= opts.minGames ? res.moves[0] : undefined);
    if (!move) return null;
    const p = play(st, move.san);
    return p ? { ...p, share: move.games / res.games, why: pick?.why ?? ('most' as OwnMoveWhy) } : null;
  }

  // Whether the line gets back onto the trunk: the share of the lines that do,
  // and the most common way.
  async function lookahead(st: GameState, left: number, via: string[], w: number, acc: { hit: number; best?: { name: string; via: string[]; share: number } }) {
    const res = await explore(st);
    if (!res || res.games < opts.minGames) return;
    for (const m of res.moves) {
      const share = m.games / res.games;
      if (share < 0.15 || m.games < opts.minGames) continue;
      const p = play(st, m.san);
      if (!p) continue;
      const wk = w * share;
      const path = [...via, p.san];
      if (onTrunk(p.next)) {
        acc.hit += wk;
        if (!acc.best || wk > acc.best.share) acc.best = { name: nameAt.get(keyOf(p.next)) ?? '', via: path, share: wk };
        continue;
      }
      if (left <= 0) continue;
      const mine = await yourMove(p.next);
      if (!mine) continue;
      if (onTrunk(mine.next)) {
        acc.hit += wk;
        if (!acc.best || wk > acc.best.share) acc.best = { name: nameAt.get(keyOf(mine.next)) ?? '', via: [...path, mine.san], share: wk };
        continue;
      }
      await lookahead(mine.next, left - 1, [...path, mine.san], wk, acc);
    }
  }

  type Task = { st: GameState; w: number; moves: BoardMove[]; sans: string[] };
  const baseState: GameState = { pieces: base.pieces, turn: base.turn, castling: base.castling, enPassant: base.enPassant };
  const queue: Task[] = [{ st: baseState, w: 1, moves: base.setupMoves, sans: [] }];
  const seen = new Set<string>();
  const found: (Task & { trigger: string })[] = [];
  while (queue.length > 0) {
    if (cancelled?.()) return [];
    queue.sort((a, b) => b.w - a.w);
    const t = queue.shift()!;
    const k = keyOf(t.st);
    if (ends.has(k) || seen.has(k)) continue;
    seen.add(k);
    if (t.st.turn === yourColor) {
      for (const san of yourNext.get(k) ?? []) {
        const p = play(t.st, san);
        if (p) queue.push({ st: p.next, w: t.w, moves: [...t.moves, p.bm], sans: [...t.sans, p.san] });
      }
      continue;
    }
    const res = await explore(t.st);
    if (!res || res.games < opts.minGames) continue;
    for (const m of res.moves) {
      const w = (t.w * m.games) / res.games;
      if (m.games < opts.minGames || w < opts.minShare) continue;
      const p = play(t.st, m.san);
      if (!p) continue;
      const next: Task = { st: p.next, w, moves: [...t.moves, p.bm], sans: [...t.sans, p.san] };
      if (onTrunk(p.next)) queue.push(next);
      else found.push({ ...next, trigger: p.san });
    }
  }

  const out: Deviation[] = [];
  for (const d of found.sort((a, b) => b.w - a.w)) {
    if (cancelled?.()) return [];
    if (out.length >= opts.maxDeviations) break;
    const mine = await yourMove(d.st);
    if (!mine) continue;
    // Back onto the trunk right away, or later in most lines: a transposition.
    if (onTrunk(mine.next)) continue;
    const acc: { hit: number; best?: { name: string; via: string[]; share: number } } = { hit: 0 };
    await lookahead(mine.next, opts.look - 1, [mine.san], 1, acc);
    if (acc.hit >= 0.5) continue;
    out.push({
      moves: d.moves,
      state: d.st,
      sans: d.sans,
      share: d.w,
      answer: { ...mine.mv, san: mine.san, share: mine.share, why: mine.why },
      ...(acc.best && acc.best.share >= 0.15 ? { transposes: acc.best } : {})
    });
  }
  return out;
}
