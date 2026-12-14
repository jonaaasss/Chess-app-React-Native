// Kick marks: on each of your developed bishops that attacks an opponent
// knight on c3, c6, f3 or f6 (Bb4 on Nc3, Bg5 on Nf6, Bb5 on Nc6 …), a small
// ring at the top right of its square (where an undeveloped piece has its
// development pie) with what your bishop does in the Lichess explorer's lines
// once an opponent pawn attacks it (the kick: a3, h3, a6, h6 …):
//   red   = takes the knight (Bxc3, Bxf6),
//   green = retreats and keeps attacking it (Ba5, Bh4, Ba4, Bh5),
//   blue  = goes elsewhere (Be3, Be2, Bd6 …),
//   grey  = something else (the bishop is left where it is).
// The lines are followed like the development marks' (moves keeping ≥ 5% of
// the games and ≥ 20 games, a rarer line with its most played move), but
// shorter: at most 60 positions, 4 of your moves deep (the kick nearly always
// comes at once). A line counts for a bishop until it
// is kicked; when the bishop moves first, the knight leaves or either is
// taken, the line is "not kicked". Lines that end earlier (too few games, the
// budget) say nothing. Shown when the kick comes in at least 5% of the lines
// that say something, with at least 20 games where it is kicked.
import { toFen } from './chess';
import { makeMove, type GameState } from './chessEngine';
import { DEV_OPTIONS, type DevColor, type DevMark, type DevOptions } from './development';

export const KICK_OPTIONS: DevOptions = { ...DEV_OPTIONS, depth: 4, maxRequests: 60 };
import { moveForSan, type ExplorerResult } from './lichessExplorer';
import type { PieceCode } from './types';

export type KickKind = 'take' | 'keep' | 'away' | 'other';

export const KICK_COLOR: Record<KickKind, DevColor> = { take: 'red', keep: 'green', away: 'blue', other: 'grey' };

const KICK_LABEL: Record<KickKind, string> = {
  take: 'takes the knight',
  keep: 'retreats and keeps attacking it',
  away: 'goes elsewhere',
  other: 'leaves the bishop'
};

export interface KickInfo {
  knights: string[]; // the knight squares the bishop attacks
  kicked: number; // share of the bishop's lines (that say something) where it gets kicked
  takesFirst: number; // share where your bishop takes the knight before any kick
  triggers: { san: string; share: number }[]; // the kicks, of the kicked lines ("" = already kicked)
  kinds: { kind: KickKind; share: number; moves: { san: string; share: number; score: number | null }[] }[];
}

const KNIGHT_SQUARES = ['c3', 'c6', 'f3', 'f6'];

const fileOf = (sq: string) => sq.charCodeAt(0) - 97;
const rankOf = (sq: string) => Number(sq[1]) - 1;
const sqAt = (f: number, r: number) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? `${String.fromCharCode(97 + f)}${r + 1}` : null);

// A bishop on `from` sees `to` along a diagonal with nothing in between.
function bishopSees(pieces: GameState['pieces'], from: string, to: string): boolean {
  const df = fileOf(to) - fileOf(from);
  const dr = rankOf(to) - rankOf(from);
  if (df === 0 || Math.abs(df) !== Math.abs(dr)) return false;
  const sf = Math.sign(df);
  const sr = Math.sign(dr);
  for (let i = 1; i < Math.abs(df); i += 1) {
    const s = sqAt(fileOf(from) + i * sf, rankOf(from) + i * sr);
    if (s && pieces[s]) return false;
  }
  return true;
}

// A pawn of `by` attacks `sq`.
function pawnAttacks(pieces: GameState['pieces'], sq: string, by: 'w' | 'b'): boolean {
  const r = rankOf(sq) + (by === 'w' ? -1 : 1);
  return [-1, 1].some((d) => {
    const s = sqAt(fileOf(sq) + d, r);
    return !!s && pieces[s] === `${by}P`;
  });
}

// The opponent knights on c3/c6/f3/f6 your bishop on `sq` attacks.
function attackedKnights(pieces: GameState['pieces'], sq: string, yourColor: 'w' | 'b'): string[] {
  const opp = yourColor === 'w' ? 'b' : 'w';
  return KNIGHT_SQUARES.filter((k) => pieces[k] === `${opp}N` && bishopSees(pieces, sq, k));
}

// Your bishops that attack an opponent knight on c3, c6, f3 or f6.
export function kickTargets(pieces: GameState['pieces'], yourColor: 'w' | 'b'): { square: string; knights: string[] }[] {
  return Object.keys(pieces)
    .filter((sq) => pieces[sq] === `${yourColor}B`)
    .map((square) => ({ square, knights: attackedKnights(pieces, square, yourColor) }))
    .filter((t) => t.knights.length > 0);
}

