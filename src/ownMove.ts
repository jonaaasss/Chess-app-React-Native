// Which move is "yours" in a position: one rule for Generate plan, Variations
// (and Add variations) and the Opening map, so they never pick different
// moves in the same position.
//  1. Candidates: your moves played in at least 15% of the games (and at
//     least `minGames` games). None: the caller decides (no move).
//  2. Database: the most played candidate, unless one played at least half as
//     often scores at least 4 percentage points better for you.
//  3. Stockfish as referee: among the candidates played at least half as often
//     as the most played one, Stockfish's best is taken when it is at least
//     0.5 pawn better for you than the move from step 2.
// A move on one of your boards (Add variations) always wins (`yours`).
// With Stockfish (Jonas, 2026-12-31, levels v2; the explorer at your rating,
// lichessExplorer.ts) the rule is instead: your moves with at least 30 games
// and 10% of the games there; Stockfish drops those more than 0.3 pawn worse
// than the best of them; of the rest the one that scores best for you at
// your rating is yours (`why` 'most' when that is the most played one, else
// 'score'). Steps 2 and 3 above are the rule without Stockfish.
import { toFen } from './chess';
import { moveForSan, type ExplorerMove, type ExplorerResult } from './lichessExplorer';
import type { GameState } from './chessEngine';

export const OWN_MOVE_RULE = { minShare: 0.15, nearly: 0.5, betterScore: 0.04, engineMargin: 50 };
// The rule with Stockfish (levels v2).
export const RATED_MOVE_RULE = { minGames: 30, minShare: 0.1, sound: 30 };
// Generate plan's plan consistency: a popular move you already play in other
// lines is taken when Stockfish finds it at most this much (centipawns)
// worse than the rule's move.
export const PLAN_MARGIN = 10;

export type OwnMoveWhy = 'most' | 'score' | 'engine' | 'yours' | 'plan';

// Centipawns from White's point of view per move (UCI "e7e5"); a missing
// move was not evaluated. Null when the engine could not answer.
export type EngineEval = (fen: string, state: GameState, moves: string[]) => Promise<Map<string, number> | null>;

export interface OwnMovePick {
  move: ExplorerMove;
  why: OwnMoveWhy;
  // The other move worth mentioning: the most played one when another was
  // chosen, else the strongest candidate played at least half as often.
  alt?: ExplorerMove;
  // Stockfish's evaluations (White's point of view) when it was asked.
  evals?: Map<string, number>;
}

export function scoreFor(m: { white: number; draws: number; black: number }, color: 'w' | 'b'): number {
  const g = m.white + m.draws + m.black;
  return g ? ((color === 'w' ? m.white : m.black) + m.draws / 2) / g : 0;
}

export function uciOf(state: GameState, san: string): string | null {
  const mv = moveForSan(state, san);
  return mv ? `${mv.from}${mv.to}${mv.promotion ? mv.promotion.toLowerCase() : ''}` : null;
}

// Stockfish's answers for this session, so a rescan doesn't ask again.
const evalCache = new Map<string, Map<string, number>>();

// Stockfish's evaluation (White's point of view) of these moves in this
// position, by SAN; null when it could not answer. Cached for the session.
export async function engineEvalsFor(state: GameState, sans: string[], engine: EngineEval): Promise<Map<string, number> | null> {
  const ucis = sans.map((san) => uciOf(state, san));
  if (!ucis.every((u): u is string => !!u)) return null;
  const fen = toFen(state.pieces, state.turn, state.castling, state.enPassant);
  const key = `${fen}|${[...ucis].sort().join(',')}`;
  let got: Map<string, number> | null | undefined = evalCache.get(key);
  if (!got) {
    got = await engine(fen, state, ucis as string[]).catch(() => null);
    if (got && ucis.every((u) => got!.has(u as string))) evalCache.set(key, got);
  }
  if (!got) return null;
  return new Map(sans.map((san, i) => [san, got!.get(ucis[i] as string)]).filter((e): e is [string, number] => e[1] !== undefined));
}

export async function pickOwnMove(
  res: ExplorerResult,
  state: GameState,
  yourColor: 'w' | 'b',
  minGames: number,
  options: { yours?: string; engine?: EngineEval } = {}
): Promise<OwnMovePick | null> {
  const yours = options.yours ? res.moves.find((m) => m.san === options.yours) : undefined;
  if (yours) return { move: yours, why: 'yours', alt: res.moves.find((m) => m !== yours) };
  if (options.engine) {
    const rated = await pickRatedMove(res, state, yourColor, minGames, options.engine);
    if (rated) return rated;
  }
  const candidates = res.moves.filter((m) => m.games >= Math.max(minGames, res.games * OWN_MOVE_RULE.minShare));
  if (candidates.length === 0) return null;
  const most = candidates[0];
  let pick = most;
  let why: OwnMoveWhy = 'most';
  for (const c of candidates.slice(1)) {
    if (c.games >= pick.games * OWN_MOVE_RULE.nearly && scoreFor(c, yourColor) >= scoreFor(pick, yourColor) + OWN_MOVE_RULE.betterScore) {
      pick = c;
      why = 'score';
    }
  }
  const pool = candidates.filter((c) => c.games >= most.games * OWN_MOVE_RULE.nearly);
  if (!pool.includes(pick)) pool.push(pick);
  let evals: Map<string, number> | undefined;
  if (options.engine && pool.length >= 2) {
    {
      const got = await engineEvalsFor(state, pool.map((m) => m.san), options.engine);
      if (got) {
        evals = got;
        const forYou = (san: string) => {
          const v = evals!.get(san);
          return v === undefined ? undefined : yourColor === 'w' ? v : -v;
        };
        const best = pool.filter((m) => forYou(m.san) !== undefined).sort((a, b) => forYou(b.san)! - forYou(a.san)!)[0];
        const pickEval = forYou(pick.san);
        if (best && best !== pick && pickEval !== undefined && forYou(best.san)! >= pickEval + OWN_MOVE_RULE.engineMargin) {
          pick = best;
          why = 'engine';
        }
      }
    }
  }
  const alt = why === 'most' ? pool.filter((m) => m !== pick).sort((a, b) => b.games - a.games)[0] : most;
  return { move: pick, why, ...(alt ? { alt } : {}), ...(evals ? { evals } : {}) };
}

