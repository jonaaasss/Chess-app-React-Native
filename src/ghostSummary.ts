// The Summary as duplicates of your pieces (Jonas, 2026-12-20, option B):
// on the opening's start position, every piece of yours that still stands on
// its square of the standard start position gets a duplicate where it goes in
// the most played variation (green; the piece itself is then no longer drawn
// on its square) and where it goes instead in another variation. Arrows show
// where a piece goes after that (or, for a piece that already left its
// square, from where it stands). Pawns get no duplicates.
// Colours (Jonas, 2026-12-21): every other variation gets one colour, most
// played first (theme.ts ghostColors): its opponent's move and your pieces in
// it. A variation is a family of the Summary sheet, or an opponent's move
// outside them that a rule of thumb answers ("6.Nd2"). An answer to a direct
// threat carries that move (`their`); the labels stay for the list and for
// older Summaries.
//
// Sources (openingBuilder.ts): the Summary sheet's moves per piece (the most
// played family, its exceptions and the other families with at least 10% of
// the games), the level 3a rules of thumb, the main line's next moves from
// the explorer (a piece that only moves there gets its duplicate too) and
// what a piece does next after a threat or later in its variation.

import { makeMove, pseudoMovesFrom, type GameState } from './chessEngine';
import { toFen } from './chess';
import { moveForSan } from './lichessExplorer';
import type { BoardGhosts, BoardSheet, GhostArrow, GhostPiece, GhostSpot, GhostSquares, GhostStay, GhostVariation, PieceCode } from './types';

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
  provoked?: boolean; // a follow-up: right after the opponent's move in `label`, or later
  vkey?: string; // a follow-up: the variation of the piece it follows (GhostArrival)
  stay?: boolean; // a follow-up: the piece stays on `from` (= `to`) and `san` is your answer there
}

