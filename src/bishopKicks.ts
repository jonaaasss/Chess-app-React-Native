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
// What to play (Jonas, 2026-12-15: "Stockfish moet mee beslissen"): in the 3
// heaviest kicked positions Stockfish (the Lichess cloud, else the phone in
// the board editor) judges the players' most played move there: it stays the
// answer unless Stockfish's best move is of another kind (take / keep / away /
// other) and at least 0.3 pawn better (`KICK_NEED`, the same step as Generate
// plan's reactions). The kind chosen in most of the checked weight is the
// verdict, drawn as the dot in the middle of the ring; the ring itself stays
// what players do.
import { toFen } from './chess';
import { makeMove, type GameState } from './chessEngine';
import { DEV_OPTIONS, type DevColor, type DevMark, type DevOptions } from './development';
import { moveForSan, type ExplorerResult } from './lichessExplorer';
import { evalText } from './ownMove';
import type { EngineLines } from './planMaker';
import type { PieceCode } from './types';

export const KICK_OPTIONS: DevOptions = { ...DEV_OPTIONS, depth: 4, maxRequests: 60 };
const KICK_NEED = 30; // centipawns
const KICK_CHECKS = 3; // kicked positions judged by Stockfish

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
  // What to play, with Stockfish (absent when it could not judge any position).
  verdict?: { kind: KickKind; san: string; reason: string };
  // Per checked position: "After !h6" and Stockfish's best moves for you.
  checks: { label: string; lines: string; source: string }[];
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

type KickPosition = { st: GameState; weight: number; path: string[]; top: string };
type Check = {
  label: string;
  weight: number;
  verdict: KickKind;
  playersSan: string;
  playersKind: KickKind;
  bestSan: string;
  bestKind: KickKind;
  diff: number | null; // how much better Stockfish's best is than the players' kind (null: not known)
  atLeast: boolean; // diff is only a lower bound (the players' kind is below the top lines)
  lines: string;
  source: string;
};

