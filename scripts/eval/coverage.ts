// Criterion g of docs/DOEL_OPENINGEN.md: does the opening tell you what to
// play against the opponent's usual moves? From the opening's start the
// Lichess explorer tree is walked: every opponent move that keeps at least
// MIN_NODE of all games is followed, and in every position where it is your
// move (up to DEPTH of your moves) the opening's advice is compared with what
// players there really play (moves with at least PLAYED of the games). A
// position counts as covered when the advice holds one of those moves;
// weighted by how often the position comes up.
import { playLine } from '../../src/openingNames';
import { legalMovesFrom, makeMove, type GameState } from '../../src/chessEngine';
import { toFen } from '../../src/chess';
import { fetchExplorer, moveForSan } from '../../src/lichessExplorer';
import { obviousAnswer } from '../../src/planGenerator';
import type { GenArrow, GenBoard, GenOpening } from './spec';

export const COVERAGE = { DEPTH: 6, MIN_NODE: 0.03, PLAYED: 0.15, MIN_GAMES: 30, MAX_REQUESTS: 220 };

const LIGHT = ['green', 'orange', 'red', 'blue'];
type Mv = { from: string; to: string };
const key = (st: GameState) =>
  Object.entries(st.pieces)
    .filter(([, p]) => p)
    .map(([s, p]) => s + p)
    .sort()
    .join('') + st.turn;
const isThreat = (a: GenArrow) => typeof a.notes?.threat === 'string' || typeof a.notes?.myThreat === 'string';
const legal = (st: GameState, m: Mv, you: 'w' | 'b') => st.pieces[m.from]?.[0] === you && legalMovesFrom({ ...st, turn: you }, m.from).includes(m.to);

// Whether `answer` is an obvious reply to the opponent's `trigger` played in
// `before` (Jonas, 2026-12-07: a recapture the shield shows, a free piece;
// `obviousAnswer`): the opening needs no arrow or card for it.
type Item = Parameters<typeof obviousAnswer>[1];
const seqItem = (before: GameState, mv: Mv & { promotion?: 'Q' | 'R' | 'B' | 'N' }, own: boolean): Item | null => {
  try {
    const r = makeMove(before, mv.from, mv.to, mv.promotion);
    return { occ: { from: mv.from, to: mv.to, san: r.san, key: mv.from + mv.to, idx: 0 }, own, before, after: r.next } as unknown as Item;
  } catch {
    return null;
  }
};
export function isObvious(before: GameState, trigger: Mv & { promotion?: 'Q' | 'R' | 'B' | 'N' }, answer: Mv & { promotion?: 'Q' | 'R' | 'B' | 'N' }, you: 'w' | 'b'): boolean {
  const prev = seqItem(before, trigger, false);
  if (!prev) return false;
  const cur = seqItem((prev as unknown as { after: GameState }).after, answer, true);
  return !!cur && obviousAnswer(prev, cur, you) !== null;
}

interface PlanBoard {
  path: string[]; // SAN from the standard start
  st: GameState;
  light: Mv[];
  pairs: { trigger: Mv; answers: Mv[] }[];
  anyTime: { trigger: string; answer: string }[]; // "Any time: !a6 => a4" (SAN)
}