// Where a red duplicate or red arrow puts a piece: `origin` its square on the
// opening's start, `square` where it stands after `path` (SAN from the start,
// your move included). openingBuilder.ts looks there for the opponent's move
// that attacks it and where the piece goes then.
export interface GhostArrival {
  origin: string;
  square: string;
  path: string[];
  vkey?: string; // its variation (none: the most played one)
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

// "If !e5" → "!e5"; "If !Qf2 (after !h4)" → "!Qf2 after !h4"; "then" → undefined.
function condLabel(cond: string): string | undefined {
  const m = /^If (!\S+)(?: \(after (.+)\))?$/.exec(cond);
  if (!m) return undefined;
  return m[2] ? `${m[1]} after ${m[2]}` : m[1];
}

// The opponent's move that makes a family ("!Nxc6 !Bd3" → "!Bd3"; several
// moves of one choice, "!O-O / !d3", stay whole).
// A family's move for the legend, without "!" ("Nf6", "O-O / d3").
const sanOf = (fm: string): string | undefined => fm.replace(/!/g, '').trim() || undefined;

function familyMove(label: string): string {
  return label.includes('/') ? label : (label.split(' ').pop() ?? label);
}

// A move's label within a family: the move itself, with the family's move
// after "after" when that is another one ("!e5 after !Bd3"; labels in English, Jonas 2026-12-22).
function withFamily(label: string | undefined, fam: string | undefined): string | undefined {
  if (!fam) return label;
  if (!label) return fam;
  return label === fam || label.endsWith(` after ${fam}`) ? label : `${label} after ${fam}`;
}

// At most this many other variations get a colour (theme.ts ghostColors).
const MAX_VARIATIONS = 5;

export function buildGhosts(args: {
  start: GameState;
  yourColor: 'w' | 'b';
  sheet: BoardSheet;
  mainIdx: number;
  others: number[]; // the other families shown (at least 10% of the games)
  rules: GhostMoveIn[];
  later: GhostMoveIn[];
  follow?: GhostMoveIn[]; // what a piece does next in another variation or after a threat
  arrivals?: GhostArrival[]; // filled: where the other variations and the threats put a piece
  // Whether the opponent's move `san` after `path` is a direct threat (a
  // check, or a new capture that wins material). Only then is your answer an
  // answer to their move (`provoked`, with `their`: Jonas, 2026-12-21).
  threatens?: (path: string[], san: string) => boolean;
  // A variation made by an opponent's move outside the families (a rule of
  // thumb's "!Nd2"): its share of the games, by the path to that move
  // (joined by spaces). Missing ones are listed in `wantShares`.
  shares?: Map<string, number>;
  wantShares?: string[][];
}): BoardGhosts | null {
  const { start, yourColor, sheet, mainIdx, others, rules, later } = args;
  const mainFam = sheet.families[mainIdx];
  if (!mainFam) return null;
  const out = new Map<string, GhostPiece>();
  // The variation of every duplicate and arrow (undefined: the most played).
  const keyOf = new Map<GhostSpot | GhostArrow | GhostStay, string>();
  const vars = new Map<string, GhostVariation>();
  const arrive = (g: GhostPiece, square: string, path: string[] | undefined, vkey: string | undefined) => {
    if (path && args.arrivals && !args.arrivals.some((a) => a.origin === g.square && a.square === square)) args.arrivals.push({ origin: g.square, square, path, ...(vkey ? { vkey } : {}) });
  };
  const pieceAt = (sq: string): GhostPiece | null => {
    const piece = start.pieces[sq];
    if (!piece || piece[0] !== yourColor || piece[1] === 'P') return null;
    const g = out.get(sq) ?? { square: sq, piece, spots: [], arrows: [] };
    out.set(sq, g);
    return g;
  };
  // `path`: the moves from the opening's start up to and with this one (not stored).
  type Extra = { label?: string; note?: string; vkey?: string; their?: GhostSquares; path?: string[] };
  const spotPath = new Map<GhostSpot, string[]>();
  const extras = (x: Extra) => ({ ...(x.label ? { label: fit(x.label) } : {}), ...(x.note ? { note: fit(x.note) } : {}), ...(x.their ? { their: x.their } : {}) });
  const addSpot = (g: GhostPiece, to: string, san: string, main: boolean, x: Extra = {}): boolean => {
    if (g.spots.length >= MAX_GHOSTS || g.spots.some((s) => s.to === to)) return false;
    const spot: GhostSpot = { to, san, main, ...extras(x) };
    g.spots.push(spot);
    if (x.path) spotPath.set(spot, x.path);
    if (x.vkey) keyOf.set(spot, x.vkey);
    // Castling: the rook gets a duplicate as well.
    if (g.piece[1] === 'K' && /^O-O/.test(san)) {
      const rank = g.square[1];
      const long = /^O-O-O/.test(san);
      const rook = pieceAt(`${long ? 'a' : 'h'}${rank}`);
      if (rook && rook.piece[1] === 'R' && isHome(rook.square, rook.piece)) addSpot(rook, `${long ? 'd' : 'f'}${rank}`, san, main, x);
    }
    return true;
  };
  const addArrow = (g: GhostPiece, from: string, to: string, san: string, provoked: boolean, x: Extra = {}): boolean => {
    // The same move in another variation is an arrow of its own (Jonas,
    // 2026-12-23: the Evans's Bxb4 went missing next to the Center Attack's Bb4+).
    if (g.arrows.length >= MAX_GHOSTS || from === to || g.arrows.some((a) => a.from === from && a.to === to && keyOf.get(a) === x.vkey)) return false;
    // Not where the piece goes first anyway (a rule that repeats a duplicate).
    if (from === g.square && g.spots.some((s) => s.to === to && keyOf.get(s) === x.vkey)) return false;
    const arrow: GhostArrow = { from, to, san, provoked, ...extras(x) };
    g.arrows.push(arrow);
    if (x.vkey) keyOf.set(arrow, x.vkey);
    return true;
  };
  // Where the piece stays when attacked: only in the other variations (the
  // most played one is learned move by move on its In order card; Jonas,
  // 2026-12-22: "for green, Nd5 and Nb6 are enough").
  const addStay = (g: GhostPiece, at: string, san: string, x: Extra): boolean => {
    const stays = g.stays ?? [];
    if (!x.vkey || stays.length >= MAX_GHOSTS || stays.some((s) => s.at === at && s.label === x.label)) return false;
    const stay: GhostStay = { at, san, ...extras(x) };
    g.stays = [...stays, stay];
    if (x.vkey) keyOf.set(stay, x.vkey);
    return true;
  };
  // The position after `path` (SAN from the opening's start).
  const play = (path: string[]): GameState | null => {
    let st = start;
    for (const san of path) {
      const mv = moveForSan(st, san);
      if (!mv) return null;
      try {
        st = makeMove(st, mv.from, mv.to, mv.promotion).next;
      } catch {
        return null;
      }
    }
    return st;
  };
  // The squares of the last move of `path`.
  const lastMove = (path?: string[]): GhostSquares | undefined => {
    if (!path?.length) return undefined;
    const st = play(path.slice(0, -1));
    const mv = st ? moveForSan(st, path[path.length - 1]) : null;
    return mv ? { from: mv.from, to: mv.to } : undefined;
  };
  // The last opponent's move of a family's path (the move that makes it).
  const famMove = (path: string[]): GhostSquares | undefined => {
    let st = start;
    let found: GhostSquares | undefined;
    for (const san of path) {
      const mv = moveForSan(st, san);
      if (!mv) break;
      if (st.pieces[mv.from]?.[0] !== yourColor) found = { from: mv.from, to: mv.to };
      try {
        st = makeMove(st, mv.from, mv.to, mv.promotion).next;
      } catch {
        break;
      }
    }
    return found;
  };
  // "6.Nd2", "6...Bb4": the last move of `path` with its move number.
  const moveTitle = (path: string[]): string => {
    const idx = (sheet.ply ?? 0) + path.length - 1;
    const n = Math.floor(idx / 2) + 1;
    return `${n}${idx % 2 === 0 ? '.' : '...'}${bare(path[path.length - 1])}`;
  };
  const famKey = (fi: number): string => {
    const k = `f${fi}`;
    const f = sheet.families[fi];
    const san = sanOf(familyMove(f.label));
    if (!vars.has(k)) vars.set(k, { title: f.title, share: f.share, ...(famMove(f.path ?? []) ? { move: famMove(f.path ?? []) } : {}), ...(san ? { san } : {}) });
    return k;
  };
  const prefixOf = (a: string[], b: string[]) => a.length <= b.length && a.every((s, k) => bare(s) === bare(b[k]));
  // The variation of a position: the most played one when its path runs
  // along it, else the other family it lies in, else the opponent's move
  // that ends the path (a variation of its own, "6.Nd2").
  const keyForPath = (path: string[]): string | undefined => {
    const mp = mainFam.path ?? [];
    if (prefixOf(mp, path) || prefixOf(path, mp)) return undefined;
    const fi = others.find((i) => {
      const fp = sheet.families[i]?.path ?? [];
      return fp.length > 0 && prefixOf(fp, path);
    });
    if (fi !== undefined) return famKey(fi);
    if (path.length === 0) return undefined;
    const id = path.join(' ');
    const k = `t:${id}`;
    if (!vars.has(k)) {
      const share = args.shares?.get(id);
      if (share === undefined) args.wantShares?.push([...path]);
      const move = lastMove(path);
      vars.set(k, { title: moveTitle(path), share: share ?? 0, ...(move ? { move } : {}) });
    }
    return k;
  };
  // The position before a family's move (a step or an exception).
  const pathBefore = (f: BoardSheet['families'][number], m: { san: string; step: number; exception?: boolean }): string[] | undefined =>
    m.exception ? f.exceptions.find((e) => e.at === m.step && bare(e.answer) === bare(m.san))?.path : f.steps.find((st) => st.n === m.step && bare(st.answer) === bare(m.san))?.path;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  // The opponent's move right before your move (the end of `path`) is a direct threat.
  const threatAt = (path?: string[]) => !!path && path.length > 0 && (args.threatens ? args.threatens(path.slice(0, -1), path[path.length - 1]) : true);
  const theirOf = (threat: boolean, path?: string[]) => (threat ? lastMove(path) : undefined);
  // "!e5" → "after !e5"; "!Qf2 after !h4" → "after !Qf2" (somewhere after that move, not right after it).
  const naOf = (label: string) => (label.startsWith('after ') ? label : `after ${label.split(' after ')[0].split(', ')[0]}`);
  // The import allows 40 characters.
  const fit = (t?: string) => (t && t.length > 40 ? `${t.slice(0, 39)}…` : t);

  const exceptions: (() => void)[] = [];
  // The most played variation's own move, when there are others: its
  // duplicates say it too (Jonas, 2026-12-24: Bd3 "after !Nf6" and Bc4
  // "after !c5" looked the same with only their colours).
  const mainMove = others.some((i) => i !== mainIdx) ? familyMove(mainFam.label) : undefined;
  const mainPath = mainFam.path ?? [];
  // A label in the most played variation: with its move after "after".
  // Only past the variation's own move: a move before it is played in every
  // variation (Vienna Gambit: 5.Qf3 comes before 5...Nxc3).
  const pastMain = (path: string[] | undefined): boolean => !!mainMove && !!path && path.length >= mainPath.length && mainPath.every((x, k) => bare(x) === bare(path[k]));
  const inMain = (lab: string | undefined, path: string[] | undefined): string | undefined => {
    if (!mainMove || !pastMain(path)) return lab;
    if (lab) return withFamily(lab, mainMove);
    const direct = !!path?.length && `!${bare(path[path.length - 1])}` === mainMove;
    return direct ? mainMove : naOf(mainMove);
  };
  // The families' own moves: the most played first, then the others.
  for (const fi of [mainIdx, ...others.filter((i) => i !== mainIdx)]) {
    const f = sheet.families[fi];
    if (!f) continue;
    const isMain = fi === mainIdx;
    const fam = isMain ? undefined : familyMove(f.label);
    const vkey = isMain ? undefined : famKey(fi);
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
        const their = theirOf(threat, before);
        if (k === 0 && home) {
          // Right after the variation's own move: "!Nc3"; later in it: "after !Bd3".
          const direct = !!fam && !!before?.length && `!${bare(before[before.length - 1])}` === fam;
          const spotLabel = threat ? withFamily(lab, fam) : fam ? (direct ? fam : naOf(fam)) : lab;
          if (isMain) addSpot(g, m.to, m.san, true, { label: inMain(lab, before), note: `Step ${m.step}${lab ? `, after ${lab}` : ''}`, their, path });
          else if (!g.spots.some((s) => s.to === m.to) && addSpot(g, m.to, m.san, false, { label: spotLabel, note: `${f.title}, ${pct(f.share)} of the games`, vkey, their, path })) arrive(g, m.to, path, vkey);
        } else {
          const label = threat ? withFamily(lab, fam) : fam ? naOf(fam) : lab ? naOf(lab) : undefined;
          if (addArrow(g, cur, m.to, m.san, threat, { label, note: isMain ? `Step ${m.step}` : `${f.title}, ${pct(f.share)} of the games`, vkey, their }) && (threat || !isMain)) arrive(g, m.to, path, vkey);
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
        const their = theirOf(threat, exPath);
        exceptions.push(() => {
          // Where the piece really stands then (Maróczy: !Ng4 Qxg4 !Nxd4 Qd1,
          // not a duplicate on d1 itself; 2026-12-23).
          const way = exPath ? routeOf(exPath, p.square) : [];
          const at = way.length ? way[way.length - 1].to : from;
          if (at === m.to) return;
          if (at !== from) {
            if (addArrow(g, at, m.to, m.san, threat, { label: threat || !lab ? lab : naOf(lab), note, their })) arrive(g, m.to, path, undefined);
            return;
          }
          if (from === p.square && home ? addSpot(g, m.to, m.san, false, { label: inMain(lab, exPath), note, their, path }) : addArrow(g, from, m.to, m.san, threat, { label: threat || !lab ? lab : naOf(lab), note, their })) arrive(g, m.to, path, undefined);
        });
      }
    }
  }

