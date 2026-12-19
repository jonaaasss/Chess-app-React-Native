// Level 3a (Jonas, 2026-12-19): your answers to a forcing try, followed
// until the move you play no longer matters much. A line goes on at your move
// as long as one move is clearly the best: Stockfish rates it at least
// `need` better than every other move of the position's set (the moves
// played in at least `minShare` of the games there and Stockfish's top
// lines). Without an evaluation the games decide: the best-scoring move,
// with at least `winGames` games, scores at least `winGap` better for you
// than every other move with that many games. Opponent moves: those reached
// in at least `oppShare` of all games (the main one when it has at least
// half of the games there).
import { makeMove, type GameState } from './chessEngine';
import type { ExplorerResult } from './lichessExplorer';
import { moveForSan } from './lichessExplorer';
import type { LineMove } from './importOpening';
import { engineLinesFor, type EngineLines } from './planMaker';
import { toFen } from './chess';

export interface CriticalOptions {
  need: number; // centipawns: how much better the one move must be
  minShare: number; // your moves counted: played at least this often there
  oppShare: number; // opponent moves followed: at least this share of all games
  minGames: number; // a position with fewer games ends the line
  maxOwn: number; // at most this many of your moves
  maxPositions: number; // explorer positions per line
  winGames: number; // without Stockfish: games each move needs
  winGap: number; // without Stockfish: how much better it must score
}

export const DEFAULT_CRITICAL_OPTIONS: CriticalOptions = {
  need: 30,
  minShare: 0.1,
  oppShare: 0.1,
  minGames: 30,
  maxOwn: 8,
  maxPositions: 40,
  winGames: 300,
  winGap: 0.05
};

export interface CriticalStop {
  path: string[]; // SAN from the line's start to the position where it ends (your move)
  close: { san: string; cp?: number; score?: number }[]; // the moves about as good there
  reason: 'close' | 'depth' | 'games';
}

export interface CriticalResult {
  line: LineMove[];
  stops: CriticalStop[];
  evaluated: number; // positions Stockfish judged
}

interface Cand {
  san: string;
  from: string;
  to: string;
  promotion?: LineMove['promotion'];
  games: number;
  score: number | null; // for you, 0–1
  cp: number | null; // for you
}

const uci = (m: { from: string; to: string; promotion?: string }) => `${m.from}${m.to}${m.promotion ? m.promotion.toLowerCase() : ''}`;

// The one move that is clearly best here, or null (with the close moves).
async function clearlyBest(
  state: GameState,
  res: ExplorerResult,
  yourColor: 'w' | 'b',
  engine: EngineLines | undefined,
  opts: CriticalOptions
): Promise<{ pick: Cand | null; close: Cand[]; evaluated: boolean }> {
  const total = res.moves.reduce((t, m) => t + m.games, 0) || 1;
  const sign = yourColor === 'w' ? 1 : -1;
  const cands = new Map<string, Cand>();
  for (const m of res.moves) {
    if (m.games / total < opts.minShare) continue;
    const mv = moveForSan(state, m.san);
    if (!mv) continue;
    const mine = yourColor === 'w' ? m.white : m.black;
    cands.set(uci(mv), { san: m.san, ...mv, games: m.games, score: m.games ? (mine + m.draws / 2) / m.games : null, cp: null });
  }
  const lines = engine ? await engineLinesFor(engine, state).catch(() => null) : null;
  if (lines && lines.length > 0) {
    for (const l of lines.slice(0, 3)) {
      const k = uci(l);
      const c = cands.get(k);
      if (c) c.cp = l.cp * sign;
      else {
        try {
          const san = makeMove(state, l.from, l.to, l.promotion).san;
          cands.set(k, { san, from: l.from, to: l.to, promotion: l.promotion, games: 0, score: null, cp: l.cp * sign });
        } catch {
          // An engine move the app can't play: left out.
        }
      }
    }
    // A played move outside Stockfish's top lines: searched on its own.
    const missing = [...cands.entries()].filter(([, c]) => c.cp === null).map(([k]) => k);
    if (missing.length > 0) {
      const extra = await engineLinesFor(engine!, state, missing).catch(() => null);
      for (const l of extra ?? []) {
        const c = cands.get(uci(l));
        if (c && c.cp === null) c.cp = l.cp * sign;
      }
    }
    const judged = [...cands.values()].filter((c) => c.cp !== null).sort((a, b) => b.cp! - a.cp!);
    if (judged.length === 0) return { pick: null, close: [], evaluated: true };
    const best = judged[0];
    const close = judged.slice(1).filter((c) => best.cp! - c.cp! < opts.need);
    return { pick: close.length === 0 ? best : null, close: close.length ? [best, ...close] : [], evaluated: true };
  }
  // No evaluation: the games decide.
  const counted = [...cands.values()].filter((c) => c.games >= opts.winGames && c.score !== null).sort((a, b) => b.score! - a.score!);
  const all = [...cands.values()];
  if (all.length === 1 && all[0].games > 0) return { pick: all[0], close: [], evaluated: false };
  if (counted.length === 0) return { pick: null, close: all, evaluated: false };
  const best = counted[0];
  const close = counted.slice(1).filter((c) => best.score! - c.score! < opts.winGap);
  const thin = all.filter((c) => c !== best && c.games < opts.winGames);
  if (close.length > 0 || thin.length > 0) return { pick: null, close: [best, ...close, ...thin], evaluated: false };
  return { pick: best, close: [], evaluated: false };
}

