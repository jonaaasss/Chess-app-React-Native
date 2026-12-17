// What a move of yours is for, in a few plain words, for the descriptions of
// generated plans (docs/IMPORT_REGELS.md: "Descriptions explain, they don't
// repeat the arrows"). Only facts the position shows, no engine and no AI:
// castling, taking, check, a pin, attacking a piece (a trade offer when it is
// the same kind), keeping squares from the opponent's knights and bishops,
// making room for a piece, opening a bishop's diagonal, the centre, a rook on
// an open file, development.
import { findKing, isSquareAttacked, legalMovesFrom, makeMove, type GameState } from './chessEngine';
import { ARROW_COLOR_ORDER } from './theme';
import type { Arrow, PromotionPiece } from './types';

type Side = 'w' | 'b';
interface PlainMove {
  from: string;
  to: string;
  promotion?: PromotionPiece;
}

const NAME: Record<string, string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
const VALUE: Record<string, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 100 };
const CENTRE = new Set(['d4', 'e4', 'd5', 'e5']);
const BACK: Record<Side, string> = { w: '1', b: '8' };
const other = (s: Side): Side => (s === 'w' ? 'b' : 'w');

const movesFrom = (st: GameState, from: string): string[] => {
  try {
    return legalMovesFrom(st, from);
  } catch {
    return [];
  }
};

const onBoard = (f: number, r: number) => f >= 0 && f < 8 && r >= 1 && r <= 8;
const sq = (f: number, r: number) => String.fromCharCode(97 + f) + r;

// The opponent's knight and bishop moves to the empty `square` ("!Bg5").
function landings(st: GameState, square: string, opp: Side): string[] {
  if (st.pieces[square]) return [];
  const out: string[] = [];
  for (const [from, p] of Object.entries(st.pieces)) {
    if (!p || p[0] !== opp || (p[1] !== 'N' && p[1] !== 'B')) continue;
    if (!movesFrom(st, from).includes(square)) continue;
    try {
      out.push(`!${makeMove({ ...st, turn: opp }, from, square).san}`);
    } catch {
      // Not legal after all: no landing.
    }
  }
  return out;
}

// A pin by the bishop, rook or queen on `at`: the first piece on a line is
// the opponent's, and behind it stands the opponent's king or a more valuable
// piece (a pinned pawn is rarely the idea). "pins the knight on f6".
function pinFrom(st: GameState, at: string, you: Side): string | null {
  const p = st.pieces[at];
  if (!p) return null;
  const dirs: [number, number][] = [];
  if (p[1] === 'B' || p[1] === 'Q') dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
  if (p[1] === 'R' || p[1] === 'Q') dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
  const f0 = at.charCodeAt(0) - 97;
  const r0 = Number(at[1]);
  for (const [df, dr] of dirs) {
    let first: { square: string; kind: string } | null = null;
    for (let f = f0 + df, r = r0 + dr; onBoard(f, r); f += df, r += dr) {
      const q = st.pieces[sq(f, r)];
      if (!q) continue;
      if (q[0] === you) break;
      if (!first) {
        if (q[1] === 'K' || q[1] === 'P') break;
        first = { square: sq(f, r), kind: q[1] };
        continue;
      }
      if (q[1] === 'K' || VALUE[q[1]] > VALUE[first.kind]) return `pins the ${NAME[first.kind]} on ${first.square}`;
      break;
    }
  }
  return null;
}