  // The family a rule's position belongs to (not the most played one): its
  // move goes after "after".
  const famOf = (path: string[]): string | undefined => {
    const fi = others.find((i) => {
      const fp = sheet.families[i]?.path ?? [];
      return fp.length > 0 && fp.length <= path.length && fp.every((s, k) => bare(s) === bare(path[k]));
    });
    return fi === undefined ? undefined : familyMove(sheet.families[fi].label);
  };
  // Whether the piece is shown on `sq` in variation `vkey` (or in the most played one).
  const reaches = (g: GhostPiece, sq: string, vkey: string | undefined): boolean => {
    const ok = (x: GhostSpot | GhostArrow) => keyOf.get(x) === undefined || keyOf.get(x) === vkey;
    return g.spots.some((s) => s.to === sq && ok(s)) || g.arrows.some((a) => a.to === sq && ok(a));
  };
  // The moves of the piece that starts on `origin`, along `path`.
  const routeOf = (path: string[], origin: string): { from: string; to: string; san: string; path: string[] }[] => {
    const out: { from: string; to: string; san: string; path: string[] }[] = [];
    let st = start;
    let at = origin;
    for (let i = 0; i < path.length; i++) {
      const mv = moveForSan(st, path[i]);
      if (!mv) break;
      if (mv.from === at) {
        out.push({ from: mv.from, to: mv.to, san: path[i], path: path.slice(0, i + 1) });
        at = mv.to;
      } else if (mv.to === at) break; // taken
      try {
        st = makeMove(st, mv.from, mv.to, mv.promotion).next;
      } catch {
        break;
      }
    }
    return out;
  };
  for (const r of rules) {
    const origin = originAfter(start, r.path, r.from, yourColor);
    const g = origin ? pieceAt(origin) : null;
    if (!g || !origin) continue;
    const fam = famOf(r.path);
    const threat = threatAt(r.path);
    const vkey = keyForPath(r.path);
    const their = theirOf(threat, r.path);
    // Not a direct threat: the variation it belongs to ("after !Bd3"), else the move.
    // In the most played variation (past its move): that move too.
    const label = !vkey && mainPath.length > 0 && prefixOf(mainPath, r.path) ? inMain(r.label, r.path) : threat ? withFamily(r.label, fam) : fam ? naOf(fam) : r.label;
    // A rule that starts where the piece is not shown in its variation
    // (Bxc6+ from b5 while the Open System's bishop goes to c4): first its
    // way there along the rule's own line (2026-12-23, criterion h7).
    if (r.from !== origin && !reaches(g, r.from, vkey)) {
      const v = vkey ? vars.get(vkey) : undefined;
      const note = v ? `${v.title}, ${pct(v.share)} of the games` : r.note;
      const way = fam ? naOf(fam) : undefined;
      for (const step of routeOf(r.path, origin)) {
        // Right after the opponent's move before it ("!exd5 after !c5").
        const prevLab = step.path.length > 1 ? `!${bare(step.path[step.path.length - 2])}` : undefined;
        const lab = !prevLab ? way : vkey ? withFamily(prevLab, fam) : inMain(prevLab, step.path.slice(0, -1));
        if (step.from === origin && isHome(origin, g.piece) ? addSpot(g, step.to, step.san, false, { label: lab, note, vkey, path: step.path }) : addArrow(g, step.from, step.to, step.san, false, { label: lab, note, vkey })) arrive(g, step.to, step.path, vkey);
      }
    }
    // A duplicate keeps the rule's own move ("!Bc5 after !Nc6"), threat or not:
    // it says when it is played (Jonas, 2026-12-24).
    const spotLabel = label === r.label || !r.label || label?.startsWith('!') ? label : withFamily(r.label, fam);
    if (r.from === origin && isHome(origin, g.piece) ? addSpot(g, r.to, r.san, false, { label: spotLabel, note: r.note, vkey, their, path: [...r.path, r.san] }) : addArrow(g, r.from, r.to, r.san, threat, { label: threat || !label ? label : naOf(label), note: r.note, vkey, their })) arrive(g, r.to, [...r.path, r.san], vkey);
  }
  for (const run of exceptions) run();
  for (const l of args.follow ?? []) {
    if (l.vkey && !vars.has(l.vkey)) continue;
    const origin = originAfter(start, l.path, l.from, yourColor);
    const g = origin ? pieceAt(origin) : null;
    if (g && l.stay) addStay(g, l.from, l.san, { label: l.label, note: l.note, vkey: l.vkey, their: theirOf(true, l.path) });
    else if (g) addArrow(g, l.from, l.to, l.san, !!l.provoked, { label: l.label, note: l.note, vkey: l.vkey, their: theirOf(!!l.provoked, l.path) });
  }
  for (const l of later) {
    const origin = originAfter(start, l.path, l.from, yourColor);
    const g = origin ? pieceAt(origin) : null;
    if (!g || !origin) continue;
    // A piece that leaves its square only later in the main line (Rae8):
    // a duplicate there, and its own square empties (Jonas, 2026-12-21).
    if (l.from === origin && isHome(origin, g.piece)) addSpot(g, l.to, l.san, true, { label: inMain(undefined, l.path), note: l.note, path: [...l.path, l.san] });
    else addArrow(g, l.from, l.to, l.san, false, { note: l.note });
  }

