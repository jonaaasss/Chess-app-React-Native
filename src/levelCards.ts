// The cards per level of understanding (Jonas, 2026-12-19; levels.ts): the
// helpers that turn the Opening map's Summary sheet (summarySheet.ts) into
// the sheets of level 2 (the most played variation as a whole) and level 4
// (the other variations, with what differs from level 2), and the recorded
// lines of the "In order" drills. Plain data only.
import { legalMovesFrom, makeMove, type GameState } from './chessEngine';
import type { LineMove } from './importOpening';
import { moveIdea, threatsMade } from './moveIdeas';
import type { BoardRule, BoardSheet, BoardSheetFamily, PieceCode, RuleLeaves } from './types';

type Mv = { from: string; to: string; promotion?: LineMove['promotion'] };

const bare = (san: string) => san.replace(/[+#]$/, '');

// "the Mieses Variation", but "5.Nc3" (a variation named by its move).
export const theName = (title: string) => (/^\d/.test(title) ? title : `the ${title}`);

// Does the opponent's move confront you (level 3a): it takes, gives check,
// pins, attacks one of your pieces (a trade offer too) or threatens to win
// material? A quiet move (a pawn that keeps a knight out, a developing move)
// does not; your answer to it belongs to your setup (levels 2 and 4).
export function confronting(before: GameState, trigger: Mv, yourColor: 'w' | 'b'): boolean {
  const opp = yourColor === 'w' ? 'b' : 'w';
  const base: GameState = before.turn === opp ? before : { ...before, turn: opp, enPassant: null };
  if (before.pieces[trigger.to]?.[0] === yourColor) return true;
  const idea = (moveIdea(base, trigger, opp) ?? '').replace(/ and keeps \S+( and \S+)? out/, '').replace(/keeps \S+( and \S+)? out and /, '');
  if (/takes|gives check|pins|attacks|offers a trade|threatens/.test(idea)) return true;
  try {
    return threatsMade(base, trigger, opp).length > 0;
  } catch {
    return false;
  }
}

// Moves one after the other as a recorded line (no variations), from
// `start`; null when one can't be played.
export function lineOf(start: GameState, moves: Mv[]): LineMove[] | null {
  const out: LineMove[] = [];
  let st = start;
  let parent: LineMove[] = out;
  for (const m of moves) {
    let r;
    try {
      r = makeMove(st, m.from, m.to, m.promotion);
    } catch {
      return null;
    }
    const node: LineMove = { san: r.san, from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}), after: r.next, children: [] };
    parent.push(node);
    parent = node.children;
    st = r.next;
  }
  return out;
}

// What the most played family (`main`) plays instead, per step of the other
// families: the piece's first move in the family goes elsewhere in the main
// family ("Bg7 in the Mieses Variation" next to ...Bb4). Read from the
// sheet's "Per piece". Nothing when the main family plays the same square,
// doesn't move that piece in its steps, or the piece moved before in this
// family (...cxd5 after ...bxc6 is the same pawn going on).
export function markDifferences(sheet: BoardSheet, main: number): BoardSheet {
  const mainTitle = sheet.families[main]?.title ?? '';
  const families = sheet.families.map((f, fi) => {
    if (fi === main) return f;
    const pieceOf = (answer: string) => sheet.pieces.find((p) => p.moves.some((m) => !m.exception && m.families.includes(fi) && bare(m.san) === bare(answer)));
    const steps = f.steps.map((s, si) => {
      const isStep = (m: BoardSheet['pieces'][number]['moves'][number]) => !m.exception && m.families.includes(fi) && bare(m.san) === bare(s.answer);
      const piece = pieceOf(s.answer);
      if (!piece || f.steps.slice(0, si).some((x) => pieceOf(x.answer) === piece)) return s;
      const mine = piece.moves.find(isStep)!;
      const there = piece.moves.filter((m) => !m.exception && m.families.includes(main));
      if (there.length === 0 || there.some((m) => m.to === mine.to)) return s;
      const sans = [...new Set(there.map((m) => m.san))];
      return { ...s, vsMain: `${sans.join(' or ')} in ${theName(mainTitle)}` };
    });
    return { ...f, steps };
  });
  return { ...sheet, families };
}

// The sheet with only these families, in this order: `exceptions[k]` says
// which exceptions of the family stay; `title` renames it. The pieces'
// squares follow (an exception's square only when that exception stays).
export function sheetWith(sheet: BoardSheet, keep: { fi: number; title?: string; exceptions: (k: number) => boolean }[]): BoardSheet | null {
  const kept = keep.filter((k) => sheet.families[k.fi] && sheet.families[k.fi].steps.length > 0);
  if (kept.length === 0) return null;
  const index = new Map(kept.map((k, i) => [k.fi, i]));
  const families: BoardSheetFamily[] = kept.map((k) => {
    const f = sheet.families[k.fi];
    return { ...f, ...(k.title ? { title: k.title } : {}), exceptions: f.exceptions.filter((_, ei) => k.exceptions(ei)) };
  });
  const pieces = sheet.pieces
    .map((p) => ({
      ...p,
      moves: p.moves
        .map((m) => {
          const fams = m.families.filter((fi) => {
            const ni = index.get(fi);
            if (ni === undefined) return false;
            if (!m.exception) return true;
            return families[ni].exceptions.some((e) => bare(e.answer) === bare(m.san) && m.cond.startsWith(`If !${e.trigger}`));
          });
          return { ...m, families: fams.map((fi) => index.get(fi)!) };
        })
        .filter((m) => m.families.length > 0)
    }))
    .filter((p) => p.moves.length > 0);
  return { ...sheet, families, pieces };
}

