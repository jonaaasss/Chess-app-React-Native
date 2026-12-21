// The Summary as duplicates of your pieces (Jonas, 2026-12-20, option B):
// on the opening's start position, every piece of yours that still stands on
// its square of the standard start position gets a green duplicate where it
// goes in the most played variation (the piece itself is then no longer drawn
// on its square) and red ones where it goes instead in another variation or
// after an opponent's move, with that move under it ("!Nc3", "!e5 na !Bd3").
// Arrows show where a piece goes after that (or, for a piece that already
// left its square, from where it stands): red after an opponent's move, with
// the move, orange later whatever comes. Pawns get no duplicates.
//
// Sources (openingBuilder.ts): the Summary sheet's moves per piece (the most
// played family, its exceptions and the other families with at least 10% of
// the games), the level 3a rules of thumb, and the main line's next moves
// from the explorer (the orange "later" arrows).

import { makeMove, type GameState } from './chessEngine';
import { toFen } from './chess';
import { moveForSan } from './lichessExplorer';
import type { BoardGhosts, BoardSheet, GhostPiece, PieceCode } from './types';

// A rule of thumb or a later move: SAN from the opening's start to the
// position where it is played, the move's squares and its label.
// At most this many duplicates and arrows per piece (the import's limit): the
// first ones come first (main variation, other variations, rules, exceptions,
// later moves).
const MAX_GHOSTS = 8;

export interface GhostMoveIn {
  path: string[];
  from: string;
  to: string;
  san: string;
  label?: string;
  note?: string;
  provoked?: boolean; // a follow-up: red (after the opponent's move in `label`) or orange
}

// Where a red duplicate or red arrow puts a piece: `origin` its square on the
// opening's start, `square` where it stands after `path` (SAN from the start,
// your move included). openingBuilder.ts looks there for the opponent's move
// that attacks it and where the piece goes then.
export interface GhostArrival {
  origin: string;
  square: string;
  path: string[];
}

const HOME_PIECE: Record<string, string> = { a: 'R', b: 'N', c: 'B', d: 'Q', e: 'K', f: 'B', g: 'N', h: 'R' };

// Still on its square of the standard start position.
export function isHome(square: string, piece: PieceCode): boolean {
  return square[1] === (piece[0] === 'w' ? '1' : '8') && HOME_PIECE[square[0]] === piece[1];
}