  // The other variations in use, most played first, with their colour index;
  // the duplicates and arrows of variations beyond the colours go.
  // A piece with several duplicates in one variation: each must say when it
  // is played (Jonas, 2026-12-24: Bd3 and Bc4 looked the same). One with only
  // a general label ("after !c5", or none, or the same as another), or one
  // whose move is also played in another one's line (Scandinavian: Bc4 "!Nf6",
  // while ...Nf6 comes in Bb5's line too), gets the opponent's move that
  // decides it, in this order:
  // 1. the latest opponent's move whose piece it hits from its new square
  //    (Bc4 hits the queen of !Qxd5, Bf4 the bishop of !Bd6, Bb5 the
  //    knight of !Nc6), when that piece is still there;
  // 2. else the opponent's move where its line leaves the line of the nearest
  //    other duplicate of that piece (Scandinavian: Bc4 after !c6, Bb5 after
  //    !Nc6); when that move is yours, the opponent's move before it;
  // 3. else the opponent's move right before it.
  const youMove = (path: string[], i: number): boolean => (start.turn === yourColor ? i % 2 === 0 : i % 2 === 1);
  const hitMove = (path: string[], from: number, skip: Set<string>): string | undefined => {
    const st = play(path);
    const mv = st ? moveForSan(play(path.slice(0, -1)) ?? start, path[path.length - 1]) : null;
    if (!st || !mv) return undefined;
    const hits = new Set(pseudoMovesFrom(st, mv.to).filter((sq) => st.pieces[sq] && st.pieces[sq]![0] !== yourColor));
    for (let i = path.length - 2; i >= from; i--) {
      if (youMove(path, i) || skip.has(bare(path[i]))) continue;
      const before = play(path.slice(0, i));
      const om = before ? moveForSan(before, path[i]) : null;
      if (om && hits.has(om.to)) return path[i];
    }
    return undefined;
  };
  const splitMove = (path: string[], others: string[][], from: number): string | undefined => {
    let at = -1;
    for (const o of others) {
      let k = 0;
      while (k < path.length - 1 && k < o.length && bare(o[k]) === bare(path[k])) k++;
      at = Math.max(at, k);
    }
    for (let i = Math.min(at, path.length - 2); i >= from; i--) if (!youMove(path, i)) return path[i];
    return undefined;
  };
  for (const g of out.values()) {
    const groups = new Map<string, GhostSpot[]>();
    for (const sp of g.spots) {
      if (g.piece[1] === 'R' && sp.san.startsWith('O-O')) continue;
      const k = keyOf.get(sp) ?? '';
      groups.set(k, [...(groups.get(k) ?? []), sp]);
    }
    for (const [k, list] of groups) {
      if (list.length < 2) continue;
      const fm = k.startsWith('f') ? familyMove(sheet.families[Number(k.slice(1))]?.label ?? '') : k ? undefined : mainMove;
      // The moves of the other duplicates' lines, before their own move.
      const seenBy = (sp: GhostSpot) => new Set(list.filter((o) => o !== sp).flatMap((o) => (spotPath.get(o) ?? []).slice(0, -1).map(bare)));
      const general = (sp: GhostSpot) => {
        if (!sp.label || sp.label.startsWith('after ') || list.filter((o) => o.label === sp.label).length > 1) return true;
        const m = /^!(\S+)/.exec(sp.label)?.[1];
        return !!m && seenBy(sp).has(bare(m));
      };
      for (const sp of list.filter(general)) {
        const p = spotPath.get(sp);
        if (!p || p.length < 2) continue;
        // Search past the variation's own move (it is in the label already).
        const own = fm ? p.findIndex((x) => `!${bare(x)}` === fm) : -1;
        const from = own + 1;
        const others = list.filter((o) => o !== sp).map((o) => spotPath.get(o)).filter((x): x is string[] => !!x);
        const why = hitMove(p, from, seenBy(sp)) ?? splitMove(p, others, from) ?? (youMove(p, p.length - 2) ? undefined : p[p.length - 2]);
        if (!why) continue;
        const w = `!${bare(why)}`;
        sp.label = fit(w === fm ? w : withFamily(w, fm));
      }
    }
  }
  const used = new Set(keyOf.values());
  const order = [...vars.entries()].filter(([k]) => used.has(k)).sort((a, b) => b[1].share - a[1].share).slice(0, MAX_VARIATIONS);
  const index = new Map(order.map(([k], i) => [k, i]));
  const keep = <T extends GhostSpot | GhostArrow | GhostStay>(x: T): boolean => {
    const k = keyOf.get(x);
    if (k === undefined) return true;
    const i = index.get(k);
    if (i === undefined) return false;
    x.v = i;
    return true;
  };
  for (const g of out.values()) {
    g.spots = g.spots.filter(keep);
    g.arrows = g.arrows.filter(keep);
    if (g.stays) {
      g.stays = g.stays.filter(keep);
      if (g.stays.length === 0) delete g.stays;
    }
  }
  const pieces = [...out.values()].filter((g) => g.spots.length > 0 || g.arrows.length > 0 || (g.stays?.length ?? 0) > 0);
  if (pieces.length === 0) return null;
  return {
    fen: toFen(start.pieces, start.turn, start.castling, start.enPassant),
    main: { title: mainFam.title, share: mainFam.share, ...(others.length && sanOf(familyMove(mainFam.label)) ? { san: sanOf(familyMove(mainFam.label)) } : {}) },
    variations: order.map(([, v]) => v),
    pieces
  };
}

// When a duplicate is played (Jonas, 2026-12-24: "you must see the
// conditions to play that move"): its label ("!Qxd5 after !c5"); older
// Summaries without labels on the most played variation: the condition in
// its note. Nothing for the rook of a castling (the king says it).
export function ghostWhen(piece: GhostPiece, spot: GhostSpot): string {
  if (piece.piece[1] === 'R' && spot.san.startsWith('O-O')) return '';
  if (spot.label) return spot.label;
  if (spot.main && spot.note) return /after (!\S+)/.exec(spot.note)?.[1] ?? '';
  return '';
}

// The text under each of a piece's duplicates, as the Summary shows it: the
// deciding move alone ("!Bb4+"; the legend names each variation's move),
// with its "after !X" only where two of the piece's duplicates would
// otherwise read the same (Vienna: Bc4 "!Nc6", Bb5 "!Nc6 after !Nf6").
// Used by the eval (h8) as well.
export function ghostChips(piece: GhostPiece): string[] {
  const full = piece.spots.map((sp) => ghostWhen(piece, sp));
  const short = full.map((t) => (t.startsWith('!') ? t.split(' after ')[0] : t));
  return short.map((t, i) => (t && short.some((o, j) => j !== i && o === t) ? full[i] : t));
}