// The line from `start` (the opponent to move) over the opponent's `first`
// moves; `weight` = the share of all games at `start`.
export async function criticalLine(
  start: GameState,
  first: { san: string; from: string; to: string; promotion?: LineMove['promotion'] }[],
  weight: number,
  yourColor: 'w' | 'b',
  fetcher: (fen: string) => Promise<ExplorerResult>,
  engine: EngineLines | undefined,
  opts: CriticalOptions = DEFAULT_CRITICAL_OPTIONS,
  cancelled?: () => boolean
): Promise<CriticalResult> {
  let positions = 0;
  let evaluated = 0;
  const stops: CriticalStop[] = [];
  const fenOf = (s: GameState) => toFen(s.pieces, s.turn, s.castling, s.enPassant);

  const rec = async (state: GameState, w: number, own: number, path: string[]): Promise<LineMove[]> => {
    if (cancelled?.() || positions >= opts.maxPositions) return [];
    positions += 1;
    let res: ExplorerResult;
    try {
      res = await fetcher(fenOf(state));
    } catch {
      return [];
    }
    const total = res.moves.reduce((t, m) => t + m.games, 0);
    if (total < opts.minGames) {
      if (state.turn === yourColor) stops.push({ path, close: [], reason: 'games' });
      return [];
    }
    if (state.turn === yourColor) {
      if (own >= opts.maxOwn) {
        stops.push({ path, close: [], reason: 'depth' });
        return [];
      }
      const { pick, close, evaluated: ev } = await clearlyBest(state, res, yourColor, engine, opts);
      if (ev) evaluated += 1;
      if (!pick) {
        stops.push({ path, close: close.map((c) => ({ san: c.san, ...(c.cp !== null ? { cp: c.cp } : {}), ...(c.score !== null ? { score: c.score } : {}) })), reason: 'close' });
        return [];
      }
      let next: GameState;
      let san: string;
      try {
        const r = makeMove(state, pick.from, pick.to, pick.promotion);
        next = r.next;
        san = r.san;
      } catch {
        return [];
      }
      const share = pick.games / total;
      return [{ san, from: pick.from, to: pick.to, promotion: pick.promotion, after: next, children: await rec(next, w * (share || 1), own + 1, [...path, san]) }];
    }
    const kids = res.moves
      .map((m) => ({ m, mv: moveForSan(state, m.san), share: m.games / total }))
      .filter((k): k is { m: typeof k.m; mv: NonNullable<typeof k.mv>; share: number } => !!k.mv)
      .sort((a, b) => b.share - a.share);
    let pick = kids.filter((k) => w * k.share >= opts.oppShare);
    if (pick.length === 0 && kids[0] && kids[0].share >= 0.5) pick = [kids[0]];
    const out: LineMove[] = [];
    for (const k of pick) {
      let next: GameState;
      let san: string;
      try {
        const r = makeMove(state, k.mv.from, k.mv.to, k.mv.promotion);
        next = r.next;
        san = r.san;
      } catch {
        continue;
      }
      out.push({ san, from: k.mv.from, to: k.mv.to, promotion: k.mv.promotion, after: next, children: await rec(next, w * k.share, own, [...path, san]) });
    }
    return out;
  };

  const line: LineMove[] = [];
  let res: ExplorerResult | null = null;
  try {
    res = await fetcher(fenOf(start));
  } catch {
    res = null;
  }
  const total = res ? res.moves.reduce((t, m) => t + m.games, 0) : 0;
  for (const f of first) {
    let next: GameState;
    let san: string;
    try {
      const r = makeMove(start, f.from, f.to, f.promotion);
      next = r.next;
      san = r.san;
    } catch {
      continue;
    }
    const games = res?.moves.find((m) => m.san.replace(/[+#]$/, '') === san.replace(/[+#]$/, ''))?.games ?? 0;
    const share = total ? games / total : 1;
    line.push({ san, from: f.from, to: f.to, promotion: f.promotion, after: next, children: await rec(next, weight * share, 0, [san]) });
  }
  return { line, stops, evaluated };
}

// "Ends where your move no longer matters much: after 9.b3, g6 (0.0) and Bb7 (−0.1) are about as good."
export function stopText(stop: CriticalStop, moveNo: (i: number) => string): string {
  const at = stop.path.length ? `after ${moveNo(stop.path.length - 1)}${stop.path[stop.path.length - 1]}` : 'here';
  if (stop.reason !== 'close' || stop.close.length === 0) return '';
  const fmt = (c: CriticalStop['close'][number]) =>
    c.cp !== undefined ? `${c.san} (${c.cp >= 0 ? '+' : '−'}${(Math.abs(c.cp) / 100).toFixed(1)})` : c.score !== undefined ? `${c.san} (scores ${Math.round(c.score * 100)}%)` : c.san;
  return `The line ends where your move no longer matters much: ${at}, ${stop.close.slice(0, 3).map(fmt).join(', ')} are about as good.`;
}
