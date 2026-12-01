// Named openings (Lichess's list, src/data/openingNamesData.ts): the levels
// of a name ("Sicilian Defense: Accelerated Dragon, Maróczy Bind" =
// Sicilian Defense › Accelerated Dragon › Maróczy Bind), browsing them level
// by level, searching them (accents ignored: "maroczy" finds "Maróczy"), and
// turning a name's moves into a position. Used by "Choose by name" on the
// Starting position screen and by Variations (one card per name).
import { OPENING_NAMES_TSV } from './data/openingNamesData';
import { startingPosition } from './chess';
import { createGameState, makeMove, type GameState } from './chessEngine';
import { moveForSan } from './lichessExplorer';
import type { BoardMove, OpeningStartPosition } from './types';

export interface NamedLine {
  eco: string;
  name: string; // "Sicilian Defense: Accelerated Dragon, Maróczy Bind"
  levels: string[]; // ["Sicilian Defense", "Accelerated Dragon", "Maróczy Bind"]
  sans: string[]; // the moves from the standard start
}

export interface NameNode {
  label: string; // this level's name ("Maróczy Bind")
  path: string[]; // all levels up to and including this one
  count: number; // named lines in this branch
  line: NamedLine | null; // its own line (the shortest with exactly this name), if any
  hasChildren: boolean;
}

export function levelsOf(name: string): string[] {
  const i = name.indexOf(': ');
  if (i < 0) return [name];
  return [name.slice(0, i), ...name.slice(i + 2).split(', ')];
}

export function nameOf(path: string[]): string {
  return path.length > 1 ? `${path[0]}: ${path.slice(1).join(', ')}` : path[0] ?? '';
}

let lines: NamedLine[] | null = null;
export function namedLines(): NamedLine[] {
  if (!lines) {
    lines = OPENING_NAMES_TSV.split('\n').flatMap((row) => {
      const [eco, name, moves] = row.split('\t');
      if (!name) return [];
      return [{ eco, name, levels: levelsOf(name), sans: moves ? moves.split(' ') : [] }];
    });
  }
  return lines;
}

const startsWith = (levels: string[], path: string[]) => path.every((p, i) => levels[i] === p);

export function commonPrefix(seqs: string[][]): string[] {
  if (seqs.length === 0) return [];
  const out: string[] = [];
  for (let i = 0; ; i++) {
    const m = seqs[0][i];
    if (m === undefined || seqs.some((s) => s[i] !== m)) return out;
    out.push(m);
  }
}

// The line of a level: the shortest with exactly that name; a level that only
// exists through deeper names gets the moves they all share.
export function lineOf(path: string[], within?: NamedLine[]): NamedLine | null {
  const inside = within ?? namedLines().filter((l) => startsWith(l.levels, path));
  if (inside.length === 0) return null;
  const exact = inside.filter((l) => l.levels.length === path.length).sort((a, b) => a.sans.length - b.sans.length)[0];
  if (exact) return exact;
  return { eco: inside[0].eco, name: nameOf(path), levels: path, sans: commonPrefix(inside.map((l) => l.sans)) };
}

function node(path: string[], inside: NamedLine[]): NameNode {
  return {
    label: path[path.length - 1],
    path,
    count: inside.length,
    line: lineOf(path, inside),
    hasChildren: inside.some((l) => l.levels.length > path.length)
  };
}

// The next level under `path` (the families when empty), alphabetically.
export function childrenOf(path: string[]): NameNode[] {
  const groups = new Map<string, NamedLine[]>();
  for (const l of namedLines()) {
    if (l.levels.length <= path.length || !startsWith(l.levels, path)) continue;
    const label = l.levels[path.length];
    groups.set(label, [...(groups.get(label) ?? []), l]);
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([label, inside]) => node([...path, label], inside));
}

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Levels whose own name contains `query` (deeper names under them are not
// repeated), most named lines first; at most `limit`.
export function searchNames(query: string, limit = 80): NameNode[] {
  const q = plain(query.trim());
  if (q.length < 2) return [];
  const seen = new Set<string>();
  const paths: string[][] = [];
  for (const l of namedLines()) {
    for (let d = 1; d <= l.levels.length && paths.length < 300; d++) {
      const path = l.levels.slice(0, d);
      const key = path.join('\u0000');
      if (seen.has(key)) continue;
      seen.add(key);
      if (!plain(path[d - 1]).includes(q)) continue;
      // Under a level that already matched, nothing more from this branch.
      if (path.slice(0, -1).some((p) => plain(p).includes(q))) continue;
      paths.push(path);
    }
  }
  return paths
    .map((path) => node(path, namedLines().filter((x) => startsWith(x.levels, path))))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

// The positions along a line (states[0] = the standard start) and its moves
// as board moves; null when a move can't be played.
export function playLine(sans: string[]): { states: GameState[]; moves: BoardMove[]; sans: string[] } | null {
  let st: GameState = createGameState(startingPosition(), 'w');
  const states = [st];
  const moves: BoardMove[] = [];
  const played: string[] = [];
  for (const san of sans) {
    const mv = moveForSan(st, san);
    if (!mv) return null;
    try {
      const r = makeMove(st, mv.from, mv.to, mv.promotion);
      moves.push({
        from: mv.from,
        to: mv.to,
        promotion: mv.promotion,
        piecesAfter: r.next.pieces,
        turnAfter: r.next.turn,
        castlingAfter: r.next.castling,
        enPassantAfter: r.next.enPassant,
        arrowsAfter: [],
        circlesAfter: []
      });
      played.push(r.san);
      st = r.next;
      states.push(st);
    } catch {
      return null;
    }
  }
  return { states, moves, sans: played };
}

// An opening start position after these moves.
export function startFromSans(sans: string[]): OpeningStartPosition | null {
  const p = playLine(sans);
  if (!p) return null;
  const st = p.states[p.states.length - 1];
  return { pieces: st.pieces, turn: st.turn, castling: st.castling, enPassant: st.enPassant, setupMoves: p.moves };
}

// "1.e4 c5 2.Nf3 Nc6" (from the standard start, or from ply `fromPly`).
export function movesText(sans: string[], fromPly = 0): string {
  return sans
    .map((san, k) => {
      const ply = fromPly + k;
      const n = Math.floor(ply / 2) + 1;
      if (ply % 2 === 0) return `${n}.${san}`;
      return k === 0 ? `${n}...${san}` : san;
    })
    .join(' ');
}

// Names for cards: without the family when all share it.
export function shortNames(list: NamedLine[]): string[] {
  const sameFamily = list.length > 1 && list.every((l) => l.levels[0] === list[0].levels[0] && l.levels.length > 1);
  return list.map((l) => (sameFamily ? l.levels.slice(1).join(', ') : l.name));
}