// What your move from a kicked position does with the bishop on `sq`.
function kickKind(pieces: GameState['pieces'], sq: string, knights: string[], from: string, to: string): KickKind {
  if (from !== sq) return 'other';
  if (knights.includes(to)) return 'take';
  const after = { ...pieces };
  delete after[sq];
  after[to] = pieces[sq];
  return knights.some((k) => pieces[k] && bishopSees(after, to, k)) ? 'keep' : 'away';
}

const memo = new Map<string, DevMark[]>();

export async function kickMarks(
  start: GameState,
  yourColor: 'w' | 'b',
  fetcher: (fen: string) => Promise<ExplorerResult>,
  memoKey: string,
  cancelled?: () => boolean,
  opts: DevOptions = KICK_OPTIONS
): Promise<DevMark[]> {
  const targets = kickTargets(start.pieces, yourColor);
  if (targets.length === 0) return [];
  const key = `${memoKey}|${yourColor}|${toFen(start.pieces, start.turn, start.castling, start.enPassant)}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const opp = yourColor === 'w' ? 'b' : 'w';
  const piece = `${yourColor}B` as PieceCode;

  type Tally = {
    kicked: number;
    kickedGames: number;
    notKicked: number;
    takesFirst: number;
    triggers: Map<string, number>;
    moves: Map<string, { kind: KickKind; w: number; games: number; points: number }>;
  };
  const tally = new Map<string, Tally>(
    targets.map((t) => [t.square, { kicked: 0, kickedGames: 0, notKicked: 0, takesFirst: 0, triggers: new Map(), moves: new Map() }])
  );
  const knightsOf = new Map(targets.map((t) => [t.square, t.knights]));
  // Still the same picture: the bishop on its square, attacking one of its knights.
  const holds = (st: GameState, sq: string) => st.pieces[sq] === piece && (knightsOf.get(sq) ?? []).some((k) => st.pieces[k] === `${opp}N` && bishopSees(st.pieces, sq, k));

  type Task = { st: GameState; weight: number; own: number; open: string[]; last: string };
  const queue: Task[] = [{ st: start, weight: 1, own: 0, open: targets.map((t) => t.square), last: '' }];
  let requests = 0;
  let failed = false;
  while (queue.length > 0) {
    if (cancelled?.()) return [];
    queue.sort((a, b) => b.weight - a.weight);
    const t = queue.shift()!;
    // Lines where the picture broke before a kick: "not kicked".
    const open = t.open.filter((sq) => {
      if (holds(t.st, sq)) return true;
      tally.get(sq)!.notKicked += t.weight;
      return false;
    });
    if (open.length === 0) continue;
    if (t.own >= opts.depth) {
      for (const sq of open) tally.get(sq)!.notKicked += t.weight;
      continue;
    }
    if (requests >= opts.maxRequests) continue;
    requests += 1;
    let res: ExplorerResult;
    try {
      res = await fetcher(toFen(t.st.pieces, t.st.turn, t.st.castling, t.st.enPassant));
    } catch {
      failed = true;
      break;
    }
    if (cancelled?.()) return [];
    if (res.games < opts.minGames || res.moves.length === 0) continue;
    const mine = t.st.turn === yourColor;
    // Kicked: your move, and an opponent pawn attacks the bishop. All your
    // moves here count (not only the followed ones); the line ends for it.
    const kicked = mine ? open.filter((sq) => pawnAttacks(t.st.pieces, sq, opp)) : [];
    for (const sq of kicked) {
      const tl = tally.get(sq)!;
      tl.kicked += t.weight;
      tl.kickedGames += res.games;
      tl.triggers.set(t.last, (tl.triggers.get(t.last) ?? 0) + t.weight);
      for (const m of res.moves) {
        const mv = moveForSan(t.st, m.san);
        if (!mv) continue;
        const kind = kickKind(t.st.pieces, sq, knightsOf.get(sq) ?? [], mv.from, mv.to);
        const san = m.san.replace(/[+#]/g, '');
        const e = tl.moves.get(san) ?? { kind, w: 0, games: 0, points: 0 };
        e.w += (t.weight * m.games) / res.games;
        e.games += m.games;
        e.points += (yourColor === 'w' ? m.white : m.black) + m.draws / 2;
        tl.moves.set(san, e);
      }
    }
    const stillOpen = open.filter((sq) => !kicked.includes(sq));
    if (stillOpen.length === 0) continue;
    let followed = res.moves.filter((m) => m.games >= opts.minGames && (t.weight * m.games) / res.games >= opts.minShare);
    if (followed.length === 0 && res.moves[0].games >= opts.minGames) followed = [res.moves[0]];
    for (const m of followed) {
      const mv = moveForSan(t.st, m.san);
      if (!mv) continue;
      let next: GameState;
      let san = m.san;
      try {
        const r = makeMove(t.st, mv.from, mv.to, mv.promotion);
        next = r.next;
        san = r.san;
      } catch {
        continue;
      }
      const w = (t.weight * m.games) / res.games;
      // Your bishop takes its knight before any kick.
      if (mine) for (const sq of stillOpen) if (mv.from === sq && (knightsOf.get(sq) ?? []).includes(mv.to)) tally.get(sq)!.takesFirst += w;
      queue.push({ st: next, weight: w, own: t.own + (mine ? 1 : 0), open: stillOpen, last: mine ? t.last : san.replace(/[+#]/g, '') });
    }
  }
  if (failed && [...tally.values()].every((tl) => tl.kicked === 0)) return [];

  const marks: DevMark[] = [];
  for (const { square, knights } of targets) {
    const tl = tally.get(square)!;
    const known = tl.kicked + tl.notKicked;
    if (tl.kicked <= 0 || known <= 0 || tl.kicked / known < 0.05 || tl.kickedGames < opts.minGames) continue;
    const total = [...tl.moves.values()].reduce((s, e) => s + e.w, 0);
    if (total <= 0) continue;
    const byKind = new Map<KickKind, { kind: KickKind; share: number; moves: { san: string; share: number; score: number | null }[] }>();
    for (const [san, e] of [...tl.moves.entries()].sort((a, b) => b[1].w - a[1].w)) {
      const k = byKind.get(e.kind) ?? { kind: e.kind, share: 0, moves: [] };
      k.share += e.w / total;
      k.moves.push({ san, share: e.w / total, score: e.games >= opts.minGames ? e.points / e.games : null });
      byKind.set(e.kind, k);
    }
    const kinds = [...byKind.values()].filter((k) => k.share >= 0.03).sort((a, b) => b.share - a.share);
    const sum = kinds.reduce((s, k) => s + k.share, 0);
    if (sum <= 0) continue;
    const kick: KickInfo = {
      knights,
      kicked: tl.kicked / known,
      takesFirst: tl.takesFirst / known,
      triggers: [...tl.triggers.entries()].map(([san, w]) => ({ san, share: w / tl.kicked })).filter((x) => x.share >= 0.05).sort((a, b) => b.share - a.share),
      kinds: kinds.map((k) => ({ ...k, share: k.share / sum, moves: k.moves.filter((m) => m.share >= 0.03) }))
    };
    marks.push({
      square,
      piece,
      slices: kick.kinds.map((k) => ({ color: KICK_COLOR[k.kind], share: k.share, move: k.moves[0]?.san })),
      after: [],
      kick
    });
  }
  if (!failed) memo.set(key, marks);
  return marks;
}

// "Bishop on g5 (attacks the knight on f6)
//  Kicked in 64% of the lines: !h6 100%
//  Then:
//  Takes the knight 55% (red): Bxf6 55%, scores 52%
//  …"
export function kickText(mark: DevMark): string {
  const k = mark.kick!;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const knights = k.knights.map((s) => `the knight on ${s}`).join(' and ');
  const now = k.triggers.length === 1 && !k.triggers[0].san;
  const triggers = k.triggers.map((t) => (t.san ? `!${t.san}` : 'already attacked now') + (k.triggers.length > 1 ? ` ${pct(t.share)}` : '')).join(' · ');
  const lines = [`Bishop on ${mark.square} (attacks ${knights})`, now ? 'A pawn attacks it now.' : `Kicked by a pawn in ${pct(k.kicked)} of the lines: ${triggers}`];
  if (k.takesFirst >= 0.05) lines.push(`Takes before any kick in ${pct(k.takesFirst)}.`);
  lines.push('', 'After the kick it:');
  for (const kind of k.kinds) {
    const moves = kind.kind === 'other' ? '' : `: ${kind.moves.map((m) => `${m.san} ${pct(m.share)}${m.score != null ? ` (scores ${pct(m.score)})` : ''}`).join(', ')}`;
    lines.push(`${KICK_LABEL[kind.kind][0].toUpperCase()}${KICK_LABEL[kind.kind].slice(1)} ${pct(kind.share)} (${KICK_COLOR[kind.kind]})${moves}`);
  }
  return lines.join('\n');
}