function sanOf(st: GameState, from: string, to: string, promotion?: string): string {
  try {
    return makeMove(st, from, to, promotion as never).san.replace(/[+#]/g, '');
  } catch {
    return `${from}${to}`;
  }
}

// "After !e6 Nbd2 !h6" (the last 4 moves from the position shown); "Now".
function pathLabel(path: string[]): string {
  if (path.length === 0) return 'Now';
  return `After ${path.length > 4 ? '… ' : ''}${path.slice(-4).join(' ')}`;
}

// Stockfish's judgement of one kicked position (null: no evaluation).
async function judge(pos: KickPosition, sq: string, knights: string[], yourColor: 'w' | 'b', engine: EngineLines): Promise<Check | null> {
  const { st } = pos;
  const fen = toFen(st.pieces, st.turn, st.castling, st.enPassant);
  const top = await engine(fen, st);
  if (!top?.length) return null;
  const forYou = (cp: number) => (yourColor === 'w' ? cp : -cp);
  const evals = top.map((l) => ({ cp: forYou(l.cp), kind: kickKind(st.pieces, sq, knights, l.from, l.to), san: sanOf(st, l.from, l.to, l.promotion) }));
  const best = evals[0];
  const p = moveForSan(st, pos.top);
  if (!p) return null;
  const playersKind = kickKind(st.pieces, sq, knights, p.from, p.to);
  const playersSan = pos.top.replace(/[+#]/g, '');
  let diff: number | null = 0;
  let atLeast = false;
  if (best.kind !== playersKind) {
    const ofKind = evals.find((e) => e.kind === playersKind);
    if (ofKind) diff = best.cp - ofKind.cp;
    else if (best.cp - evals[evals.length - 1].cp >= KICK_NEED) {
      diff = best.cp - evals[evals.length - 1].cp;
      atLeast = true;
    } else {
      // Not in the top lines but close to them: Stockfish on that move alone.
      const one = await engine(fen, st, [`${p.from}${p.to}${p.promotion ? p.promotion.toLowerCase() : ''}`]);
      diff = one?.length ? best.cp - forYou(one[0].cp) : null;
    }
  }
  const verdict = best.kind !== playersKind && diff !== null && diff >= KICK_NEED ? best.kind : playersKind;
  return {
    label: pathLabel(pos.path),
    weight: pos.weight,
    verdict,
    playersSan,
    playersKind,
    bestSan: best.san,
    bestKind: best.kind,
    diff,
    atLeast,
    lines: evals
      .slice(0, 4)
      .map((e) => `${e.san} ${evalText(e.cp)}`)
      .join(' · '),
    source: top[0].source === 'phone' ? 'Stockfish on the phone' : 'Lichess cloud analysis'
  };
}

// The verdict over the checked positions, named from the heaviest one where it holds.
function verdictOf(checks: Check[]): KickInfo['verdict'] {
  if (checks.length === 0) return undefined;
  const byKind = new Map<KickKind, number>();
  for (const c of checks) byKind.set(c.verdict, (byKind.get(c.verdict) ?? 0) + c.weight);
  const kind = [...byKind.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const c = checks.find((x) => x.verdict === kind)!;
  const pawns = (cp: number) => (cp / 100).toFixed(1);
  if (c.bestKind === c.playersKind) return { kind, san: c.playersSan, reason: 'Players and Stockfish agree.' };
  if (kind === c.playersKind) {
    const reason =
      c.diff === null
        ? `Stockfish prefers ${c.bestSan}, but ${c.playersSan} could not be checked: the most played move stays.`
        : c.diff < 5
          ? `Stockfish rates ${c.bestSan} and ${c.playersSan} the same: the most played move stays.`
          : `Stockfish prefers ${c.bestSan}, but by only ${pawns(c.diff)} pawn: the most played move stays.`;
    return { kind, san: c.playersSan, reason };
  }
  return {
    kind,
    san: c.bestSan,
    reason: `Stockfish rates ${c.bestSan} ${c.atLeast ? 'at least ' : ''}${pawns(c.diff ?? 0)} pawn better than ${c.playersSan}, the most played move.`
  };
}

export async function kickMarks(
  start: GameState,
  yourColor: 'w' | 'b',
  fetcher: (fen: string) => Promise<ExplorerResult>,
  memoKey: string,
  cancelled?: () => boolean,
  engine?: EngineLines,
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
    positions: KickPosition[];
  };
  const tally = new Map<string, Tally>(
    targets.map((t) => [t.square, { kicked: 0, kickedGames: 0, notKicked: 0, takesFirst: 0, triggers: new Map(), moves: new Map(), positions: [] }])
  );
  const knightsOf = new Map(targets.map((t) => [t.square, t.knights]));
  // Still the same picture: the bishop on its square, attacking one of its knights.
  const holds = (st: GameState, sq: string) => st.pieces[sq] === piece && (knightsOf.get(sq) ?? []).some((k) => st.pieces[k] === `${opp}N` && bishopSees(st.pieces, sq, k));

  type Task = { st: GameState; weight: number; own: number; open: string[]; last: string; path: string[] };
  const queue: Task[] = [{ st: start, weight: 1, own: 0, open: targets.map((t) => t.square), last: '', path: [] }];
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
      const top = [...res.moves].sort((a, b) => b.games - a.games)[0];
      if (top) tl.positions.push({ st: t.st, weight: t.weight, path: t.path, top: top.san });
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
      const plain = san.replace(/[+#]/g, '');
      queue.push({ st: next, weight: w, own: t.own + (mine ? 1 : 0), open: stillOpen, last: mine ? t.last : plain, path: [...t.path, mine ? plain : `!${plain}`] });
    }
  }
  if (failed && [...tally.values()].every((tl) => tl.kicked === 0)) return [];

  const marks: DevMark[] = [];
  let unjudged = false;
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
    // Stockfish on the heaviest kicked positions.
    const checks: Check[] = [];
    if (engine) {
      for (const pos of [...tl.positions].sort((a, b) => b.weight - a.weight).slice(0, KICK_CHECKS)) {
        if (cancelled?.()) return [];
        let c: Check | null = null;
        try {
          c = await judge(pos, square, knights, yourColor, engine);
        } catch {
          c = null;
        }
        if (c) checks.push(c);
        else unjudged = true;
      }
    }
    const kick: KickInfo = {
      knights,
      kicked: tl.kicked / known,
      takesFirst: tl.takesFirst / known,
      triggers: [...tl.triggers.entries()].map(([san, w]) => ({ san, share: w / tl.kicked })).filter((x) => x.share >= 0.05).sort((a, b) => b.share - a.share),
      kinds: kinds.map((k) => ({ ...k, share: k.share / sum, moves: k.moves.filter((m) => m.share >= 0.03) })),
      verdict: verdictOf(checks),
      checks: checks.map((c) => ({ label: c.label, lines: c.lines, source: c.source }))
    };
    marks.push({
      square,
      piece,
      slices: kick.kinds.map((k) => ({ color: KICK_COLOR[k.kind], share: k.share, move: k.moves[0]?.san })),
      after: [],
      kick
    });
  }
  // Kept for the session unless the explorer failed or Stockfish had no
  // answer somewhere (the phone's engine may be ready the next time).
  if (!failed && !unjudged && engine) memo.set(key, marks);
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
  if (k.verdict) lines.push('', `Play: ${k.verdict.san} (${KICK_LABEL[k.verdict.kind]}, ${KICK_COLOR[k.verdict.kind]})`, k.verdict.reason);
  else lines.push('', 'Stockfish could not judge it (no evaluation available).');
  lines.push('', 'What players do after the kick:');
  for (const kind of k.kinds) {
    const moves = kind.kind === 'other' ? '' : `: ${kind.moves.map((m) => `${m.san} ${pct(m.share)}${m.score != null ? ` (scores ${pct(m.score)})` : ''}`).join(', ')}`;
    lines.push(`${KICK_LABEL[kind.kind][0].toUpperCase()}${KICK_LABEL[kind.kind].slice(1)} ${pct(kind.share)} (${KICK_COLOR[kind.kind]})${moves}`);
  }
  if (k.checks.length) {
    const sources = [...new Set(k.checks.map((c) => c.source))].join(', ');
    lines.push('', `Stockfish, for you (${sources}):`, ...k.checks.map((c) => `${c.label}: ${c.lines}`));
  }
  lines.push('', 'Ring: what players do. Middle: what to play.');
  return lines.join('\n');
}