// The rule with Stockfish: the sound moves (at most 0.3 pawn worse than the
// best of the played ones), the best scoring of them. Null when no move has
// enough games or Stockfish could not answer (the database rule then decides).
export async function pickRatedMove(res: ExplorerResult, state: GameState, yourColor: 'w' | 'b', minGames: number, engine: EngineEval): Promise<OwnMovePick | null> {
  const total = res.moves.reduce((t, m) => t + m.games, 0) || 1;
  const cands = res.moves.filter((m) => m.games >= Math.max(minGames, RATED_MOVE_RULE.minGames) && m.games / total >= RATED_MOVE_RULE.minShare);
  if (cands.length === 0) return null;
  const most = cands[0];
  if (cands.length === 1) return { move: most, why: 'most' };
  const evals = await engineEvalsFor(state, cands.map((m) => m.san), engine);
  if (!evals || evals.size === 0) return null;
  const forYou = (san: string) => {
    const v = evals.get(san);
    return v === undefined ? undefined : yourColor === 'w' ? v : -v;
  };
  const judged = cands.filter((m) => forYou(m.san) !== undefined);
  if (judged.length === 0) return null;
  const best = Math.max(...judged.map((m) => forYou(m.san)!));
  const sound = judged.filter((m) => forYou(m.san)! >= best - RATED_MOVE_RULE.sound);
  const pick = [...sound].sort((a, b) => scoreFor(b, yourColor) - scoreFor(a, yourColor) || b.games - a.games)[0];
  const alt = pick === most ? sound.filter((m) => m !== pick).sort((a, b) => b.games - a.games)[0] ?? judged.find((m) => m !== pick) : most;
  return { move: pick, why: pick === most ? 'most' : 'score', ...(alt ? { alt } : {}), evals };
}

// The sound moves of the rule with Stockfish (at least 30 games and 10%, at
// most 0.3 pawn worse than the best of them), most played first. Null when
// Stockfish could not answer. levelRules.ts picks among them the move you
// already play elsewhere (the same piece from the same square to the same square).
export async function soundMoves(res: ExplorerResult, state: GameState, yourColor: 'w' | 'b', minGames: number, engine: EngineEval): Promise<ExplorerMove[] | null> {
  const total = res.moves.reduce((t, m) => t + m.games, 0) || 1;
  const cands = res.moves.filter((m) => m.games >= Math.max(minGames, RATED_MOVE_RULE.minGames) && m.games / total >= RATED_MOVE_RULE.minShare);
  if (cands.length <= 1) return cands;
  const evals = await engineEvalsFor(state, cands.map((m) => m.san), engine);
  if (!evals || evals.size === 0) return null;
  const forYou = (san: string) => {
    const v = evals.get(san);
    return v === undefined ? undefined : yourColor === 'w' ? v : -v;
  };
  const judged = cands.filter((m) => forYou(m.san) !== undefined);
  if (judged.length === 0) return null;
  const best = Math.max(...judged.map((m) => forYou(m.san)!));
  return judged.filter((m) => forYou(m.san)! >= best - RATED_MOVE_RULE.sound);
}

// The referee from a running engine (`useStockfishEngine`): one search limited
// to the candidate moves (UCI searchmoves), depth 12, at most 15 s.
type LineLike = { from: string; to: string; promotion?: string; cp: number | null; mate: number | null };
export function engineEvaluator(
  analyzeOnce: (fen: string, turn: 'w' | 'b', options: { searchMoves?: string[]; depth?: number; timeoutMs?: number }) => Promise<LineLike[]>,
  onAsk?: () => void
): EngineEval {
  return async (fen, state, moves) => {
    onAsk?.();
    const lines = await analyzeOnce(fen, state.turn, { searchMoves: moves, depth: 12, timeoutMs: 15000 });
    const out = new Map<string, number>();
    for (const l of lines) {
      const uci = `${l.from}${l.to}${l.promotion ? l.promotion.toLowerCase() : ''}`;
      const v = lineCp(l);
      if (moves.includes(uci) && v !== undefined) out.set(uci, v);
    }
    return out.size ? out : null;
  };
}

// "+0.8", "−0.6", "#3" (White's point of view, as in the board editor).
export function evalText(cp: number | undefined): string {
  if (cp === undefined) return '?';
  if (Math.abs(cp) >= 90000) return `${cp > 0 ? '' : '−'}#${100000 - Math.abs(cp)}`;
  const v = (cp / 100).toFixed(1);
  return cp > 0 ? `+${v}` : cp < 0 ? `−${v.slice(1)}` : '0.0';
}

// An engine line's value in centipawns from White's point of view (mate as
// ±100000 minus the moves to mate).
export function lineCp(line: { cp: number | null; mate: number | null }): number | undefined {
  if (line.mate !== null) return line.mate > 0 ? 100000 - line.mate : -100000 - line.mate;
  return line.cp ?? undefined;
}