export function moveIdea(before: GameState, move: PlainMove, you: Side): string | null {
  const opp = other(you);
  const piece = before.pieces[move.from];
  if (!piece || piece[0] !== you) return null;
  // Only a legal move (an arrow can be an alternative to one played before it).
  if (!movesFrom(before, move.from).includes(move.to)) return null;
  let r;
  try {
    r = makeMove({ ...before, turn: you }, move.from, move.to, move.promotion);
  } catch {
    return null;
  }
  const after = r.next;
  const kind = piece[1];
  // A check that was already there (the plan's moves are played one after
  // the other on one board) is not this move's.
  const king = findKing(before.pieces, opp);
  const newCheck = r.isCheck && !(king && isSquareAttacked(before.pieces, king, you));
  const san = newCheck ? r.san : r.san.replace(/[+#]$/, '');
  if (r.isCastle) return `${san} brings the king to safety`;
  const parts: string[] = [];
  const taken = before.pieces[move.to];
  if (taken && taken[0] === opp) parts.push(`takes the ${NAME[taken[1]]}`);
  if (newCheck) parts.push('gives check');
  if (kind === 'B' || kind === 'R' || kind === 'Q') {
    const pin = pinFrom(after, move.to, you);
    if (pin) parts.push(pin);
  }
  // A piece it attacks now and didn't before (the same kind: a trade offer);
  // a pawn only when nothing defends it.
  const old = new Set(movesFrom(before, move.from));
  const hits = movesFrom(after, move.to)
    .filter((s) => !old.has(s) || kind === 'P')
    .map((s) => ({ s, p: after.pieces[s] }))
    .filter((x) => x.p && x.p[0] === opp && x.p[1] !== 'K' && (x.p[1] !== 'P' || !isSquareAttacked(after.pieces, x.s, opp)))
    .sort((a, b) => VALUE[b.p![1]] - VALUE[a.p![1]]);
  if (parts.length < 2 && hits.length && !parts.some((t) => t.startsWith('pins'))) {
    const h = hits[0];
    parts.push(h.p![1] === kind && kind !== 'P' ? `offers a trade of ${NAME[kind]}s` : `attacks the ${NAME[h.p![1]]} on ${h.s}`);
  }
  if (kind === 'P' && parts.length < 2) {
    // Squares the pawn now covers where the opponent's knights and bishops could land.
    const ahead = Number(move.to[1]) + (you === 'w' ? 1 : -1);
    const f = move.to.charCodeAt(0) - 97;
    const cover = [f - 1, f + 1].filter((x) => onBoard(x, ahead)).map((x) => sq(x, ahead));
    const kept = [...new Set(cover.flatMap((s) => landings({ ...before, turn: opp }, s, opp)))];
    if (kept.length) parts.push(`keeps ${kept.slice(0, 2).join(' and ')} out`);
    if (parts.length < 2 && CENTRE.has(move.to) && !taken) parts.push('claims the centre');
    if (parts.length === 0) {
      // A bishop whose diagonal it opens, else a piece that can now use the square it left.
      const freed = Object.entries(after.pieces).find(([s, p]) => p && p[0] === you && p[1] === 'B' && movesFrom(after, s).length >= movesFrom(before, s).length + 3);
      if (freed) parts.push(`opens the diagonal for the bishop on ${freed[0]}`);
      else {
        // Only for a knight or bishop still on its first rank (g6 for the bishop on g7).
        const room = Object.entries(after.pieces).find(
          ([s, p]) => p && p[0] === you && (p[1] === 'N' || p[1] === 'B') && s[1] === BACK[you] && movesFrom(after, s).includes(move.from) && !movesFrom(before, s).includes(move.from)
        );
        if (room) parts.push(`makes room for the ${NAME[room[1]![1]]} on ${move.from}`);
      }
    }
  } else if (kind === 'R' && parts.length === 0) {
    const file = move.to[0];
    const pawns = Object.entries(after.pieces).filter(([s, p]) => s[0] === file && p?.[1] === 'P');
    if (!pawns.some(([, p]) => p![0] === you)) parts.push(pawns.length ? 'goes to the half-open file' : 'goes to the open file');
  } else if (parts.length === 0 && (kind === 'N' || kind === 'B') && move.from[1] === BACK[you]) {
    parts.push(`develops the ${NAME[kind]}${CENTRE.has(move.to) ? ' to the centre' : ''}`);
  }
  if (parts.length === 0) return null;
  return `${san} ${parts.join(' and ')}`;
}

// The ideas of a plan: its moves played one after the other from `start`
// (your side to move each time, as the arrows are drawn on one board), one
// clause per move that says something.
export function planIdeas(start: GameState, moves: PlainMove[], you: Side): string[] {
  let st: GameState = { ...start, turn: you };
  const out: string[] = [];
  for (const m of moves) {
    // Not playable here (an alternative to a move before it, or a piece
    // that isn't there yet): left out, the next move goes on from the same
    // position.
    if (!movesFrom(st, m.from).includes(m.to)) continue;
    const idea = moveIdea(st, m, you);
    if (idea) out.push(idea);
    try {
      st = { ...makeMove({ ...st, turn: you }, m.from, m.to, m.promotion).next, turn: you };
    } catch {
      // Not playable after all.
    }
  }
  return out;
}

// The ideas of a recorded line (its main line): each move of yours in the
// position where it is really played.
export function lineIdeas(start: GameState, line: (PlainMove & { after: GameState; children: unknown[] })[], you: Side): string[] {
  const out: string[] = [];
  let before = start;
  for (let n = line[0]; n; n = n.children[0] as typeof n) {
    if (before.turn === you) {
      const idea = moveIdea(before, n, you);
      if (idea) out.push(idea);
    }
    before = n.after;
  }
  return out;
}

// Your light plan arrows in colour order (threats, dark reactions and the
// opponent's arrows left out), as moves.
export function planArrowMoves(start: GameState, arrows: Arrow[], you: Side): PlainMove[] {
  const order = (c: string) => {
    const i = (ARROW_COLOR_ORDER as readonly string[]).indexOf(c);
    return i < 0 ? 99 : i;
  };
  return arrows
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => !a.belongsTo && !a.notes?.threat && !a.notes?.myThreat && !a.color.startsWith('dark') && order(a.color) < 99 && start.pieces[a.from]?.[0] !== other(you))
    .sort((x, y) => order(x.a.color) - order(y.a.color) || x.i - y.i)
    .map(({ a }) => ({ from: a.from, to: a.to }));
}

// "Ideas: Nf6 develops the knight and attacks the pawn on e4; h6 keeps !Bg5
// and !Ng5 out." ('' when nothing can be said.)
export function ideasLine(ideas: string[]): string {
  return ideas.length ? `Ideas: ${ideas.slice(0, 6).join('; ')}.` : '';
}

// Threats by a short count (for the "why" of rules of thumb, design 5): a
// capture `side` can play that wins at least a pawn's worth once you take
// back the most you can right after it (a piece you take on a square `side`
// still guards costs you the piece you take with). Only legal captures, so
// a pinned pawn threatens nothing: after !e5 Qe7 the pawn on e5 can't take
// on f6, after !Qe2 it can.
export interface CaptureThreat {
  from: string;
  to: string;
  san: string; // "exf6"
  target: string; // the kind taken: "N"
  gain: number;
  reply?: string; // your best capture right after it ("Bxe2"), when it wins something
}

const captureMove = (st: GameState, from: string, to: string) => {
  const p = st.pieces[from];
  const last = p?.[0] === 'w' ? '8' : '1';
  return makeMove(st, from, to, p?.[1] === 'P' && to[1] === last ? 'Q' : undefined);
};

// The best capture `side` (to move in `st`) has, by the same short count.
function bestCapture(st: GameState, side: Side): { gain: number; san: string } | null {
  let best: { gain: number; san: string } | null = null;
  for (const [from, p] of Object.entries(st.pieces)) {
    if (!p || p[0] !== side) continue;
    for (const to of movesFrom(st, from)) {
      const victim = st.pieces[to];
      if (!victim || victim[0] === side || victim[1] === 'K') continue;
      let r;
      try {
        r = captureMove(st, from, to);
      } catch {
        continue;
      }
      const gain = VALUE[victim[1]] - (isSquareAttacked(r.next.pieces, to, other(side)) ? VALUE[p[1]] : 0);
      if (!best || gain > best.gain) best = { gain, san: r.san };
    }
  }
  return best;
}

export function captureThreats(st: GameState, side: Side): CaptureThreat[] {
  const s0: GameState = { ...st, turn: side };
  const out: CaptureThreat[] = [];
  for (const [from, p] of Object.entries(s0.pieces)) {
    if (!p || p[0] !== side) continue;
    for (const to of movesFrom(s0, from)) {
      const victim = s0.pieces[to];
      if (!victim || victim[0] === side || victim[1] === 'K') continue;
      let r;
      try {
        r = captureMove(s0, from, to);
      } catch {
        continue;
      }
      const back = bestCapture(r.next, other(side));
      const gain = VALUE[victim[1]] - Math.max(0, back?.gain ?? 0);
      if (gain >= 1) out.push({ from, to, san: r.san.replace(/[+#]$/, ''), target: victim[1], gain, ...(back && back.gain > 0 ? { reply: back.san } : {}) });
    }
  }
  return out.sort((a, b) => b.gain - a.gain);
}

// What the opponent's `move` threatens that it didn't before: captures on a
// square nothing threatened (!Qe2 unpins e5: exf6; !Qe4 takes the queen
// off e2, so cxd5 no longer runs into Bxe2). None after a check (you answer
// the check first).
export function threatsMade(before: GameState, move: PlainMove, mover: Side): CaptureThreat[] {
  const s0: GameState = { ...before, turn: mover };
  let r;
  try {
    r = makeMove(s0, move.from, move.to, move.promotion);
  } catch {
    return [];
  }
  if (r.isCheck) return [];
  const old = new Set(captureThreats(s0, mover).map((t) => t.to));
  return captureThreats({ ...r.next, turn: mover, enPassant: null }, mover).filter((t) => !old.has(t.to));
}

// How your `answer` meets the threat `t` (the opponent to move after it):
// "Nd5 moves the knight away", "Qe7 pins the pawn on e5, so exf6 is not
// possible", "after Ba6, cxd5 runs into Bxe2", "Qe7 defends the knight";
// null when the threat stays.
export function threatAnswer(afterTrigger: GameState, answer: PlainMove, t: CaptureThreat, you: Side): string | null {
  let r;
  try {
    r = makeMove({ ...afterTrigger, turn: you }, answer.from, answer.to, answer.promotion);
  } catch {
    return null;
  }
  const san = r.san;
  if (answer.from === t.to) return `${san} moves the ${NAME[t.target]} away`;
  if (answer.to === t.from) return `${san} takes the ${NAME[afterTrigger.pieces[t.from]?.[1] ?? 'P']} first`;
  const mover = other(you);
  const st = r.next;
  if (!movesFrom(st, t.from).includes(t.to)) {
    const piece = st.pieces[t.from];
    const king = findKing(st.pieces, mover);
    const without = { ...st.pieces };
    delete without[t.from];
    const pinned = !!king && isSquareAttacked(without, king, you) && !isSquareAttacked(st.pieces, king, you);
    return pinned && piece ? `${san} pins the ${NAME[piece[1]]} on ${t.from}, so ${t.san} is not possible` : `${san} stops ${t.san}`;
  }
  if (captureThreats(st, mover).some((x) => x.from === t.from && x.to === t.to)) return null;
  let r2;
  try {
    r2 = captureMove(st, t.from, t.to);
  } catch {
    return `${san} stops ${t.san}`;
  }
  const back = bestCapture(r2.next, you);
  if (back && back.gain >= VALUE[t.target]) return `after ${san}, ${t.san} runs into ${back.san.replace(/[+#]$/, '')}`;
  return `${san} defends the ${NAME[t.target]} on ${t.to}`;
}
