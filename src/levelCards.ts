// The cards per level of understanding (Jonas, 2026-12-19; levels.ts): the
// helpers that turn the Opening map's Summary sheet (summarySheet.ts) into
// the sheets of level 2 (the most played variation as a whole) and level 4
// (the other variations, with what differs from level 2), and the recorded
// lines of the "In order" drills. Plain data only.
import { makeMove, type GameState } from './chessEngine';
import type { LineMove } from './importOpening';
import { moveIdea, threatsMade } from './moveIdeas';
import type { BoardSheet, BoardSheetFamily } from './types';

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
