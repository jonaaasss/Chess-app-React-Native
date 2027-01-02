// The common shape of a generated (or hand-made) opening for the evaluation:
// cards and boards with their moves as SAN from the standard start, close to
// the import format (docs/IMPORT_REGELS.md), plus `belongsTo` for Generate
// plan's hidden reactions.
import { startingPosition } from '../../src/chess';
import { createGameState, makeMove, type GameState } from '../../src/chessEngine';
import type { LineMove } from '../../src/importOpening';
import type { Arrow, BoardCompare, BoardGhosts, BoardRule, BoardSheet, CardLevel, Circle, PieceRoute } from '../../src/types';

export type GenArrow = Arrow & { link?: string; linkBoard?: number };

export interface GenBoard {
  moves: string[]; // SAN from the standard start to the board's position
  text: string;
  arrows: GenArrow[];
  circles: Circle[];
  line?: string; // Reactions boards: the recorded line, PGN-style with (variations)
  rule?: BoardRule; // design 5: the board is one rule of thumb
  pieceRoutes?: PieceRoute[]; // design 5: where each piece goes
  sheet?: BoardSheet; // design B2: the Summary as a sheet of rules of thumb
  ghosts?: BoardGhosts; // option B (2026-12-20): duplicates of your pieces
  compare?: BoardCompare; // level 2 (2026-12-25): a variation compared with the most played one
}

export interface GenCard {
  name: string;
  mode: 'summary' | 'plan' | 'reactions';
  fastRevision?: boolean;
  level?: CardLevel; // the level of understanding (levels.ts)
  summaryOf?: CardLevel; // the summary at the end of that level
  boards: GenBoard[];
}

export interface GenOpening {
  id: string;
  title: string;
  color: 'w' | 'b';
  pipeline: string;
  startMoves: string[];
  summary?: string;
  cards: GenCard[];
  problems: string[]; // what went wrong while generating
  byName?: boolean; // Variations by name: covers its names only
  upTo?: '2' | '3'; // "Levels 1 and 2 (Lichess)": only the level 1 and 2 cards
}

// "e4 (d4 d5) e5 Nf3": a move tree as a Reactions "line" (children[0] = main line).
export function lineText(nodes: { san: string; children: unknown[] }[]): string {
  if (nodes.length === 0) return '';
  const [main, ...alts] = nodes;
  let s = main.san;
  for (const a of alts) s += ` (${lineText([a as typeof main])})`;
  const rest = lineText(main.children as (typeof main)[]);
  return rest ? `${s} ${rest}` : s;
}

export function lineMovesText(nodes: LineMove[]): string {
  return lineText(nodes);
}

// SAN of moves given as squares, replayed from the standard start (null when one is illegal).
export function sansOf(moves: { from: string; to: string; promotion?: string }[]): string[] | null {
  let st: GameState = createGameState(startingPosition(), 'w');
  const out: string[] = [];
  for (const m of moves) {
    try {
      const r = makeMove(st, m.from, m.to, m.promotion as never);
      out.push(r.san);
      st = r.next;
    } catch {
      return null;
    }
  }
  return out;
}