const bare = (san: string) => san.replace(/[+#!?]+$/, '');

// Where the piece of yours standing on `square` after `path` stood on the
// opening's start position (null: not one of yours, or a move can't be played).
export function originAfter(start: GameState, path: string[], square: string, yourColor: 'w' | 'b'): string | null {
  const at = new Map<string, string>();
  for (const [sq, p] of Object.entries(start.pieces)) if (p?.[0] === yourColor) at.set(sq, sq);
  let st = start;
  for (const san of path) {
    const mv = moveForSan(st, san);
    if (!mv) return null;
    const mover = st.pieces[mv.from];
    if (mover?.[0] === yourColor) {
      const o = at.get(mv.from);
      at.delete(mv.from);
      if (o) at.set(mv.to, o);
      // Castling moves the rook too.
      if (mover[1] === 'K' && Math.abs(mv.from.charCodeAt(0) - mv.to.charCodeAt(0)) === 2) {
        const kingSide = mv.to[0] === 'g';
        const rf = `${kingSide ? 'h' : 'a'}${mv.from[1]}`;
        const rt = `${kingSide ? 'f' : 'd'}${mv.from[1]}`;
        const r = at.get(rf);
        at.delete(rf);
        if (r) at.set(rt, r);
      }
    } else at.delete(mv.to);
    try {
      st = makeMove(st, mv.from, mv.to, mv.promotion).next;
    } catch {
      return null;
    }
  }
  return at.get(square) ?? null;
}

// "If !e5" → "!e5"; "If !Qf2 (after !h4)" → "!Qf2 na !h4"; "then" → undefined.
function condLabel(cond: string): string | undefined {
  const m = /^If (!\S+)(?: \(after (.+)\))?$/.exec(cond);
  if (!m) return undefined;
  return m[2] ? `${m[1]} na ${m[2]}` : m[1];
}

// The opponent's move that makes a family ("!Nxc6 !Bd3" → "!Bd3"; several
// moves of one choice, "!O-O / !d3", stay whole).
function familyMove(label: string): string {
  return label.includes('/') ? label : (label.split(' ').pop() ?? label);
}

// A move's label within a family: the move itself, with the family's move
// after "na" when that is another one ("!e5 na !Bd3").
function withFamily(label: string | undefined, fam: string | undefined): string | undefined {
  if (!fam) return label;
  if (!label) return fam;
  return label === fam || label.endsWith(` na ${fam}`) ? label : `${label} na ${fam}`;
}

export function buildGhosts(args: {
  start: GameState;
  yourColor: 'w' | 'b';
  sheet: BoardSheet;
  mainIdx: number;
  others: number[]; // the other families shown (at least 10% of the games)
  rules: GhostMoveIn[];
  later: GhostMoveIn[];
  follow?: GhostMoveIn[]; // what a red piece does next (after the rules and exceptions)
  arrivals?: GhostArrival[]; // filled: where the red duplicates and arrows put a piece
  // Whether the opponent's move `san` after `path` is a direct threat (a
  // check, or a new capture that wins material). Only then is the arrow of
  // your answer red (Jonas, 2026-12-21); otherwise it is orange, "na !Bd3".
  threatens?: (path: string[], san: string) => boolean;
}): BoardGhosts | null {
  const { start, yourColor, sheet, mainIdx, others, rules, later } = args;
  const arrive = (g: GhostPiece, square: string, path: string[] | undefined) => {
    if (path && args.arrivals && !args.arrivals.some((a) => a.origin === g.square && a.square === square)) args.arrivals.push({ origin: g.square, square, path });
  };
  const mainFam = sheet.families[mainIdx];
  if (!mainFam) return null;
  const out = new Map<string, GhostPiece>();
  const pieceAt = (sq: string): GhostPiece | null => {
    const piece = start.pieces[sq];
    if (!piece || piece[0] !== yourColor || piece[1] === 'P') return null;
    const g = out.get(sq) ?? { square: sq, piece, spots: [], arrows: [] };
    out.set(sq, g);
    return g;
  };
  const addSpot = (g: GhostPiece, to: string, san: string, main: boolean, label?: string, note?: string): boolean => {
    if (g.spots.length >= MAX_GHOSTS || g.spots.some((s) => s.to === to)) return false;
    g.spots.push({ to, san, main, ...(label ? { label: fit(label) } : {}), ...(note ? { note: fit(note) } : {}) });
    // Castling: the rook gets a duplicate as well.
    if (g.piece[1] === 'K' && /^O-O/.test(san)) {
      const rank = g.square[1];
      const long = /^O-O-O/.test(san);
      const rook = pieceAt(`${long ? 'a' : 'h'}${rank}`);
      if (rook && rook.piece[1] === 'R' && isHome(rook.square, rook.piece)) addSpot(rook, `${long ? 'd' : 'f'}${rank}`, san, main, label, note);
    }
    return true;
  };
  const addArrow = (g: GhostPiece, from: string, to: string, san: string, provoked: boolean, label?: string, note?: string): boolean => {
    if (g.arrows.length >= MAX_GHOSTS || from === to || g.arrows.some((a) => a.from === from && a.to === to)) return false;
    // Not where the piece goes first anyway (a rule that repeats a duplicate).
    if (from === g.square && g.spots.some((s) => s.to === to)) return false;
    g.arrows.push({ from, to, san, provoked, ...(label ? { label: fit(label) } : {}), ...(note ? { note: fit(note) } : {}) });
    return true;
  };
  // The position before a family's move (a step or an exception).
  const pathBefore = (f: BoardSheet['families'][number], m: { san: string; step: number; exception?: boolean }): string[] | undefined =>
    m.exception ? f.exceptions.find((e) => e.at === m.step && bare(e.answer) === bare(m.san))?.path : f.steps.find((st) => st.n === m.step && bare(st.answer) === bare(m.san))?.path;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  // The opponent's move right before your move (the end of `path`) is a direct threat.
  const threatAt = (path?: string[]) => !!path && path.length > 0 && (args.threatens ? args.threatens(path.slice(0, -1), path[path.length - 1]) : true);
  // "!e5" → "na !e5"; "!Qf2 na !h4" → "na !Qf2" (somewhere after that move, not right after it).
  const naOf = (label: string) => (label.startsWith('na ') ? label : `na ${label.split(' na ')[0].split(', ')[0]}`);
  // The import allows 40 characters.
  const fit = (t?: string) => (t && t.length > 40 ? `${t.slice(0, 39)}…` : t);

  const exceptions: (() => void)[] = [];
  // The families' own moves: the most played first, then the others.
  for (const fi of [mainIdx, ...others.filter((i) => i !== mainIdx)]) {
    const f = sheet.families[fi];
    if (!f) continue;
    const isMain = fi === mainIdx;
    const fam = isMain ? undefined : familyMove(f.label);
    for (const p of sheet.pieces) {
      const g = pieceAt(p.square);
      if (!g) continue;
      const home = isHome(p.square, p.piece);
      const chain = p.moves.filter((m) => m.families.includes(fi) && !m.exception).sort((a, b) => a.step - b.step);
      let cur = p.square;
      chain.forEach((m, k) => {
        const lab = condLabel(m.cond);
        const before = pathBefore(f, m);
        const path = before ? [...before, m.san] : undefined;
        const threat = !!lab && threatAt(before);
        if (k === 0 && home) {
          // Right after the variation's own move: "!Nc3"; later in it: "na !Bd3".
          const direct = !!fam && !!before?.length && `!${bare(before[before.length - 1])}` === fam;
          const spotLabel = threat ? withFamily(lab, fam) : fam ? (direct ? fam : naOf(fam)) : lab;
          if (isMain) addSpot(g, m.to, m.san, true, undefined, `Step ${m.step}${lab ? `, after ${lab}` : ''}`);
          else if (!g.spots.some((s) => s.to === m.to) && addSpot(g, m.to, m.san, false, spotLabel, `${f.title}, ${pct(f.share)} of the games`)) arrive(g, m.to, path);
        } else {
          const label = threat ? withFamily(lab, fam) : fam ? naOf(fam) : lab ? naOf(lab) : undefined;
          if (addArrow(g, cur, m.to, m.san, threat, label, isMain ? `Step ${m.step}` : `${f.title}, ${pct(f.share)} of the games`) && (threat || !isMain)) arrive(g, m.to, path);
        }
        cur = m.to;
      });
      // The most played family's exceptions (after the rules of thumb, whose
      // merged label "!Qf2, !Qe4" wins): from where the piece stands then.
      if (!isMain) continue;
      for (const m of p.moves.filter((x) => x.families.includes(fi) && x.exception)) {
        const before = chain.filter((c) => c.step < m.step).pop();
        const from = before ? before.to : p.square;
        const lab = condLabel(m.cond);
        const note = `Instead of step ${m.step} in ${f.title}`;
        const exPath = pathBefore(f, m);
        const path = exPath ? [...exPath, m.san] : undefined;
        const threat = threatAt(exPath);
        exceptions.push(() => {
          if (from === p.square && home ? addSpot(g, m.to, m.san, false, lab, note) : addArrow(g, from, m.to, m.san, threat, threat || !lab ? lab : naOf(lab), note)) arrive(g, m.to, path);
        });
      }
    }
  }

  // The family a rule's position belongs to (not the most played one): its
  // move goes after "na".
  const famOf = (path: string[]): string | undefined => {
    const fi = others.find((i) => {
      const fp = sheet.families[i]?.path ?? [];
      return fp.length > 0 && fp.length <= path.length && fp.every((s, k) => bare(s) === bare(path[k]));
    });
    return fi === undefined ? undefined : familyMove(sheet.families[fi].label);
  };
  for (const r of rules) {
    const origin = originAfter(start, r.path, r.from, yourColor);
    const g = origin ? pieceAt(origin) : null;
    if (!g || !origin) continue;
    const fam = famOf(r.path);
    const threat = threatAt(r.path);
    // Not a direct threat: the variation it belongs to ("na !Bd3"), else the move.
    const label = threat ? withFamily(r.label, fam) : fam ? naOf(fam) : r.label;
    if (r.from === origin && isHome(origin, g.piece) ? addSpot(g, r.to, r.san, false, label, r.note) : addArrow(g, r.from, r.to, r.san, threat, threat || !label ? label : naOf(label), r.note)) arrive(g, r.to, [...r.path, r.san]);
  }
  for (const run of exceptions) run();
  for (const l of args.follow ?? []) {
    const origin = originAfter(start, l.path, l.from, yourColor);
    const g = origin ? pieceAt(origin) : null;
    if (g) addArrow(g, l.from, l.to, l.san, !!l.provoked, l.label, l.note);
  }
  for (const l of later) {
    const origin = originAfter(start, l.path, l.from, yourColor);
    const g = origin ? pieceAt(origin) : null;
    if (g) addArrow(g, l.from, l.to, l.san, false, undefined, l.note);
  }

  const pieces = [...out.values()].filter((g) => g.spots.length > 0 || g.arrows.length > 0);
  if (pieces.length === 0) return null;
  return {
    fen: toFen(start.pieces, start.turn, start.castling, start.enPassant),
    main: { title: mainFam.title, share: mainFam.share },
    pieces
  };
}