// The pins through the opponent's piece on `from`: your bishop, rook or queen
// with exactly one opponent piece (`pinned`) between it and `from`. `keep`:
// `from` and the empty squares on that line behind the pinned piece the
// piece on `from` can go to (there the pin holds); `end`: where the line
// stops (the first piece behind them, or the edge).
export type PinLine = { pinner: string; pinned: string; keep: string[]; end: string };
export function pinsThrough(st: GameState, from: string, yourColor: 'w' | 'b'): PinLine[] {
  const opp = yourColor === 'w' ? 'b' : 'w';
  const out: PinLine[] = [];
  if (st.pieces[from]?.[0] !== opp) return out;
  const at = (f: number, r: number) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? `${'abcdefgh'[f]}${r + 1}` : null);
  const f0 = from.charCodeAt(0) - 97;
  const r0 = Number(from[1]) - 1;
  const reach = new Set(legalMovesFromLine(st, from));
  for (const [df, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const diag = df !== 0 && dr !== 0;
    let pinned: string | null = null;
    let pinner: string | null = null;
    for (let k = 1; k < 8; k++) {
      const sq = at(f0 + df * k, r0 + dr * k);
      if (!sq) break;
      const p = st.pieces[sq];
      if (!p) continue;
      if (!pinned) {
        if (p[0] !== opp || p[1] === 'K') break;
        pinned = sq;
        continue;
      }
      if (p[0] === yourColor && (p[1] === 'Q' || p[1] === (diag ? 'B' : 'R'))) pinner = sq;
      break;
    }
    if (!pinned || !pinner) continue;
    // Behind the pinned piece: towards `from` and on past it.
    const keep: string[] = [from];
    let end = from;
    for (let k = 1; k < 8; k++) {
      const sq = at(f0 - df * k, r0 - dr * k);
      if (!sq) break;
      end = sq;
      if (st.pieces[sq]) break;
      if (reach.has(sq)) keep.push(sq);
    }
    for (let k = 1; k < 8; k++) {
      const sq = at(f0 + df * k, r0 + dr * k);
      if (!sq || sq === pinned) break;
      if (reach.has(sq)) keep.push(sq);
    }
    out.push({ pinner, pinned, keep, end });
  }
  return out;
}

function legalMovesFromLine(st: GameState, from: string): string[] {
  const opp = st.pieces[from]?.[0] as 'w' | 'b' | undefined;
  if (!opp) return [];
  return legalMovesFrom(st.turn === opp ? st : { ...st, turn: opp, enPassant: null }, from);
}

// Level 2 and 4 "Setup" boards (Jonas, 2026-12-19, option A): one arrow per
// piece (and pawn) from its square on the opening's start to the square it
// ends on after your setup moves, in the order of its last move. A piece that
// moves twice keeps one arrow (Nf6-d5-b6 is f6 to b6); a piece that comes
// back to its square gets none; castling is the king's arrow.
export function setupArrows(moves: { from: string; to: string }[]): { from: string; to: string }[] {
  const origin = new Map<string, string>(); // square now -> square on the start
  const out: { from: string; to: string }[] = [];
  for (const m of moves) {
    const o = origin.get(m.from) ?? m.from;
    origin.delete(m.from);
    const old = out.findIndex((a) => a.from === o);
    if (old >= 0) out.splice(old, 1);
    // A piece of yours that stood on the target is gone from the picture.
    for (const [now, from] of origin) if (now === m.to) {
      origin.delete(now);
      const i = out.findIndex((a) => a.from === from);
      if (i >= 0) out.splice(i, 1);
    }
    if (o !== m.to) out.push({ from: o, to: m.to });
    origin.set(m.to, o);
  }
  return out;
}

const PIECE_WORD: Record<string, string> = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };

// A rule's "If" part: "If !Nc3", "If !Qe4 or !Qf2" (merged rules) or "If the
// queen leaves e2 and d3" (a piece that leaves a line, types.ts RuleLeaves).
export function ruleIf(rule: BoardRule): string {
  if (rule.leaves) return `If the ${PIECE_WORD[rule.leaves.piece]} leaves ${rule.leaves.keep.join(' and ')}`;
  return `If ${(rule.triggers?.length ? rule.triggers : [rule.trigger]).map((s) => `!${s}`).join(' or ')}`;
}

// The orange dots of a RuleLeaves rule: the squares the piece on its first
// keep square can go to in `pieces`, other than the keep squares and the
// destinations of its `except` moves.
export function leavesDots(pieces: Partial<Record<string, PieceCode>>, leaves: RuleLeaves): string[] {
  const from = leaves.keep[0];
  const p = pieces[from];
  if (!p || p[1] !== leaves.piece) return [];
  const side = p[0] as 'w' | 'b';
  const st: GameState = { pieces, turn: side, castling: { wK: false, wQ: false, bK: false, bQ: false }, enPassant: null };
  const except = new Set((leaves.except ?? []).map((s) => bare(s).match(/([a-h][1-8])(=[QRBN])?$/)?.[1]).filter(Boolean));
  return legalMovesFrom(st, from).filter((sq) => !leaves.keep.includes(sq) && !except.has(sq));
}
