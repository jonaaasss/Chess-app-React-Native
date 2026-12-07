// Rules of thumb for "Reactions: first move" (the Opening map), as in
// Jonas's Italian: "If !Be3 => Bxe3", "If !Bg5 => h6", "If !d4 => Bxd4".
// A rule is an opponent move that threatens something (it takes, gives
// check, attacks a piece — a trade offer too —, puts a piece on your half of
// the board) and that you answer the same way wherever it comes, not only at
// one point of one line (docs/IMPORT_REGELS.md: "Never turn one game into a
// rule"; rules of thumb hold in many positions).
//
// 1. Every opponent decision of the scanned tree is read again (from the
//    explorer cache): each of its side moves (played in less than 40% of
//    the games there, so 5.d4 after 4.c3 Nf6 is the main line, not a side move) with at least `minGames` games that threatens
//    something is an occurrence, weighted by how often it is reached; taking
//    back in an exchange you started is no threat.
// 2. Per move (by its SAN; the moves that come in the most positions first),
//    its heaviest occurrences get one explorer request each for your reply
//    (at most `maxRequests` in all).
// 3. The move is a rule when one reply (by SAN) is played in at least
//    `minAnswerShare` of those games, in at least `minGames` games in the
//    position shown on the board, and it
//    answers the move (takes back or takes the piece, moves the attacked
//    piece, answers the check, chases the piece).
import { toFen } from './chess';
import { makeMove, type GameState } from './chessEngine';
import { moveForSan, type ExplorerResult } from './lichessExplorer';
import type { MapMove, MapNode } from './openingMap';
import { answers, obviousAnswer, threatReason } from './planGenerator';

type SeqLike = Parameters<typeof threatReason>[0] & {};

export interface RuleOfThumb {
  trigger: MapMove;
  answer: MapMove;
  path: MapMove[]; // from the opening's start up to and including the trigger (its heaviest occurrence)
  after: GameState; // the position after the trigger there
  reason: string; // what the trigger threatens ("attacks the bishop on c5")
  weight: number; // how often the trigger comes, summed over its occurrences
  answerShare: number; // share of the games with the answer, over the positions read
  games: number; // games read after the trigger
  positions: number; // positions read
}

export interface RuleOptions {
  minGames: number;
  minAnswerShare: number;
  perTrigger: number; // occurrences read per trigger
  maxLocalShare: number; // a move played more often than this where it comes is a main move, not a side move
  maxRequests: number;
  max: number;
}

export const DEFAULT_RULE_OPTIONS: RuleOptions = { minGames: 30, minAnswerShare: 0.6, perTrigger: 2, maxLocalShare: 0.4, maxRequests: 40, max: 6 };

interface Occurrence {
  node: MapNode;
  move: MapMove;
  after: GameState;
  reason: string;
  weight: number;
}