const bareSan = (san: string) => san.replace(/[+#!?]/g, '');

function planBoards(o: GenOpening): PlanBoard[] {
  const out: PlanBoard[] = [];
  for (const c of o.cards) {
    if (c.mode === 'reactions') {
      // A card you play yourself with a preview (level 2, 2026-12-20): its
      // steps are your setup whatever comes, like a setup board's arrows.
      for (const b of c.boards) {
        if (!b.sheet) continue;
        const p = playLine(b.moves);
        if (!p) continue;
        const light: Mv[] = [];
        for (const f of b.sheet.families)
          for (const step of f.steps) {
            const q = playLine([...b.moves, ...step.path]);
            const at = q?.states[q.states.length - 1];
            const mv = at ? moveForSan(at, step.answer) : null;
            if (mv && !light.some((x) => x.from === mv.from && x.to === mv.to)) light.push({ from: mv.from, to: mv.to });
          }
        out.push({ path: p.sans, st: p.states[p.states.length - 1], light, pairs: [], anyTime: [] });
      }
      continue;
    }
    for (const b of c.boards) {
      const p = playLine(b.moves);
      if (!p) continue;
      const st = p.states[p.states.length - 1];
      const light = b.arrows.filter((a) => !isThreat(a) && !a.belongsTo && LIGHT.includes(a.color));
      // Trigger + answers in the order stored (the opponent's move first;
      // Generate plan's hidden reactions in pairs).
      const stories = new Map<string, GenArrow[]>();
      for (const a of b.arrows) {
        const k = typeof a.notes?.threat === 'string' ? `t${a.notes.threat}` : a.belongsTo ? `r${a.belongsTo}${a.color}` : a.color.startsWith('dark') ? `d${a.color}` : '';
        if (k) stories.set(k, [...(stories.get(k) ?? []), a]);
      }
      const pairs: PlanBoard['pairs'] = [];
      for (const [k, s] of stories) {
        if (k[0] === 'r') for (let i = 0; i + 1 < s.length; i += 2) pairs.push({ trigger: s[i], answers: [s[i + 1]] });
        else if (s.length > 1) pairs.push({ trigger: s[0], answers: s.slice(1) });
      }
      const anyTime = b.text
        .split('\n')
        .filter((l) => l.startsWith('Any time:'))
        .flatMap((l) => l.slice('Any time:'.length).split(','))
        .map((x) => x.trim().match(/^!(\S+)\s*=>\s*(\S+)$/))
        .flatMap((m) => (m ? [{ trigger: bareSan(m[1]), answer: m[2] }] : []));
      out.push({ path: p.sans, st, light, pairs, anyTime });
    }
  }
  return out;
}

// Your moves on the recorded lines, by position.
function lineAdvice(o: GenOpening): Map<string, Mv[]> {
  const out = new Map<string, Mv[]>();
  for (const c of o.cards.filter((x) => x.mode === 'reactions'))
    for (const b of c.boards as GenBoard[]) {
      const p = playLine(b.moves);
      if (!p || !b.line) continue;
      const tokens = b.line.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').split(/\s+/).filter(Boolean);
      let cur = p.states[p.states.length - 1];
      let before: GameState | null = null;
      const stack: { cur: GameState; before: GameState | null }[] = [];
      for (const t of tokens) {
        if (t === '(') {
          stack.push({ cur, before });
          if (before) cur = before;
          before = null;
          continue;
        }
        if (t === ')') {
          const top = stack.pop();
          if (top) ({ cur, before } = top);
          continue;
        }
        const mv = moveForSan(cur, t);
        if (!mv) break;
        if (cur.turn === o.color) out.set(key(cur), [...(out.get(key(cur)) ?? []), mv]);
        before = cur;
        cur = makeMove(cur, mv.from, mv.to, mv.promotion).next;
      }
    }
  return out;
}

// Your moves on the way to each board (shown in its notation and in the
// plan boards' "After …" text), from the opening's start on.
function pathAdvice(o: GenOpening): Map<string, Mv[]> {
  const out = new Map<string, Mv[]>();
  for (const c of o.cards)
    for (const b of c.boards) {
      const p = playLine(b.moves);
      if (!p) continue;
      for (let i = o.startMoves.length; i < p.moves.length; i++) {
        const st = p.states[i];
        if (st.turn !== o.color) continue;
        const k = key(st);
        const m = { from: p.moves[i].from, to: p.moves[i].to };
        const have = out.get(k) ?? [];
        if (!have.some((x) => x.from === m.from && x.to === m.to)) out.set(k, [...have, m]);
      }
    }
  return out;
}

function adviceAt(st: GameState, path: string[], last: Mv | null, boards: PlanBoard[], lines: Map<string, Mv[]>, paths: Map<string, Mv[]>, you: 'w' | 'b'): Mv[] {
  const exact = lines.get(key(st));
  if (exact?.length) return exact;
  const k = key(st);
  const advice: Mv[] = [...(paths.get(k) ?? [])];
  const isPrefix = (b: PlanBoard) => b.path.length <= path.length && b.path.every((s, i) => s.replace(/[+#]/g, '') === path[i].replace(/[+#]/g, ''));
  const here = boards.filter((b) => key(b.st) === k);
  for (const b of here) advice.push(...b.light.filter((m) => legal(st, m, you)));
  const ancestors = boards.filter((b) => isPrefix(b) && key(b.st) !== k);
  // Reactions to the opponent's last move, on any board on the way.
  if (last)
    for (const b of [...here, ...ancestors]) {
      for (const p of b.pairs) if (p.trigger.from === last.from && p.trigger.to === last.to) advice.push(...p.answers.filter((m) => legal(st, m, you)));
      // "Any time" reactions: the opponent's last move by its SAN.
      for (const r of b.anyTime) {
        if (r.trigger !== bareSan(path[path.length - 1] ?? '')) continue;
        const mv = moveForSan(st, r.answer);
        if (mv && legal(st, mv, you)) advice.push(mv);
      }
    }
  // The plan of the deepest board on the way: its moves not played yet
  // (the piece still on the square it starts from).
  // A board without a plan (a rule board: the opponent's move and your
  // answer) doesn't end the plan of the board before it.
  const planned = ancestors.filter((b) => b.light.length > 0);
  if (here.length === 0 && planned.length) {
    const deepest = Math.max(...planned.map((b) => b.path.length));
    for (const b of planned.filter((x) => x.path.length === deepest))
      advice.push(...b.light.filter((m) => b.st.pieces[m.from] && st.pieces[m.from] === b.st.pieces[m.from] && legal(st, m, you)));
  }
  return advice;
}

// The Summary with duplicates (2026-12-23): in the variations whose
// opponent's move is on the way (else the most played one) a piece still on
// its square goes to its duplicate, and a piece on an arrow's start follows
// it; one with an opponent's move ("!h3") only right after that move.
interface GhostBoard {
  path: string[];
  g: NonNullable<GenBoard['ghosts']>;
}
function ghostBoards(o: GenOpening): GhostBoard[] {
  const out: GhostBoard[] = [];
  for (const c of o.cards)
    for (const b of c.boards) {
      if (!b.ghosts) continue;
      const p = playLine(b.moves);
      if (p) out.push({ path: p.sans, g: b.ghosts });
    }
  return out;
}
function ghostAdvice(st: GameState, path: string[], last: Mv | null, gbs: GhostBoard[], you: 'w' | 'b'): Mv[] {
  const out: Mv[] = [];
  const same = (a: string, b: string) => a.replace(/[+#]/g, '') === b.replace(/[+#]/g, '');
  for (const { path: at, g } of gbs) {
    if (at.length > path.length || !at.every((x, i) => same(x, path[i]))) continue;
    const p = playLine(path);
    if (!p) continue;
    const theirs = p.moves.slice(at.length).filter((_, i) => p.states[at.length + i].turn !== you);
    const vs = (g.variations ?? []).flatMap((v, i) => (v.move && theirs.some((m) => m.from === v.move!.from && m.to === v.move!.to) ? [i] : []));
    const inColour = (v?: number) => (v === undefined ? true : vs.includes(v));
    const now = (t?: { from: string; to: string }) => !t || (!!last && last.from === t.from && last.to === t.to);
    for (const piece of g.pieces) {
      if (st.pieces[piece.square] === piece.piece) {
        const spot = piece.spots.find((x) => x.v !== undefined && vs.includes(x.v) && now(x.their)) ?? piece.spots.find((x) => x.v === undefined && now(x.their));
        if (spot) {
          const to = spot.san.startsWith('O-O') ? `${spot.san === 'O-O' ? 'g' : 'c'}${you === 'w' ? '1' : '8'}` : spot.to;
          const m = { from: piece.square, to };
          if (legal(st, m, you)) out.push(m);
        }
      }
      for (const a of piece.arrows)
        if (st.pieces[a.from] === piece.piece && inColour(a.v) && now(a.their) && legal(st, a, you)) out.push({ from: a.from, to: a.to });
    }
  }
  return out;
}

export interface Coverage {
  score: number | null;
  nodes: number;
  notes: string[];
}

export async function coverage(o: GenOpening): Promise<Coverage> {
  if (o.byName) return { score: null, nodes: 0, notes: ['by name: the other second moves are left to other openings, not measured'] };
  const start = playLine(o.startMoves);
  if (!start) return { score: null, nodes: 0, notes: ['start moves do not play'] };
  const boards = planBoards(o);
  const lines = lineAdvice(o);
  const paths = pathAdvice(o);
  const ghosts = ghostBoards(o);
  const you = o.color;
  let requests = 0;
  let covered = 0;
  let total = 0;
  let nodes = 0;
  const missed: { w: number; text: string }[] = [];
  // `prev`: the position before the opponent's last move (for obvious answers).
  const queue: { st: GameState; path: string[]; w: number; mine: number; last: Mv | null; prev: GameState | null }[] = [
    { st: start.states[start.states.length - 1], path: start.sans, w: 1, mine: 0, last: null, prev: null }
  ];
  const seen = new Set<string>();
  while (queue.length && requests < COVERAGE.MAX_REQUESTS) {
    queue.sort((a, b) => b.w - a.w);
    const n = queue.shift()!;
    const k = key(n.st);
    if (seen.has(k)) continue;
    seen.add(k);
    let res;
    try {
      requests += 1;
      res = await fetchExplorer(toFen(n.st.pieces, n.st.turn, n.st.castling, n.st.enPassant), 'lichess');
    } catch {
      continue;
    }
    if (res.games < COVERAGE.MIN_GAMES) continue;
    if (n.st.turn !== you) {
      for (const m of res.moves) {
        const w = (n.w * m.games) / res.games;
        if (w < COVERAGE.MIN_NODE) continue;
        const mv = moveForSan(n.st, m.san);
        if (!mv) continue;
        const r = makeMove(n.st, mv.from, mv.to, mv.promotion);
        queue.push({ st: r.next, path: [...n.path, r.san], w, mine: n.mine, last: mv, prev: n.st });
      }
      continue;
    }
    if (n.mine >= COVERAGE.DEPTH) continue;
    const played = res.moves
      .filter((m) => m.games / res.games >= COVERAGE.PLAYED)
      .map((m) => ({ m, mv: moveForSan(n.st, m.san) }))
      .filter((x): x is { m: (typeof res.moves)[number]; mv: NonNullable<ReturnType<typeof moveForSan>> } => !!x.mv);
    const advice = [...adviceAt(n.st, n.path, n.last, boards, lines, paths, you), ...ghostAdvice(n.st, n.path, n.last, ghosts, you)];
    const said = played.filter((p) => advice.some((a) => a.from === p.mv.from && a.to === p.mv.to));
    // An obvious answer (taking back where the shield shows it, a free
    // piece) needs no advice: the opening covers it by leaving it out.
    const obvious = said.length || !n.last || !n.prev ? [] : played.filter((p) => isObvious(n.prev!, n.last!, p.mv, you));
    const hit = said.length ? said : obvious;
    nodes += 1;
    total += n.w;
    if (hit.length) covered += n.w;
    else
      missed.push({
        w: n.w,
        text: `after ${n.path.slice(o.startMoves.length).join(' ') || 'the start'} (${Math.round(n.w * 100)}%): played ${played.map((p) => `${p.m.san} ${Math.round((p.m.games / res.games) * 100)}%`).join(', ') || '—'}; the opening says ${advice.length ? [...new Set(advice.map((a) => a.from + a.to))].join(' ') : 'nothing'}`
      });
    // Go on with the opening's own move where it gives a played one, else the most played.
    const next = hit[0] ?? played[0];
    if (!next) continue;
    const r = makeMove(n.st, next.mv.from, next.mv.to, next.mv.promotion);
    queue.push({ st: r.next, path: [...n.path, r.san], w: n.w, mine: n.mine + 1, last: null, prev: null });
  }
  missed.sort((a, b) => b.w - a.w);
  return { score: total ? covered / total : null, nodes, notes: missed.slice(0, 8).map((m) => `not covered: ${m.text}`) };
}