const fenOf = (s: GameState) => toFen(s.pieces, s.turn, s.castling, s.enPassant);
const plainSan = (san: string) => san.replace(/[+#!?]/g, '');

export async function findRulesOfThumb(
  root: MapNode,
  yourColor: 'w' | 'b',
  fetcher: (fen: string) => Promise<ExplorerResult>,
  opts: RuleOptions = DEFAULT_RULE_OPTIONS,
  cancelled?: () => boolean
): Promise<RuleOfThumb[]> {
  // 1. Occurrences: threatening opponent moves at every decision of the tree.
  const nodes: MapNode[] = [];
  const walk = (n: MapNode) => {
    if (!n.mine && n.games >= opts.minGames) nodes.push(n);
    n.children.forEach((c) => walk(c.node));
  };
  walk(root);
  const byTrigger = new Map<string, Occurrence[]>();
  for (const node of nodes) {
    if (cancelled?.()) return [];
    const res = await fetcher(fenOf(node.state));
    const last = node.path[node.path.length - 1];
    for (const m of res.moves) {
      // A side move (the main moves are the plan's business), not taking back
      // in an exchange you started.
      if (m.games < opts.minGames || m.games / Math.max(1, res.games) >= opts.maxLocalShare) continue;
      const mv = moveForSan(node.state, m.san);
      if (last && mv && mv.to === last.to) continue;
      if (!mv) continue;
      let r;
      try {
        r = makeMove(node.state, mv.from, mv.to, mv.promotion);
      } catch {
        continue;
      }
      const move: MapMove = { ...mv, san: r.san, ply: node.path.length };
      const item: SeqLike = { occ: { ...move, key: `${mv.from}${mv.to}`, idx: 0 }, own: false, before: node.state, after: r.next };
      const reason = threatReason(item, yourColor);
      if (!reason) continue;
      const list = byTrigger.get(plainSan(r.san)) ?? [];
      list.push({ node, move, after: r.next, reason, weight: node.weight * (m.games / Math.max(1, res.games)) });
      byTrigger.set(plainSan(r.san), list);
    }
  }

  // 2. Your replies at the heaviest occurrences of the most frequent triggers.
  const ranked = [...byTrigger.entries()]
    .map(([san, occ]) => ({ san, occ: occ.sort((a, b) => b.weight - a.weight), weight: occ.reduce((s, o) => s + o.weight, 0) }))
    // Threats that don't take anything first (an attacked piece, a piece on
    // your half, a trade offer: the kinds Jonas always includes), then
    // captures; within each, a rule of thumb comes back in many positions.
    .sort((a, b) => Number(a.san.includes('x')) - Number(b.san.includes('x')) || b.occ.length - a.occ.length || b.weight - a.weight);
  let requests = 0;
  const rules: RuleOfThumb[] = [];
  for (const t of ranked) {
    if (cancelled?.() || requests >= opts.maxRequests || rules.length >= opts.max) break;
    const replies = new Map<string, { weight: number; games: number; move: MapMove; occ: Occurrence | null; best: number }>();
    let games = 0;
    let weight = 0;
    let positions = 0;
    for (const o of t.occ.slice(0, opts.perTrigger)) {
      if (requests >= opts.maxRequests) break;
      requests += 1;
      const res = await fetcher(fenOf(o.after));
      if (res.games < opts.minGames) continue;
      positions += 1;
      games += res.games;
      weight += o.weight;
      for (const m of res.moves) {
        const mv = moveForSan(o.after, m.san);
        if (!mv) continue;
        let san = m.san;
        try {
          san = makeMove(o.after, mv.from, mv.to, mv.promotion).san;
        } catch {
          continue;
        }
        const key = plainSan(san);
        const r = replies.get(key) ?? { weight: 0, games: 0, move: { ...mv, san, ply: o.move.ply + 1 }, occ: null, best: 0 };
        r.weight += o.weight * (m.games / res.games);
        r.games += m.games;
        // The board shows the heaviest occurrence where the answer itself has
        // enough games (a rule needs a few dozen games in its own position).
        if (m.games >= opts.minGames && o.weight > r.best) {
          r.occ = o;
          r.move = { ...mv, san, ply: o.move.ply + 1 };
          r.best = o.weight;
        }
        replies.set(key, r);
      }
    }
    if (positions === 0 || weight === 0) continue;
    const top = [...replies.values()].sort((a, b) => b.weight - a.weight)[0];
    if (!top || !top.occ || top.weight / weight < opts.minAnswerShare) continue;
    const o = top.occ;
    const prev: SeqLike = { occ: { ...o.move, key: `${o.move.from}${o.move.to}`, idx: 0 }, own: false, before: o.node.state, after: o.after };
    let next: GameState;
    try {
      next = makeMove(o.after, top.move.from, top.move.to, top.move.promotion).next;
    } catch {
      continue;
    }
    const cur: SeqLike = { occ: { ...top.move, key: `${top.move.from}${top.move.to}`, idx: 0 }, own: true, before: o.after, after: next };
    if (!answers(prev!, cur!, yourColor)) continue;
    // Too obvious for a rule: a recapture the shield shows, a free piece.
    if (obviousAnswer(prev!, cur!, yourColor)) continue;
    if (rules.some((r) => plainSan(r.answer.san) === plainSan(top.move.san) && r.answer.from === top.move.from)) continue;
    rules.push({
      trigger: o.move,
      answer: top.move,
      path: [...o.node.path, o.move],
      after: o.after,
      reason: o.reason,
      weight: t.weight,
      answerShare: top.weight / weight,
      games: top.games,
      positions
    });
  }
  return rules;
}
